const machines = ['M01', 'M02', 'M03'];
let records = [];

function get(id) {
  return document.getElementById(id);
}

function showMessage(text) {
  get('msg').textContent = text;
}

function selectedType() {
  return document.querySelector('[name=type]:checked').value;
}

async function loadRecords() {
  try {
    const response = await fetch('/api/records');
    if (!response.ok) {
      throw new Error();
    }
    records = await response.json();
    showPage();
  } catch (error) {
    showMessage('Cannot load records. Check that app.py and PostgreSQL are running.');
  }
}

function isStopped(machine) {
  let stopped = false;
  for (const record of records) {
    if (record.machine === machine && record.type !== 'out') {
      stopped = record.type === 'down';
    }
  }
  return stopped;
}

function describe(record) {
  if (record.type === 'out') {
    return `${record.good} good, ${record.reject} reject`;
  }
  if (record.type === 'down') {
    return `Stopped: ${record.reason}`;
  }
  return 'Running again';
}

function showMachineStatus() {
  get('status').replaceChildren();
  let stoppedCount = 0;

  for (const machine of machines) {
    const box = document.createElement('div');
    if (isStopped(machine)) {
      box.className = 'down';
      box.textContent = `${machine} Stopped`;
      stoppedCount++;
    } else {
      box.textContent = `${machine} Running`;
    }
    get('status').append(box);
  }

  get('count').textContent = stoppedCount;
}

function getDowntime() {
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  const openStops = {};
  const minutes = {};

  function addStop(stop, endTime) {
    const duration = endTime - Math.max(stop.time, startOfDay);
    if (duration > 0) {
      minutes[stop.reason] = (minutes[stop.reason] || 0) + duration / 60000;
    }
  }

  for (const record of records) {
    if (record.type === 'down') {
      openStops[record.machine] = record;
    } else if (record.type === 'run' && openStops[record.machine]) {
      addStop(openStops[record.machine], record.time);
      delete openStops[record.machine];
    }
  }

  for (const stop of Object.values(openStops)) {
    addStop(stop, Date.now());
  }

  return Object.entries(minutes).sort((a, b) => b[1] - a[1]);
}

function showDowntime() {
  const list = getDowntime();
  let total = 0;
  get('chart').replaceChildren();

  for (const [reason, minutes] of list) {
    const row = document.createElement('div');
    const bar = document.createElement('i');
    row.className = 'bar';
    bar.style.width = `${(100 * minutes) / list[0][1]}%`;
    row.append(`${reason}: ${Math.round(minutes)} min`, bar);
    get('chart').append(row);
    total += minutes;
  }

  get('mins').textContent = Math.round(total);

  if (list.length === 0) {
    get('chart').textContent = 'No downtime recorded today.';
  }
}

function showTodayRecords() {
  const today = new Date().toDateString();
  let good = 0;
  let reject = 0;
  get('rows').replaceChildren();

  for (const record of records) {
    if (new Date(record.time).toDateString() !== today) {
      continue;
    }

    good += record.good || 0;
    reject += record.reject || 0;

    const row = document.createElement('tr');
    const values = [
      new Date(record.time).toLocaleTimeString(),
      record.machine,
      describe(record),
      record.op,
    ];
    for (const value of values) {
      row.insertCell().textContent = value;
    }
    get('rows').prepend(row);
  }

  const total = good + reject;
  const rate = total === 0 ? 0 : ((100 * reject) / total).toFixed(1);
  get('good').textContent = good.toLocaleString();
  get('rate').textContent = `${rate}%`;
}

function showPage() {
  showMachineStatus();
  showDowntime();
  showTodayRecords();
}

function updateForm() {
  const type = selectedType();
  get('qtyL').hidden = type !== 'out';
  get('rejL').hidden = type !== 'out';
  get('whyL').hidden = type !== 'down';
}

function isWholeNumber(number) {
  return Number.isInteger(number) && number >= 0;
}

function checkRecord(record) {
  if (!record.op) {
    return 'Enter your operator ID.';
  }
  if (record.type === 'out') {
    if (get('qty').value === '' || !isWholeNumber(record.good) || !isWholeNumber(record.reject)) {
      return 'Enter quantities as whole numbers, 0 or more.';
    }
  }
  if (record.type === 'down' && isStopped(record.machine)) {
    return 'This machine is already marked stopped.';
  }
  if (record.type === 'run' && !isStopped(record.machine)) {
    return 'This machine is already running.';
  }
  return '';
}

async function saveRecord() {
  const record = {
    type: selectedType(),
    machine: get('mc').value,
    op: get('op').value.trim(),
  };
  if (record.type === 'out') {
    record.good = Number(get('qty').value);
    record.reject = Number(get('rej').value);
  }
  if (record.type === 'down') {
    record.reason = get('why').value;
  }

  const problem = checkRecord(record);
  if (problem) {
    showMessage(problem);
    return;
  }

  get('save').disabled = true;
  try {
    const response = await fetch('/api/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      showMessage(result.error || 'Not saved. Please try again.');
      return;
    }
  } catch (error) {
    showMessage('Not saved. Cannot reach the server.');
    return;
  } finally {
    get('save').disabled = false;
  }

  get('qty').value = '';
  get('rej').value = 0;
  showMessage('Record saved.');
  await loadRecords();
}

function csvCell(value) {
  const safe = String(value).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""');
  return `"${safe}"`;
}

function downloadCsv() {
  const lines = [['Time', 'Machine', 'Details', 'Operator']];
  for (const record of records) {
    lines.push([new Date(record.time).toISOString(), record.machine, describe(record), record.op]);
  }
  const text = lines.map((line) => line.map(csvCell).join(',')).join('\n');

  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  link.download = 'production-log.csv';
  link.click();
}

get('type').onchange = updateForm;
get('save').onclick = saveRecord;
get('csv').onclick = downloadCsv;

showPage();
loadRecords();
setInterval(loadRecords, 15000);