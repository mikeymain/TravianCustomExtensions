const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function loadCore() {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'features/build-order/core.js'), 'utf8'), ctx);
  return ctx.TravianQoLBuildOrder;
}

const crop15 = () => Array.from({ length: 18 }, (_, i) => ({ slot: i + 1, gid: i < 15 ? 4 : i - 14, level: 5 }));
const balanced = () => Array.from({ length: 18 }, (_, i) => ({ slot: i + 1, gid: [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4][i], level: 5 }));

test('nearby oases: 7x7 range, wrap at the map edge, coverage counted', () => {
  const B = loadCore();
  const tiles = {
    '3|3': { b: [25, 0, 0, 0], o: false },
    '4|0': { b: [0, 25, 0, 0], o: false },
    '-200|0': { b: [0, 0, 25, 0], o: false },
    '1|1': 0,
    '0|0': 0,
  };
  const near = B.nearbyOases(0, 0, tiles);
  assert.deepEqual([...near.oases.map((o) => `${o.x}|${o.y}`)], ['3|3']);
  assert.equal(near.total, 48);
  assert.equal(near.seen, 2, 'village tile not counted');

  const edge = B.nearbyOases(198, 0, tiles);
  assert.deepEqual([...edge.oases.map((o) => `${o.x}|${o.y}`)], ['-200|0'], 'x=-200 is 3 tiles from x=198');
});

test('rank: 15-cropper takes crop 50% over lumber 25 + crop 25, occupied skipped', () => {
  const B = loadCore();
  const oases = [
    { x: 1, y: 0, bonus: [25, 0, 0, 25], occupied: false },
    { x: 2, y: 0, bonus: [0, 0, 0, 50], occupied: false },
    { x: 3, y: 0, bonus: [0, 0, 0, 50], occupied: true },
  ];
  const ranked = B.rankOases(crop15(), oases);
  assert.equal(ranked.length, 2);
  assert.deepEqual([ranked[0].x, ranked[0].y], [2, 0]);
  assert.ok(ranked[0].gain > ranked[1].gain);
});

test('rank: balanced village prefers a double oasis over crop 25%', () => {
  const B = loadCore();
  const ranked = B.rankOases(balanced(), [
    { x: 1, y: 0, bonus: [0, 0, 0, 25], occupied: false },
    { x: 2, y: 0, bonus: [0, 0, 25, 25], occupied: false },
  ]);
  assert.deepEqual([...ranked.map((o) => o.x)], [2, 1]);
});

