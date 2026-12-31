CREATE TABLE IF NOT EXISTS machine (
  id SERIAL PRIMARY KEY,
  line TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS output_record (
  id SERIAL PRIMARY KEY,
  machine_id INT NOT NULL REFERENCES machine(id),
  work_order TEXT,
  good_qty INT NOT NULL CHECK (good_qty >= 0),
  reject_qty INT NOT NULL DEFAULT 0 CHECK (reject_qty >= 0),
  operator_id TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS downtime_record (
  id SERIAL PRIMARY KEY,
  machine_id INT NOT NULL REFERENCES machine(id),
  reason TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ CHECK (ended_at >= started_at),
  operator_id TEXT NOT NULL
);

ALTER TABLE downtime_record ADD COLUMN IF NOT EXISTS end_operator_id TEXT;

SELECT m.line, o.recorded_at::date AS day,
       SUM(o.good_qty) AS good, SUM(o.reject_qty) AS rejects
FROM output_record o JOIN machine m ON m.id = o.machine_id
GROUP BY m.line, day ORDER BY day DESC;
