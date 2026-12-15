// Farm targets settings tab.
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
  const dom = new JSDOM('<html><body><span id="ft-count"></span><span id="ft-open-all"></span><select id="ft-server"></select><div id="ft-root"></div></body></html>',
    { url: 'chrome-extension://abc/options/options.html', runScripts: 'outside-only' });
  const w = dom.window;
  const sent = [];
  w.chrome = { storage: { local: { get: async () => stored }, onChanged: { addListener() {} } }, runtime: { sendMessage: m => sent.push(m) } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['features/farmlist-raid-fill/core.js', 'features/farmlist-oasis-kills/core.js', 'options/server.js', 'options/farm-targets.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  return { w, doc: w.document, sent, close: () => w.close() };
}

const now = Date.now();
const stored = {
  'travianQoL.farmTargets': {
    [`${HOST}|1`]: { name: 'Natars', x: -20, y: -72, list: 'A', listIndex: 1, oasis: false, pop: 106, dist: 9.2, cap: 75, lastBounty: 75, sumBounty: 300, disabled: false, seenAt: now },
    [`${HOST}|2`]: { name: 'Unoccupied oasis', x: -25, y: -70, list: 'B', listIndex: 0, oasis: true, pop: 0, dist: 14.2, cap: 750, lastBounty: 16, sumBounty: 90, disabled: false, seenAt: now },
    ['ts9.x1.example.travian.com|3']: { name: 'Other', x: 1, y: 1, oasis: false, seenAt: now },
  },
  'travianQoL.raidFill': {
    [`${HOST}|1`]: [{ key: 'a', fill: 1, t: now }, { key: 'b', fill: 0.5, t: now }],
    [`${HOST}|2`]: [{ key: 'c', fill: 0.1, t: now }],
  },
  'travianQoL.oasisKills': {
    [`${HOST}|2`]: { seen: ['c'], kills: [{ t: now - 60000, n: [3, 2, 0, 0, 0, 0, 0, 0, 0, 0] }] },
  },
};

test('rows join target details, bag fill and oasis kills for one server', () => {
  const p = page(stored);
  try {
    const rows = p.w.TravianQoLFarmTargets.buildRows(stored['travianQoL.farmTargets'], stored['travianQoL.raidFill'], stored['travianQoL.oasisKills'], HOST, now);
    assert.equal(rows.length, 2);
    const v = rows.find(r => r.name === 'Natars');
    assert.deepEqual([v.type, v.fill, v.raids, v.kills], ['Village', 0.75, 2, null]);
    const o = rows.find(r => r.oasis);
    assert.deepEqual([o.type, o.fill, o.raids, o.kills], ['Oasis', 0.1, 1, 5]);
  } finally { p.close(); }
});

test('the tab renders worst bag fill first, low fill marked, servers listed', async () => {
  const p = page(stored);
  try {
    await wait(20);
    const rows = [...p.doc.querySelectorAll('.ft__table tbody tr:not(.ft__group-head)')];
    assert.equal(rows.length, 2);
    assert.match(rows[0].textContent, /Unoccupied oasis/);
    assert.ok(rows[0].querySelector('td.is-low'), 'low fill marked');
    assert.equal(p.doc.getElementById('ft-count').textContent, '2 targets');
    assert.deepEqual([...p.doc.querySelectorAll('#ft-server option')].map(o => o.value), [HOST, 'ts9.x1.example.travian.com']);
    const groups = [...p.doc.querySelectorAll('.ft__group-head')].map(g => g.querySelector('.ft__group-name').textContent);
    assert.deepEqual(groups, ['B', 'A'], 'lists in game order');
    p.doc.querySelector('.ft__table thead th button').click();
    assert.equal(p.doc.querySelectorAll('.ft__table thead th').length, 10, 'no List column');
    p.doc.querySelector('.ft__group-head button').click();
    assert.equal(p.doc.querySelectorAll('.ft__table tbody tr:not(.ft__group-head)').length, 1, 'list B collapsed');
  } finally { p.close(); }
});

test('no recorded targets shows what to do', async () => {
  const p = page({});
  try {
    await wait(20);
    assert.match(p.doc.querySelector('.ft__empty').textContent, /Farm List page/);
  } finally { p.close(); }
});

test('open oases buttons send the list and all active oasis map links', async () => {
  const p = page(stored);
  try {
    await wait(20);
    const url = `https://${HOST}/karte.php?x=-25&y=-70`;
    const all = p.doc.querySelector('#ft-open-all button');
    assert.equal(all.textContent, 'Open all oases (1)');
    all.click();
    assert.deepEqual(JSON.parse(JSON.stringify(p.sent.at(-1))), { action: 'qol_open_tabs', farmTargets: true, urls: [url] });
    const perList = [...p.doc.querySelectorAll('.ft__group-head .ft__open')];
    assert.equal(perList.length, 1, 'only list B has an oasis');
    perList[0].click();
    assert.deepEqual([...p.sent.at(-1).urls], [url]);
  } finally { p.close(); }
});
