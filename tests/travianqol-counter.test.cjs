const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const page = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'options', 'options.html');

async function openOptions(localData = {}) {
  const dom = await JSDOM.fromFile(page, {
    runScripts: 'dangerously',
    resources: 'usable',
    beforeParse(w) {
      const makeArea = (data) => ({
        // Async like the real chrome.storage callback.
        get: (k, cb) => { if (cb) setTimeout(() => cb({ ...data }), 0); return Promise.resolve({ ...data }); },
        set: (o, cb) => { cb?.(); return Promise.resolve(); },
      });
      w.chrome = {
        storage: { sync: makeArea({}), local: makeArea(localData), onChanged: { addListener() {} } },
        runtime: { sendMessage() {}, onMessage: { addListener() {} } },
        tabs: { query: (q, cb) => { cb?.([]); return Promise.resolve([]); } },
      };
    },
  });
  await new Promise((resolve) => dom.window.addEventListener('load', resolve));
  return dom;
}

// Counter leg is 30 fields (attacker (0|30) to interceptor (0|60)) with a ram
// (4 f/h) on a 1x server: the first 20 fields always take 5:00:00.
function setCounter(dom, { boots, ts }) {
  const doc = dom.window.document;
  const root = doc.getElementById('tab-counter');
  doc.getElementById('ca-target').value = '(0|0)';
  doc.getElementById('ca-server-speed').value = '1';
  root.querySelector('[data-att="coords"]').value = '(0|30)';
  root.querySelector('[data-int="coords"]').value = '(0|60)';
  root.querySelector('[data-int="speed"]').value = '4';
  root.querySelector('[data-int="boots"]').value = boots;
  root.querySelector('[data-int="ts"]').value = ts;
  root.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  return doc.querySelector('.ca__raw').textContent;
}

test('boots only speed up the fields beyond the first 20', async () => {
  const dom = await openOptions();
  try {
    // 5h for 20 fields + 10 fields at 4 x 1.25 = 2h.
    assert.match(setCounter(dom, { boots: '1.25', ts: '0' }), /travel 7:00:00/);
  } finally { dom.window.close(); }
});

test('boots and Tournament Square bonuses add after 20 fields', async () => {
  const dom = await openOptions();
  try {
    // 10 fields at 4 x (1 + 0.25 + 2) = 13 f/h -> 46:09.
    assert.match(setCounter(dom, { boots: '1.25', ts: '10' }), /travel 5:46:09/);
  } finally { dom.window.close(); }
});

test('"Arrives in" sets the arrival time from a countdown', async () => {
  const dom = await openOptions();
  try {
    const doc = dom.window.document;
    const arrivesIn = doc.getElementById('ca-arrives-in');
    const before = Date.now();
    arrivesIn.value = '1:02:03';
    arrivesIn.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const arrival = new Date(doc.getElementById('ca-arrival').value).getTime();
    const expected = before + (3600 + 2 * 60 + 3) * 1000;
    assert.ok(Math.abs(arrival - expected) < 2000, 'arrival is now + 1:02:03');
    arrivesIn.value = '1:99';
    const unchanged = doc.getElementById('ca-arrival').value;
    arrivesIn.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(doc.getElementById('ca-arrival').value, unchanged, 'invalid countdown ignored');
  } finally { dom.window.close(); }
});

const tick = (dom) => new Promise((r) => dom.window.setTimeout(r, 10));

test('troops move x2 on a 3x server, not x3', async () => {
  const dom = await openOptions();
  try {
    await tick(dom);
    setCounter(dom, { boots: '1', ts: '0' });
    const doc = dom.window.document;
    doc.getElementById('ca-server-speed').value = '3';
    doc.getElementById('tab-counter').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    // 30 fields at 4 f/h x2 = 3:45:00.
    assert.match(doc.querySelector('.ca__raw').textContent, /travel 3:45:00/);
  } finally { dom.window.close(); }
});

test('"Land after" moves the counter launch later by that many seconds', async () => {
  const dom = await openOptions();
  try {
    await tick(dom);
    setCounter(dom, { boots: '1', ts: '0' });
    const doc = dom.window.document;
    const launch = () => doc.querySelector('.ca__seq-row[data-kind="counter"] .ca__seq-time').textContent;
    const before = launch();
    const delay = doc.querySelector('[data-int="delay"]');
    delay.value = '30';
    delay.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const toSec = (t) => t.slice(-8).split(':').reduce((a, n) => a * 60 + Number(n), 0);
    assert.equal((toSec(launch()) - toSec(before) + 86400) % 86400, 30);
    assert.ok(doc.querySelector('.ca__seq').textContent.includes('Counter lands'));
  } finally { dom.window.close(); }
});

test('village table lists every village and a row sets the interceptor', async () => {
  const dom = await openOptions({
    'travianQoL.villages': { list: [
      { name: 'Near', x: 0, y: 40 },
      { name: 'Far', x: 0, y: 60 },
    ] },
  });
  try {
    await tick(dom);
    setCounter(dom, { boots: '1', ts: '0' });
    const doc = dom.window.document;
    const rows = [...doc.querySelectorAll('.ca__vt tbody tr')];
    assert.equal(rows.length, 2);
    // Far needs the longer trip, so it launches first.
    assert.match(rows[0].textContent, /Far/);
    assert.match(rows[0].textContent, /30\.0/);
    rows[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.equal(doc.querySelector('[data-int="coords"]').value, '(0|40)');
    assert.ok(doc.querySelector('.ca__vt tbody tr.ca__vt-sel').textContent.includes('Near'));
  } finally { dom.window.close(); }
});
