// Returning raids and incoming merchants feed the FNPC time. Fixtures follow
// the live rally point overview and marketplace delivery overview markup
// (2026-11-25), with names, coordinates and ids replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { root } = require('./helpers/travalarm-worker.cjs');

const SIDEBAR = `<div class="villageList"><div class="listEntry active" data-did="777"><span class="name">V</span></div></div>`;

function page(html, url, stored = {}) {
  const dom = new JSDOM(`<html><body>${SIDEBAR}${html}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  const data = { ...stored };
  w.chrome = {
    runtime: { sendMessage: async () => {} },
    storage: {
      local: { get: async k => (k in data ? { [k]: data[k] } : {}), set: async o => { Object.assign(data, o); } },
      onChanged: { addListener() {} },
    },
  };
  for (const f of ['state.js', 'helpers.js', 'fetchers.js', 'deliveries.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), dom.getInternalVMContext());
  }
  return { w, data, ready: w.eval('deliveriesReady'), close: () => w.close() };
}

const rallyRes = (a) => `<div class="res"><div class="inlineIconList resourceWrapper">${
  a.map((v, i) => `<div class="inlineIcon resources"><i class="r${i + 1}"></i><span class="value ">&#x202D;${v}&#x202C;</span></div>`).join('')
}</div></div><div class="carry resourceWrapper"><div class="inlineIcon resources"><i class="carry half"></i><span class="value ">4 / 75</span></div></div>`;

const returning = (secs, res) => `<table class="troop_details inReturn">
  <thead><tr><td class="role"><a>V</a></td><td colspan="11" class="troopHeadline"><a>Return from X</a></td></tr></thead>
  <tbody class="units"><tr><th>Troops</th><td class="unit">5</td></tr></tbody>
  <tbody class="infos"><tr><th>Bounty</th><td colspan="11">${res ? rallyRes(res) : ''}</td></tr></tbody>
  <tbody class="infos"><tr><th>Arrival</th><td colspan="11"><div class="in">in&nbsp;<span class="timer" counting="down" value="${secs}">0:00:00</span>&nbsp;hrs.</div></td></tr></tbody>
</table>`;

const outgoing = `<table class="troop_details outRaid"><tbody class="infos"><tr><td>${rallyRes([900, 900, 900, 900])}<span class="timer" value="60"></span></td></tr></tbody></table>`;

const RALLY_URL = 'https://ts9.x1.example.travian.com/building?tt=1&id=16';
const rally = (body) => `<div id="build" class="gid16 level1">${body}</div>`;

const marketDelivery = (cls, res, clock) => `<div class="delivery current ${cls}">${
  ['lumber_small', 'clay_small', 'iron_small', 'crop_small'].map((c, i) => `<i class="${c}"></i><span class="value">&#x202D;${res[i]}&#x202C;</span>`).join('')
}<svg class="currentDelivery"></svg><div class="arriveInAt">In <span class="timerReact">${clock}</span> at <span class="time">04:56</span></div></div>`;

const route = (deliveries) => `<div class="route"><div class="routeHeader"><div class="otherVillage">Transport from <a>X</a></div></div>${deliveries}</div>`;

function market({ incoming = [], outgoing: out = [], showAll = false } = {}) {
  const inGroup = incoming.length || showAll ? `<div class="group expanded"><div class="groupHeader"><div class="title">Incoming deliveries</div></div>
    <div class="routes">${incoming.map(route).join('')}</div>${showAll ? '<div class="showAll"><a>Show all</a></div>' : ''}
    <div class="listFooter"><div>Expected total</div></div></div>` : '';
  const outGroup = `<div class="group expanded"><div class="groupHeader"><div class="title">Outgoing deliveries</div></div>
    <div class="routes">${out.map(route).join('')}</div><div class="showAll"><a>Show all</a></div></div>`;
  return `<div id="build" class="gid17 level15"><div class="deliveriesOverview"><h3>Delivery overview</h3>${inGroup}${outGroup}</div></div>`;
}
const MARKET_URL = 'https://ts9.x1.example.travian.com/building?t=5&id=17';

const KEY = '[ts9.x1.example]_777';

test('rally overview caches returning raids with a bounty only', async () => {
  const p = page(rally(returning(600, [1, 2, 3, 4]) + returning(1200, [0, 0, 0, 0]) + returning(300) + outgoing), RALLY_URL);
  await p.ready;
  try {
    const before = Date.now();
    p.w.scanDeliveries();
    const raids = p.data._w4deliv[KEY].raids;
    assert.equal(raids.length, 1);
    assert.deepEqual([...raids[0].res], [1, 2, 3, 4]);
    assert.ok(Math.abs(raids[0].at - (before + 600000)) < 2000);
  } finally { p.close(); }
});

test('rally overview with no returning troops clears the village raids', () => {
  const stored = { _w4deliv: { [KEY]: { raids: [{ at: Date.now() + 3600000, res: [5, 5, 5, 5] }], merchants: [] } } };
  const p = page(rally(''), RALLY_URL, stored);
  return p.ready.then(() => {
    try {
      p.w.scanDeliveries();
      assert.equal(p.data._w4deliv[KEY], undefined);
    } finally { p.close(); }
  });
});

test('the rally point opened from the village view (/slot, no tab) is read as the overview', async () => {
  const p = page(rally(returning(600, [7, 0, 0, 0])), 'https://ts9.x1.example.travian.com/slot?id=39');
  await p.ready;
  try {
    p.w.scanDeliveries();
    assert.equal(p.data._w4deliv[KEY].raids[0].res[0], 7);
  } finally { p.close(); }
});

test('other rally point tabs are not read as the overview', async () => {
  const stored = { _w4deliv: { [KEY]: { raids: [{ at: Date.now() + 3600000, res: [5, 5, 5, 5] }], merchants: [] } } };
  const p = page(rally(''), 'https://ts9.x1.example.travian.com/building?id=16&tt=2', stored);
  await p.ready;
  try {
    p.w.scanDeliveries();
    assert.equal(p.data._w4deliv[KEY].raids.length, 1);
  } finally { p.close(); }
});

test('a filtered rally view without returning troops keeps cached raids', async () => {
  const at = Date.now() + 3600000;
  const stored = { _w4deliv: { [KEY]: { raids: [{ at, res: [5, 5, 5, 5] }], merchants: [] } } };
  const p = page(rally(outgoing), RALLY_URL + '&filter=2', stored);
  await p.ready;
  try {
    p.w.scanDeliveries();
    assert.equal(p.data._w4deliv[KEY].raids[0].at, at);
  } finally { p.close(); }
});

test('marketplace caches incoming deliveries and ignores outgoing and returning merchants', async () => {
  const html = market({
    incoming: [marketDelivery('transport', [0, 0, 0, '6,206'], '01:57:44')],
    outgoing: [marketDelivery('transport', [75, 75, 75, 75], '00:01:56'), marketDelivery('return', [0, 0, 0, 600], '00:16:19')],
  });
  const p = page(html, MARKET_URL);
  await p.ready;
  try {
    const before = Date.now();
    p.w.scanDeliveries();
    const m = p.data._w4deliv[KEY].merchants;
    assert.equal(m.length, 1);
    assert.deepEqual([...m[0].res], [0, 0, 0, 6206]);
    assert.ok(Math.abs(m[0].at - (before + (1 * 3600 + 57 * 60 + 44) * 1000)) < 2000);
  } finally { p.close(); }
});

test('marketplace without an incoming group clears cached merchants', async () => {
  const stored = { _w4deliv: { [KEY]: { raids: [], merchants: [{ at: Date.now() + 3600000, res: [1, 1, 1, 1] }] } } };
  const p = page(market({ outgoing: [marketDelivery('transport', [75, 75, 75, 75], '00:01:56')] }), MARKET_URL, stored);
  await p.ready;
  try {
    p.w.scanDeliveries();
    assert.equal(p.data._w4deliv[KEY], undefined);
  } finally { p.close(); }
});

test('a collapsed incoming list keeps cached deliveries after the last shown', async () => {
  const late = Date.now() + 5 * 3600000;
  const stored = { _w4deliv: { [KEY]: { raids: [], merchants: [{ at: late, res: [1, 1, 1, 1] }] } } };
  const html = market({ incoming: [marketDelivery('transport', [100, 0, 0, 0], '00:10:00')], showAll: true });
  const p = page(html, MARKET_URL, stored);
  await p.ready;
  try {
    p.w.scanDeliveries();
    const m = p.data._w4deliv[KEY].merchants;
    assert.equal(m.length, 2);
    assert.equal(m[1].at, late);
  } finally { p.close(); }
});

test('upcomingDeliveries returns the active village events in hours, past ones dropped', async () => {
  const now = Date.now();
  const stored = { _w4deliv: {
    [KEY]: { raids: [{ at: now + 1800000, res: [10, 0, 0, 0] }, { at: now - 1000, res: [9, 9, 9, 9] }], merchants: [{ at: now + 3600000, res: [0, 0, 0, 50] }] },
    '[ts9.x1.example]_888': { raids: [{ at: now + 60000, res: [1, 1, 1, 1] }], merchants: [] },
  } };
  const p = page('', 'https://ts9.x1.example.travian.com/village', stored);
  await p.ready;
  try {
    const ev = p.w.upcomingDeliveries();
    assert.equal(ev.length, 2);
    assert.ok(Math.abs(ev[0].inHours - 0.5) < 0.01);
    assert.deepEqual([...ev[1].res], [0, 0, 0, 50]);
  } finally { p.close(); }
});

test('a scan before the cache loads writes nothing; afterwards other entries survive', async () => {
  const later = Date.now() + 3600000;
  const stored = { _w4deliv: {
    '[ts9.x1.example]_888': { raids: [{ at: later, res: [1, 1, 1, 1] }], merchants: [] },
    [KEY]: { raids: [], merchants: [{ at: later, res: [0, 0, 0, 9] }] },
  } };
  const p = page(rally(returning(600, [1, 2, 3, 4])), RALLY_URL, stored);
  try {
    p.w.scanDeliveries();
    assert.equal(Object.keys(p.data._w4deliv).length, 2);
    assert.deepEqual([...p.data._w4deliv[KEY].raids], []);
    await p.ready;
    p.w.scanDeliveries();
    assert.equal(p.data._w4deliv['[ts9.x1.example]_888'].raids[0].at, later);
    assert.equal(p.data._w4deliv[KEY].merchants[0].at, later);
    assert.equal(p.data._w4deliv[KEY].raids.length, 1);
  } finally { p.close(); }
});

test('unchanged deliveries are not written again', async () => {
  const p = page(rally(returning(600, [1, 2, 3, 4])), RALLY_URL);
  await p.ready;
  try {
    let writes = 0;
    const set = p.w.chrome.storage.local.set;
    p.w.chrome.storage.local.set = async o => { writes++; return set(o); };
    p.w.scanDeliveries();
    p.w.scanDeliveries();
    assert.equal(writes, 1);
  } finally { p.close(); }
});
