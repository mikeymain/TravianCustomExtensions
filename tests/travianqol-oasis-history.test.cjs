// Oasis history settings tab.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const HOST = 'ts1.x1.europe.travian.com';
const wait = ms => new Promise(r => setTimeout(r, ms));

function page(stored) {
  const dom = new JSDOM('<html><body><span id="oh-count"></span><select id="oh-server"></select><div id="oh-root"></div></body></html>',
    { url: 'chrome-extension://abc/options/options.html', runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = { storage: { local: { get: async () => stored, set: async () => {} }, onChanged: { addListener() {} } } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['features/farmlist-raid-fill/core.js', 'features/farmlist-oasis-kills/core.js', 'options/server.js', 'options/oasis-history.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  return { w, doc: w.document, close: () => w.close() };
}

const n = (...v) => [...v, ...Array(10 - v.length).fill(0)];
const stored = {
  'travianQoL.oasisKills': {
    [`${HOST}|2`]: { seen: ['a', 'b'], x: -25, y: -70, kills: [{ id: 'a', t: 1000, n: n(3, 2) }, { id: 'b', t: 5000, n: n(1, 0, 4) }] },
    [`${HOST}|3`]: { seen: ['c'], kills: [{ id: 'c', t: 2000, n: n(0, 0, 0, 0, 0, 0, 1) }] },
    [`${HOST}|4`]: { seen: ['d'], kills: [] },
    ['ts9.x1.example.travian.com|5']: { seen: ['e'], kills: [{ id: 'e', t: 9000, n: n(9) }] },
  },
  'travianQoL.raidFill': { [`${HOST}|2`]: [{ key: 'a', fill: 0.5, t: 1000 }, { key: 'b', fill: 1, t: 5000 }] },
  'travianQoL.farmTargets': { [`${HOST}|2`]: { name: 'Unoccupied oasis', x: -25, y: -70, list: 'B', oasis: true } },
};

test('history totals all oasis raids and lists each oasis, newest raid first', () => {
  const p = page(stored);
  try {
    const h = p.w.TravianQoLOasisHistory.buildHistory(stored['travianQoL.oasisKills'], stored['travianQoL.raidFill'], stored['travianQoL.farmTargets'], HOST);
    assert.equal(h.raids, 3);
    assert.equal(h.total, 11);
    assert.deepEqual([...h.n.slice(0, 7)], [4, 2, 4, 0, 0, 0, 1]);
    assert.deepEqual([...h.oases.map(o => o.id.split('|')[1])], ['2', '3'], 'oasis without kills left out, newest first');
    const o = h.oases[0];
    assert.deepEqual([o.name, o.list, o.total, o.fill], ['Unoccupied oasis', 'B', 10, 0.75]);
    assert.deepEqual(JSON.parse(JSON.stringify(o.raids.map(r => [r.id, r.fill]))), [['b', 1], ['a', 0.5]]);
    assert.equal(p.w.TravianQoLOasisHistory.breakdown(o.n), 'Rat 4 · Spider 2 · Snake 4');
  } finally { p.close(); }
});

test('the tab shows totals and expands an oasis into its raids', async () => {
  const p = page(stored);
  try {
    await wait(20);
    assert.match(p.doc.querySelector('.oh__totals').textContent, /3 raids · 11 animals/);
    assert.equal(p.doc.getElementById('oh-count').textContent, '2 oases');
    assert.equal(p.doc.querySelectorAll('.oh__raid').length, 0);
    p.doc.querySelector('.oh__toggle').click();
    assert.equal(p.doc.querySelectorAll('.oh__raid').length, 2);
    p.doc.querySelector('.oh__toggle').click();
    assert.equal(p.doc.querySelectorAll('.oh__raid').length, 0);
  } finally { p.close(); }
});
