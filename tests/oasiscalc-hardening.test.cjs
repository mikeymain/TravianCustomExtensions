const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function setup() {
  const { document } = parseHTML('<html><body><input id="_vpmode" value="GRID"></body></html>');
  const timers = new Map();
  let timerId = 0;
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    console,
  });
  for (const file of ['constants.js', 'utils.js', 'scanner.js', 'coverage.js', 'storage.js', 'analyzer.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext('var __renders = 0; renderResults = () => { __renders++; }; updateDBCount = () => {}; updateServerTypeBadge = () => {};', context);
  const run = code => vm.runInContext(code, context);
  return { run, context, flush: () => { const p = [...timers.values()]; timers.clear(); p.forEach(fn => fn()); } };
}
const animals = '<table><tr><td><img class="unit u31"></td><td class="val">12</td></tr></table>';

test('a tile that throws still saves and renders the tiles processed before it', () => {
  const s = setup();
  s.run(`const __inspect = inspectOasisTile;
    inspectOasisTile = (t) => { if (t.position.x === 99) throw new Error('bad tile'); return __inspect(t); };`);
  const tiles = [
    { position: { x: 25, y: 56 }, title: '{k.fo}', text: animals },
    { position: { x: 99, y: 56 }, title: '{k.fo}', text: animals },
  ];
  assert.throws(() => s.run(`analyzeTiles(${JSON.stringify(tiles)})`), /bad tile/);
  assert.equal(s.run('resultsMap.has("25|56")'), true);
  s.flush();
  assert.ok(s.run('__renders') > 0, 'results were rendered');
});

test('Fetch Troops treats an error page or login redirect as a failure, not as zero troops', async () => {
  const s = setup();
  const page = (ok, url, status = 200) => async () => ({ ok, status, url, text: async () => '<html><body></body></html>' });
  s.context.fetch = page(false, 'https://ts6.x1.europe.travian.com/build.php?gid=16&tt=1', 502);
  await assert.rejects(s.run('fetchVillageTroops("1")'), /unavailable/);
  s.context.fetch = page(true, 'https://ts6.x1.europe.travian.com/login.php');
  await assert.rejects(s.run('fetchVillageTroops("1")'), /unavailable/);
  s.context.fetch = page(true, 'https://ts6.x1.europe.travian.com/build.php?gid=16&tt=1');
  await assert.rejects(s.run('fetchVillageTroops("1")'), /no rally point/);
  const rally = (url, body) => async () => ({ ok: true, status: 200, url, text: async () => body });
  s.context.fetch = rally('https://ts6.x1.europe.travian.com/build.php?gid=16&tt=1',
    '<html><body><div id="build" class="gid16 level3"></div></body></html>');
  assert.deepEqual(JSON.parse(JSON.stringify(await s.run('fetchVillageTroops("1")'))), {});
});

test('Fetch Troops reads the rally point on the new /building route', async () => {
  const s = setup();
  const body = `<html><body><div id="build" class="gid16 level3"><table class="troop_details">
    <tbody class="units"><tr id="unitRowAtTown"><th class="coords"></th>
      <td class="uniticon"><img class="unit u21"></td><td class="uniticon"><img class="unit u22"></td></tr></tbody>
    <tbody class="units last"><tr><th></th><td class="unit">12</td><td class="unit">0</td></tr></tbody>
  </table></div></body></html>`;
  s.context.fetch = async () => ({ ok: true, status: 200, redirected: true,
    url: 'https://ts6.x1.europe.travian.com/building?tt=1&filter=3&id=16', text: async () => body });
  assert.deepEqual(JSON.parse(JSON.stringify(await s.run('fetchVillageTroops("1")'))), { '3-1': 12 });
});

const TOTALS_PAGE = `<html><body><table id="troops">
  <thead><tr><th class="villageName">Village</th><td class="unit"><i class="unit u21"></i></td>
    <td class="unit"><i class="unit u24"></i></td><td class="unit"><i class="unit uhero"></i></td></tr></thead>
  <tbody class="hl"><tr><td class="villageName"><a href="/building?newdid=11&id=16">A</a></td><td>269</td><td>191</td><td>1</td></tr></tbody>
  <tbody><tr><td class="villageName"><a href="/building?newdid=22&id=16">B</a></td><td>40</td><td class="none">0</td><td class="none">0</td></tr></tbody>
  <tbody class="sum"><tr><td class="vil">Sum</td><td>309</td><td>191</td><td>1</td></tr></tbody>
</table></body></html>`;

test('Fetch Troops reads every village total from the troops overview, without the hero or sum row', async () => {
  const s = setup();
  s.context.fetch = async () => ({ ok: true, status: 200, text: async () => TOTALS_PAGE });
  assert.deepEqual(JSON.parse(JSON.stringify(await s.run('fetchOwnTroopTotals()'))),
    { 11: { '3-1': 269, '3-4': 191 }, 22: { '3-1': 40 } });
  s.context.fetch = async () => ({ ok: true, status: 200, text: async () => '<html><body></body></html>' });
  assert.equal(await s.run('fetchOwnTroopTotals()'), null);
  s.context.fetch = async () => ({ ok: false, status: 500, text: async () => '' });
  assert.equal(await s.run('fetchOwnTroopTotals()'), null);
});

test('the send cap is the village total of the unit, lowered by Max troops', () => {
  const s = setup();
  s.run(`getActiveVillage = () => ({ did: "11" }); villageTroopTotals = { 11: { "3-4": 191 } };
    document.body.insertAdjacentHTML("beforeend", '<input id="_vpmax-troops" value="0">');`);
  const tt = '{ id: "u24" }';
  assert.equal(s.run(`troopSendCap(${tt})`), 191);
  s.run('document.getElementById("_vpmax-troops").value = "100"');
  assert.equal(s.run(`troopSendCap(${tt})`), 100);
  s.run('document.getElementById("_vpmax-troops").value = "0"');
  assert.equal(s.run('troopSendCap({ id: "u21" })'), 0);
});

test('occupied oases are tracked and cleared when seen free again', () => {
  const s = setup();
  const occ = { position: { x: 30, y: 10 }, title: '{k.bt}', text: '<a href="/profile/5">p</a>' };
  const free = { position: { x: 30, y: 10 }, title: '{k.fo}', text: animals };
  s.run(`var __occ = []; saveOccupiedOases = (c) => { __occ.push(c); };`);
  s.run(`analyzeTiles(${JSON.stringify([occ])})`);
  assert.equal(s.run('occupiedOases.has("30|10")'), true);
  assert.ok(s.run('__occ[0]["30|10"]') > 0);
  s.run(`analyzeTiles(${JSON.stringify([free])})`);
  assert.equal(s.run('occupiedOases.has("30|10")'), false);
  assert.equal(s.run('__occ[1]["30|10"]'), null);
});
