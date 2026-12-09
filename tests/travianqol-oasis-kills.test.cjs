// Animal kill scraping. Row markup follows the live farm list and report
// pages (2026-11-27), with names, coordinates and ids replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'travianQoL.oasisKills';
const ID = 'ts1.x1.europe.travian.com|500';

function harness(body, { stored = {}, reports = {}, tile = '' } = {}) {
  const dom = new JSDOM(`<html><body><div id="content">${body}</div></body></html>`, { url: 'https://ts1.x1.europe.travian.com/building?tt=99&id=16', runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, fetched = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
    const list = Array.isArray(keys) ? keys : [keys];
    const out = Object.fromEntries(list.filter(k => k in local).map(k => [k, local[k]]));
    return cb ? cb(out) : Promise.resolve(out);
  };
  w.chrome = {
    storage: {
      sync: { get: (k, cb) => cb({}) },
      local: { get, set: (o, cb) => { Object.assign(local, o); cb?.(); return Promise.resolve(); } },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage() {} },
  };
  w.browser = w.chrome;
  // jsdom reports a hidden document by default; a real farm list tab is visible.
  Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => false });
  w.fetch = async (url, opts = {}) => {
    fetched.push(url);
    if (url.endsWith('/api/v1/map/tile-details')) {
      return { ok: true, json: async () => ({ html: tile, body: JSON.parse(opts.body) }) };
    }
    const id = new URL(url).searchParams.get('id');
    return { ok: true, url, text: async () => reports[id] ?? '<html></html>' };
  };
  // Skip the randomised waits.
  const realTimeout = w.setTimeout.bind(w);
  w.setTimeout = (fn, ms) => realTimeout(fn, ms >= 1000 ? 0 : ms);
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, local, fetched, close: () => w.close() };
}

const row = ({ report = 'r1', pop = 0 } = {}) =>
  `<tr class="slot"><td class="selection"><label class="checkbox"><input data-farm-list-id="1" data-slot-id="500" type="checkbox"></label></td>
  <td class="target"><a><span>Unoccupied oasis</span></a></td><td class="population"><span>${pop}</span></td>
  <td class="troops"><div><span><i class="unit_small tribe3 t4"></i><span class="value">10</span></span></div></td>
  <td class="lastRaid"><div class="lastRaidWrapper"><a class="lastRaidReport " href="/report?id=${report}&amp;s=1"><i class="lastRaidState attack_won_withoutLosses_small"></i><span class="value">04:38:03</span></a>
  <div class="lastRaidBounty"><i class="bounty_full_small"></i><span class="value">75</span></div>
  <div class="averageRaidBounty"><svg viewBox="0 0 82 100"></svg><span class="value">300</span></div></div></td></tr>`;
const list = r => `<div class="buildRallyPointFarmList"><table class="slots"><tbody>${r}</tbody></table></div>`;
const natureReport = dead => '<html><body><table><tbody class="units"><tr>' +
  Array.from({ length: 10 }, (_, i) => `<td class="uniticon"><img class="unit u${31 + i}"></td>`).join('') +
  '</tr></tbody><tbody class="units"><tr><th><i class="troopCount_small"></i></th>' + dead.map(() => '<td class="unit">5</td>').join('') +
  '</tr><tr><th><i class="troopDead_small"></i></th>' + dead.map(n => `<td class="unit">${n}</td>`).join('') + '</tr></tbody></table></body></html>';

test('first sight of a slot records its report without fetching', async () => {
  const h = harness(list(row()));
  try {
    await wait(50);
    assert.equal(h.fetched.length, 0);
    assert.deepEqual([...h.local[KEY][ID].seen], ['r1']);
    assert.equal(h.doc.querySelector('.tqol-oasis-kills'), null);
  } finally { h.close(); }
});

test('a new oasis raid report is fetched once and its kills stored, not shown on the page', async () => {
  const h = harness(list(row({ report: 'r2' })), {
    stored: { [KEY]: { [ID]: { seen: ['r1'], kills: [] } } },
    reports: { r2: natureReport([3, 2, 0, 0, 0, 0, 0, 0, 0, 0]) },
  });
  try {
    await wait(100);
    assert.equal(h.fetched.length, 1);
    assert.ok(h.fetched[0].startsWith('https://ts1.x1.europe.travian.com/report?id=r2'));
    await wait(400);
    assert.equal(h.doc.querySelector('.tqol-oasis-kills'), null, 'no badge on the farm list');
    assert.deepEqual([...h.local[KEY][ID].kills.at(-1).n.slice(0, 2)], [3, 2]);
    h.doc.querySelector('.lastRaidWrapper').append(h.doc.createElement('span'));
    await wait(400);
    assert.equal(h.fetched.length, 1, 'same report not fetched again');
  } finally { h.close(); }
});

test('village targets are never fetched', async () => {
  const h = harness(list(row({ report: 'r2', pop: 120 })), { stored: { [KEY]: { [ID]: { seen: ['r1'], kills: [] } } } });
  try {
    await wait(100);
    assert.equal(h.fetched.length, 0);
  } finally { h.close(); }
});

