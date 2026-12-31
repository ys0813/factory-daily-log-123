import os
from getpass import getpass
from pathlib import Path

import psycopg
from flask import Flask, jsonify, request

PASSWORD = os.environ.get("PGPASSWORD") or getpass("PostgreSQL password: ")
app = Flask(__name__, static_folder="prototype", static_url_path="")


def connect():
    return psycopg.connect(host="localhost", port=5432, dbname="production",
                           user="postgres", password=PASSWORD)


def setup():
    """Create the tables and the three demo machines if they are missing."""
    with connect() as db:
        db.execute((Path(__file__).parent / "database" / "schema.sql").read_text())
        for name in ("M01", "M02", "M03"):
            db.execute("INSERT INTO machine (line, name) SELECT 'Line 1', %s "
                       "WHERE NOT EXISTS (SELECT 1 FROM machine WHERE name = %s)", (name, name))


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.get("/api/records")
def list_records():
    with connect() as db:
        rows = db.execute("""
            SELECT recorded_at, 'out', m.name, operator_id, good_qty, reject_qty, NULL
              FROM output_record JOIN machine m ON m.id = machine_id
            UNION ALL
            SELECT started_at, 'down', m.name, operator_id, NULL, NULL, reason
              FROM downtime_record JOIN machine m ON m.id = machine_id
            UNION ALL
            SELECT ended_at, 'run', m.name, end_operator_id, NULL, NULL, NULL
              FROM downtime_record JOIN machine m ON m.id = machine_id
             WHERE ended_at IS NOT NULL
            ORDER BY 1""").fetchall()
        
    return jsonify([dict(time=int(t.timestamp() * 1000), type=kind, machine=mc, op=op,
                         good=good, reject=reject, reason=why)
                    for t, kind, mc, op, good, reject, why in rows])


@app.post("/api/records")
def add_record():
    r = request.get_json(silent=True) or {}
    kind, op = r.get("type"), str(r.get("op", "")).strip()
    if kind not in ("out", "down", "run") or not op:
        return jsonify(error="Missing record type or operator ID."), 400
    with connect() as db:
        machine = db.execute("SELECT id FROM machine WHERE name = %s FOR UPDATE",
                             (r.get("machine"),)).fetchone()
        if not machine:
            return jsonify(error="Unknown machine."), 400
        mid = machine[0]
        stop = db.execute("SELECT id FROM downtime_record "
                          "WHERE machine_id = %s AND ended_at IS NULL", (mid,)).fetchone()
        if kind == "out":
            good, reject = r.get("good"), r.get("reject")
            if not all(type(n) is int and 0 <= n <= 1_000_000 for n in (good, reject)):
                return jsonify(error="Enter quantities from 0 to 1,000,000."), 400
            db.execute("INSERT INTO output_record (machine_id, good_qty, reject_qty, operator_id) "
                       "VALUES (%s, %s, %s, %s)", (mid, good, reject, op))
            
        elif kind == "down":
            if stop:
                return jsonify(error="This machine is already marked stopped."), 409
            if not r.get("reason"):
                return jsonify(error="Choose a reason."), 400
            db.execute("INSERT INTO downtime_record (machine_id, reason, started_at, operator_id) "
                       "VALUES (%s, %s, now(), %s)", (mid, r["reason"], op))
            
        else:
            if not stop:
                return jsonify(error="This machine is already running."), 409
            db.execute("UPDATE downtime_record SET ended_at = now(), end_operator_id = %s "
                       "WHERE id = %s", (op, stop[0]))
            
    return jsonify(ok=True), 201


if __name__ == "__main__":
    setup()
    app.run(port=5000)
