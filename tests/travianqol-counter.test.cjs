const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const page = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'options', 'options.html');

async function openOptions() {
  const dom = await JSDOM.fromFile(page, {
    runScripts: 'dangerously',
    resources: 'usable',
    beforeParse(w) {
      const area = {
        // Async like the real chrome.storage callback.
        get: (k, cb) => { if (cb) setTimeout(() => cb({}), 0); return Promise.resolve({}); },
        set: (o, cb) => { cb?.(); return Promise.resolve(); },
      };
      w.chrome = {
        storage: { sync: area, local: area, onChanged: { addListener() {} } },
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