function loadPage(url, html) {
  const dom = new JSDOM(`<html><head></head><body>${html}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window, local = {};
  w.chrome = { storage: {
    local: {
      get: (k, cb) => cb(k in local ? { [k]: local[k] } : {}),
      set: (o) => Object.assign(local, o),
    },
    onChanged: { addListener() {}, removeListener() {} },
  } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['lib/registry.js', 'features/build-order/core.js', 'features/build-order/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  const feature = w.TravianQoL.features.find((f) => f.id === 'build-order');
  return { w, doc: w.document, local, feature };
}

const MAP = 'https://ts1.x1.europe.travian.com/map';
const KEY = 'travianQoL.mapTiles.ts1.x1.europe.travian.com';
const tip = (title, text) => `<div class="tippy-box" data-state="visible" data-theme="travian" role="tooltip"><div class="tippy-content"><div class="title">${title}</div><div class="text">${text}</div></div></div>`;
const coords = (x, y) => `‭<span class="coordinates coordinatesWrapper"><span class="coordinateX">(‭${x}‬</span><span class="coordinatePipe">|</span><span class="coordinateY">‭${y}‬)</span></span>‬`;

test('map: oasis tooltips and plain tiles are recorded', async () => {
  const h = loadPage(MAP, '');
  h.feature.init();
  h.doc.body.insertAdjacentHTML('beforeend', tip('Occupied oasis', `${coords('12', '−‭135‬')}<span class="tileDistance">Distance: 3.16</span><br><i class="r1"></i> Lumber 25%<br><i class="r4"></i> Crop 25%<br>Player Someone`));
  await wait(20);
  h.doc.body.insertAdjacentHTML('beforeend', tip('Unoccupied oasis', `${coords('5', '6')}<br><i class="r4"></i> Crop 50%`));
  await wait(20);
  h.doc.body.insertAdjacentHTML('beforeend', tip('Abandoned valley 5-4-3-6', `${coords('7', '8')}`));
  await wait(600);
  assert.deepEqual(JSON.parse(JSON.stringify(h.local[KEY])), {
    '12|-135': { b: [25, 0, 0, 25], o: true },
    '5|6': { b: [0, 0, 0, 50], o: false },
    '7|8': 0,
  });
  h.feature.destroy();
  h.w.close();
});

test('map: oasis tile details are recorded', async () => {
  const h = loadPage(MAP, '');
  h.feature.init();
  h.doc.body.insertAdjacentHTML('beforeend', `<div id="tileDetails" class="oasis oasis-11"><h1 class="titleInHeader">Unoccupied oasis ‭<span class="coordinates coordinatesWrapper"><span class="coordinateX">(‭−‭6‬‬</span><span class="coordinatePipe">|</span><span class="coordinateY">‭−‭78‬‬)</span></span>‬</h1>
    <div id="map_details"><table id="distribution"><tbody>
    <tr><td class="ico"><i class="r3"></i></td><td class="val">‭‭25‬%‬</td><td class="desc">Iron</td></tr>
    <tr><td class="ico"><i class="r4"></i></td><td class="val">‭‭25‬%‬</td><td class="desc">Crop</td></tr>
    </tbody></table></div></div>`);
  await wait(600);
  assert.deepEqual(JSON.parse(JSON.stringify(h.local[KEY])), { '-6|-78': { b: [0, 0, 25, 25], o: false } });
  h.feature.destroy();
  h.w.close();
});

test('settings tab: Use best refreshes filled plans, keeps owned oases, and handles zero recommendations', async () => {
  const host = 'ts1.x1.europe.travian.com';
  const setupKey = `travianQoL.buildOasis.${host}`;
  const store = {
    [`travianQoL.buildFields.${host}`]: { 77: { name: 'Home', fields: crop15(), x: 0, y: 0, updatedAt: Date.now() } },
    [KEY]: {
      '1|0': { b: [25, 0, 0, 25], o: false },
      '2|0': { b: [0, 0, 0, 50], o: false },
      '0|2': { b: [0, 0, 0, 50], o: true },
      '9|9': { b: [0, 0, 0, 50], o: false },
      '1|1': 0,
    },
    [setupKey]: { 77: { oases: [{ type: 'i25', owned: true }, { type: 'c25', owned: false }, { type: 'l25', owned: false }] } },
  };
  let storageChanged;
  const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = { tabs: { query: async () => [] }, storage: { local: { get: async () => store, set: (o, cb) => { Object.assign(store, o); cb && cb(); } }, onChanged: { addListener(fn) { storageChanged = fn; } } } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx);
  await wait(50);
  const near = w.document.querySelector('.bo-near');
  assert.match(near.textContent, /Seen 4\/48/);
  assert.deepEqual([...near.querySelectorAll('.bo-near__xy')].map((e) => e.textContent), ['(2|0)', '(1|0)']);
  const use = () => w.document.querySelector('#bo-use-best');
  assert.equal(use().disabled, false);
  use().click();
  const saved = store[setupKey][77].oases;
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { type: 'i25', owned: true },
    { type: 'f50', owned: false },
    { type: 'lf', owned: false },
  ]);
  store[KEY] = {};
  storageChanged({ [KEY]: {} }, 'local');
  await wait(50);
  assert.equal(use().disabled, false);
  use().click();
  assert.equal(store[setupKey][77].oases, saved);
  assert.match(w.document.querySelector('.bo-near [role="status"]').textContent, /No plan applied/);
  w.close();
});

test('dorf1 snapshot stores the village coordinates', async () => {
  const h = loadPage('https://ts1.x1.europe.travian.com/dorf1.php', `<div class="villageList"><div class="listEntry active" data-did="77"><span class="name">Home</span><span class="coordinatesGrid"><span class="coordinateX">(‭−‭6‬</span><span class="coordinateY">‭12‬)</span></span></div></div>
    <div id="resourceFieldContainer"><a class="resourceField gid1 buildingSlot1 level1"><div class="labelLayer">1</div></a></div>`);
  h.feature.init();
  await wait(20);
  const snap = h.local['travianQoL.buildFields.ts1.x1.europe.travian.com'][77];
  assert.equal(snap.x, -6);
  assert.equal(snap.y, 12);
  h.feature.destroy();
  h.w.close();
});