test('nothing is fetched while the tab is hidden', async () => {
  const h = harness('', { stored: { [KEY]: { [ID]: { seen: ['r1'], kills: [] } } }, reports: { r2: natureReport(Array(10).fill(0)) } });
  try {
    Object.defineProperty(h.doc, 'hidden', { configurable: true, get: () => true });
    h.doc.getElementById('content').innerHTML = list(row({ report: 'r2' }));
    await wait(500);
    assert.equal(h.fetched.length, 0);
    Object.defineProperty(h.doc, 'hidden', { configurable: true, get: () => false });
    h.doc.dispatchEvent(new h.w.Event('visibilitychange'));
    await wait(100);
    assert.equal(h.fetched.length, 1);
  } finally { h.close(); }
});

test('kills from the last three hours are included', () => {
  const h = harness('');
  try {
    const k = h.w.TravianQoLOasisKills;
    const now = Date.now();
    const entry = { seen: [], kills: [
      { t: now - 4 * 3600000, n: [30, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      { t: now - 2 * 3600000, n: [9, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      { t: now - 60000, n: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    ] };
    assert.equal(k.killsLastThreeHours(entry, now)[0], 10);
    assert.equal(k.killsLastThreeHours({ seen: [], kills: [] }, now), null);
  } finally { h.close(); }
});

const pad = n => String(n).padStart(2, '0');
const tileDate = t => { const d = new Date(t); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const tileRow = (id, t) => `<tr><td><img src="/img/x.gif" class="iReport iReport1" alt="Won as attacker without losses."><a href="/report?id=${id}">${tileDate(t)}</a> <a href="/report?id=${id}"><img alt="16/75" src="/img/x.gif" class="reportInfoIcon reportInfo carry half"></a></td></tr>`;

test('the tile sweep reads raids the farm list missed, with their own times', async () => {
  const now = Date.now();
  const tile = `<div id="tileDetails"><table><tbody>${tileRow('t3', now - 5 * 60000)}${tileRow('t2', now - 10 * 60000)}${tileRow('r1', now - 15 * 60000)}${tileRow('old', now - 2 * 3600000)}</tbody></table></div>`;
  const h = harness('', {
    stored: { [KEY]: { [ID]: { seen: ['r1'], kills: [], x: -25, y: -70, raidAt: now - 60000 } } },
    reports: {
      old: natureReport([3, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      t2: natureReport([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      t3: natureReport([0, 2, 0, 0, 0, 0, 0, 0, 0, 0]),
    },
    tile,
  });
  try {
    await wait(300);
    const reportFetches = h.fetched.filter(u => u.includes('/report?id='));
    assert.ok(h.fetched.some(u => u.endsWith('/api/v1/map/tile-details')), 'tile checked');
    assert.deepEqual(reportFetches.map(u => new URL(u).searchParams.get('id')).sort(), ['old', 't2', 't3'], 'only unseen raids from the last three hours');
    const entry = h.local[KEY][ID];
    assert.equal(entry.kills.length, 3);
    assert.ok(entry.kills.every(k => now - k.t < 3 * 3600000 && now - k.t > 60000), 'kill times come from the tile list');
    assert.ok(entry.tileAt >= now, 'tile check claimed');
    const fills = h.local['travianQoL.raidFill'][ID];
    assert.deepEqual([...fills.map(f => f.key)], ['old', 'r1', 't2', 't3'], 'tile raids added to bag fill, oldest first');
    assert.ok(fills.every(f => Math.abs(f.fill - 16 / 75) < 1e-9));
  } finally { h.close(); }
});

test('every read report is kept with its id, once', () => {
  const h = harness('');
  try {
    const k = h.w.TravianQoLOasisKills;
    const n = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    let e = k.addReport(undefined, 'a', n, 1000);
    e = k.addReport(e, 'b', n, 3 * 3600000);
    e = k.addReport(e, 'a', n, 1000);
    e = k.addReport(e, 'c', null);
    assert.deepEqual([...e.kills.map(x => x.id)], ['a', 'b']);
    assert.ok(e.seen.includes('c'));
  } finally { h.close(); }
});

test('the sweep skips oases with no raid in the last 30 minutes', async () => {
  const h = harness('', { stored: { [KEY]: { [ID]: { seen: ['r1'], kills: [], x: 1, y: 2, raidAt: Date.now() - 40 * 60000 } } } });
  try {
    await wait(200);
    assert.equal(h.fetched.length, 0);
  } finally { h.close(); }
});

test('parseTravianDate reads the tile date format', () => {
  const h = harness('');
  try {
    assert.equal(h.w.TravianQoLOasisKills.parseTravianDate('25.11.26, 16:09'), new Date(2026, 10, 25, 16, 9).getTime());
    assert.equal(h.w.TravianQoLOasisKills.parseTravianDate('nope'), null);
  } finally { h.close(); }
});

test('seeing an oasis slot for the first time starts no tile checks', async () => {
  const withCoords = row().replace('<a><span>Unoccupied oasis</span></a>', '<a href="/karte.php?x=-25&amp;y=-70"><span>Unoccupied oasis</span></a>');
  const h = harness(list(withCoords));
  try {
    await wait(300);
    assert.equal(h.fetched.length, 0);
    const entry = h.local[KEY][ID];
    assert.equal(entry.x, -25);
    assert.equal(entry.raidAt, undefined);
  } finally { h.close(); }
});
