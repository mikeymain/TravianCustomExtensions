// Incoming merchants and animal kill rewards feed the FNPC time
// (TravianQoL features/fnpc/deliveries.js). Marketplace fixtures follow the
// live delivery overview markup (2026-11-25), with names and ids replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'fnpc');
const HOST = 'ts9.x1.example.travian.com';

// Active village "V" at (25|30): map id (200 - 30) * 401 + (25 + 201) = 68396.
const SIDEBAR = `<div class="villageList"><div class="listEntry active" data-did="777"><span class="name">V</span>
  <span class="coordinatesGrid"><span class="coordinateX">(25</span><span class="coordinateY">30)</span></span></div></div>`;

function page(html, url, stored = {}) {
  const dom = new JSDOM(`<html><body>${SIDEBAR}${html}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  const data = { ...stored };
  w.chrome = {
    storage: {
      local: {
        get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, data[k]])),
        set: async (o) => { Object.assign(data, o); },
      },
      onChanged: { addListener() {}, removeListener() {} },
    },
  };
  for (const f of ['sim.js', 'deliveries.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), dom.getInternalVMContext());
  }
  const I = w.TravianQoLFnpcIncome;
  return { w, I, data, ready: I.load(), close: () => { I.unload(); w.close(); } };
}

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
const MARKET_URL = `https://${HOST}/building?t=5&id=17`;
const KEY = `${HOST}_777`;
const DL = 'travianQoL.fnpcDeliveries';
const KILLS = 'travianQoL.oasisKills';

test('marketplace caches incoming deliveries and ignores outgoing and returning merchants', async () => {
  const html = market({
    incoming: [marketDelivery('transport', [0, 0, 0, '6,206'], '01:57:44')],
    outgoing: [marketDelivery('transport', [75, 75, 75, 75], '00:01:56'), marketDelivery('return', [0, 0, 0, 600], '00:16:19')],
  });
  const p = page(html, MARKET_URL);
  await p.ready;
  try {
    const before = Date.now();
    p.I.scanDeliveries();
    const m = p.data[DL][KEY];
    assert.equal(m.length, 1);
    assert.deepEqual([...m[0].res], [0, 0, 0, 6206]);
    assert.ok(Math.abs(m[0].at - (before + (1 * 3600 + 57 * 60 + 44) * 1000)) < 2000);
  } finally { p.close(); }
});

test('marketplace without an incoming group clears cached merchants', async () => {
  const stored = { [DL]: { [KEY]: [{ at: Date.now() + 3600000, res: [1, 1, 1, 1] }] } };
  const p = page(market({ outgoing: [marketDelivery('transport', [75, 75, 75, 75], '00:01:56')] }), MARKET_URL, stored);
  await p.ready;
  try {
    p.I.scanDeliveries();
    assert.equal(p.data[DL][KEY], undefined);
  } finally { p.close(); }
});

test('a collapsed incoming list keeps cached deliveries after the last shown', async () => {
  const late = Date.now() + 5 * 3600000;
  const stored = { [DL]: { [KEY]: [{ at: late, res: [1, 1, 1, 1] }] } };
  const html = market({ incoming: [marketDelivery('transport', [100, 0, 0, 0], '00:10:00')], showAll: true });
  const p = page(html, MARKET_URL, stored);
  await p.ready;
  try {
    p.I.scanDeliveries();
    const m = p.data[DL][KEY];
    assert.equal(m.length, 2);
    assert.equal(m[1].at, late);
  } finally { p.close(); }
});

test('upcomingDeliveries returns the active village merchants in hours, past ones dropped', async () => {
  const now = Date.now();
  const stored = { [DL]: {
    [KEY]: [{ at: now - 1000, res: [9, 9, 9, 9] }, { at: now + 1800000, res: [0, 0, 0, 50] }],
    [`${HOST}_888`]: [{ at: now + 60000, res: [1, 1, 1, 1] }],
  } };
  const p = page('', `https://${HOST}/village`, stored);
  await p.ready;
  try {
    const ev = p.I.upcomingDeliveries();
    assert.equal(ev.length, 1);
    assert.ok(Math.abs(ev[0].inHours - 0.5) < 0.01);
    assert.deepEqual([...ev[0].res], [0, 0, 0, 50]);
  } finally { p.close(); }
});

test('a scan before the cache loads writes nothing', () => {
  const p = page(market({ incoming: [marketDelivery('transport', [1, 2, 3, 4], '00:10:00')] }), MARKET_URL);
  try {
    p.I.scanDeliveries();
    assert.equal(p.data[DL], undefined);
  } finally { p.close(); }
});

test('animal kills by the active village become an hourly income; others are ignored', async () => {
  const now = Date.now();
  const kill = (minsAgo, n, from) => ({ id: String(minsAgo), t: now - minsAgo * 60000, n, ...(from ? { from } : {}) });
  const stored = { [KILLS]: {
    [`${HOST}|1`]: { seen: [], kills: [
      kill(30, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0], { d: 68396, name: 'other name' }), // same village by map id
      kill(60, [0, 0, 0, 0, 0, 0, 0, 0, 0, 2], { d: 1, name: 'V' }), // same village by name: 2 elephants
      kill(90, [5, 0, 0, 0, 0, 0, 0, 0, 0, 0], { d: 2, name: 'W' }), // another village
      kill(200, [7, 0, 0, 0, 0, 0, 0, 0, 0, 0], { d: 68396, name: 'V' }), // older than 3 hours
      kill(10, [4, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // attacker unknown (read before 1.9.0)
    ] },
    ['other.travian.com|1']: { seen: [], kills: [kill(5, [9, 0, 0, 0, 0, 0, 0, 0, 0, 0], { d: 68396, name: 'V' })] },
  } };
  const p = page('', `https://${HOST}/dorf1.php`, stored);
  await p.ready;
  try {
    const ev = p.I.animalIncomeEvent();
    // (3 rats x 160 + 2 elephants x 800) over 3 hours, split over four resources.
    assert.equal(ev.inHours, 0);
    ev.prod.forEach((v) => assert.ok(Math.abs(v - (3 * 160 + 2 * 800) / 3 / 4) < 1e-9));
  } finally { p.close(); }
});

test('no animal kills gives no animal income', async () => {
  const p = page('', `https://${HOST}/dorf1.php`);
  await p.ready;
  try {
    assert.equal(p.I.animalIncomeEvent(), null);
  } finally { p.close(); }
});

// Background refresh: FNPC reads merchants without the user opening the marketplace.
function fetchPage(responses, stored = {}) {
  const p = page('', `https://${HOST}/dorf2.php`, stored);
  const urls = [];
  Object.defineProperty(p.w.document, 'hidden', { get: () => false });
  p.w.setTimeout = (fn) => { fn(); return 0; };
  p.w.fetch = async (url) => {
    urls.push(url);
    const body = responses[urls.length - 1] ?? '';
    return { ok: true, text: async () => `<html><body>${body}</body></html>` };
  };
  return { ...p, urls };
}

test('background refresh reads only the marketplace, once per cooldown', async () => {
  const p = fetchPage([SIDEBAR + market({ incoming: [marketDelivery('', [5, 6, 7, 8], '0:10:00')] })]);
  await p.ready;
  try {
    await p.I.fetchDeliveries();
    assert.deepEqual(p.urls, ['/build.php?gid=17&t=5']);
    assert.deepEqual([...p.data[DL][KEY][0].res], [5, 6, 7, 8]);
    await p.I.fetchDeliveries();
    assert.equal(p.urls.length, 1);
  } finally { p.close(); }
});

test('a fetched page for another village keeps the cached deliveries', async () => {
  const other = SIDEBAR.replace('777', '888');
  const cached = { [KEY]: [{ at: Date.now() + 600000, res: [9, 9, 9, 9] }] };
  const p = fetchPage([other + market()], { [DL]: cached });
  await p.ready;
  try {
    await p.I.fetchDeliveries();
    assert.equal(p.urls.length, 1);
    assert.deepEqual([...p.I.upcomingDeliveries()[0].res], [9, 9, 9, 9]);
  } finally { p.close(); }
});
