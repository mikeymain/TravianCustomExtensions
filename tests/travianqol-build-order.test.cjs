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

// Europe 1 sample village, effective levels (slots 12 and 13 queued).
const SAMPLE = { 1: [1, 4], 2: [4, 5], 3: [1, 4], 4: [2, 6], 5: [2, 6], 6: [2, 6], 7: [3, 4], 8: [4, 4], 9: [4, 5],
  10: [3, 4], 11: [3, 4], 12: [4, 5], 13: [4, 5], 14: [1, 4], 15: [4, 5], 16: [2, 6], 17: [1, 4], 18: [2, 6] };
const sampleFields = () => Object.entries(SAMPLE).map(([s, [gid, level]]) => ({ slot: +s, gid, level }));

test('field costs and upkeep match kirilloid T4', () => {
  const B = loadCore();
  assert.deepEqual([...B.costAt(1, 2)], [65, 165, 85, 100]);
  assert.deepEqual([...B.costAt(4, 1)], [70, 90, 70, 20]);
  assert.equal(B.popAt(1, 1), 2);
  assert.equal(B.popAt(4, 1), 0);
});

test('plan picks the lowest payback and applies each step', () => {
  const B = loadCore();
  const steps = B.plan(sampleFields(), [0, 0, 0, 0], 6);
  assert.equal(steps.length, 6);
  assert.deepEqual([steps[0].slot, steps[0].from, steps[0].to], [8, 4, 5]);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].payback >= steps[i - 1].payback - 1e-9);
});

test('bonus shifts the choice and the level cap holds', () => {
  const B = loadCore();
  const fields = sampleFields().filter((f) => f.gid !== 4);
  assert.equal(B.plan(fields, [0, 0, 0, 0], 1)[0].name, 'Woodcutter');
  assert.equal(B.plan(fields, [0, 0, 200, 0], 1)[0].name, 'Iron Mine');
  assert.equal(B.plan([{ slot: 1, gid: 1, level: 10 }], [0, 0, 0, 0], 3).length, 0);
  assert.equal(B.plan([{ slot: 1, gid: 1, level: 11 }], [0, 0, 0, 0], 1)[0].to, 12);
});

test('simulate-to-20 toggle lifts the level cap only when on', () => {
  const B = loadCore();
  const crop = Array.from({ length: 15 }, (_, i) => ({ slot: i + 1, gid: 4, level: 10 }));
  assert.equal(B.maxLevelFor(crop), 10);
  assert.equal(B.maxLevelFor(crop, true), 20);
  assert.equal(B.plan(crop, [0, 0, 0, 0], 1).length, 0);
  assert.equal(B.plan(crop, [0, 0, 0, 0], 1, undefined, true)[0].to, 11);
});

function dorf1(stored = {}, sample = SAMPLE, centre = '') {
  const anchors = Object.entries(sample).map(([s, [gid, level]]) => {
    const uc = s === '12' || s === '13';
    return `<a class="notNow level colorLayer resourceField gid${gid} buildingSlot${s} ${uc ? 'underConstruction' : ''} level${uc ? level - 1 : level}" href="/slot?id=${s}"><div class="labelLayer">${level}</div></a>`;
  }).join('');
  const body = `<div class="villageList"><div class="listEntry active" data-did="77"><span class="name">Home</span></div></div>
    <div id="resourceFieldContainer">${anchors}${centre}</div><table id="production"><tbody></tbody></table>`;
  const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, listeners = [];
  w.chrome = { storage: {
    local: {
      get: (k, cb) => cb(Object.fromEntries([].concat(k).filter((key) => key in local).map((key) => [key, local[key]]))),
      set: (o) => Object.assign(local, o),
    },
    onChanged: { addListener: (fn) => listeners.push(fn), removeListener() {} },
  } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['lib/registry.js', 'features/build-order/core.js', 'features/build-order/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  const feature = w.TravianQoL.features.find((f) => f.id === 'build-order');
  return { w, doc: w.document, feature, local, listeners };
}

test('dorf1: only the best field glows, no in-game panel, fields saved', async () => {
  const h = dorf1();
  h.feature.init();
  await wait(20);
  const first = h.doc.querySelector('a.resourceField[data-tqol-bo="1"]');
  assert.equal(h.doc.querySelectorAll('a.resourceField[data-tqol-bo]').length, 1, 'one field marked');
  assert.ok(first.classList.contains('buildingSlot8'));
  assert.ok(h.doc.getElementById('tqol-bo-style'));
  assert.equal(h.doc.getElementById('tqol-bo-panel'), null, 'list lives in the settings tab');
  const snap = h.local['travianQoL.buildFields.ts1.x1.europe.travian.com'][77];
  assert.equal(snap.name, 'Home');
  assert.equal(snap.fields.length, 18);
  assert.deepEqual({ ...snap.fields.find((f) => f.slot === 12) }, { slot: 12, gid: 4, level: 5, building: true });
  h.feature.destroy();
  assert.equal(h.doc.querySelectorAll('[data-tqol-bo]').length, 0);
  h.w.close();
});

test('dorf1: saved per-village bonus is used, settings edits re-rank live', async () => {
  const key = 'travianQoL.buildOrder.ts1.x1.europe.travian.com';
  const h = dorf1({ [key]: { 77: [0, 0, 300, 0] } });
  h.feature.init();
  await wait(20);
  assert.ok(h.doc.querySelector('a.resourceField[data-tqol-bo="1"]').classList.contains('gid3'));
  h.listeners.forEach((fn) => fn({ [key]: { newValue: { 77: [0, 0, 0, 0] } } }, 'local'));
  assert.ok(h.doc.querySelector('a.resourceField[data-tqol-bo="1"]').classList.contains('buildingSlot8'));
  h.feature.destroy();
  h.w.close();
});

test('dorf1: the village centre glows when a boost building is the next step', async () => {
  const host = 'ts1.x1.europe.travian.com';
  const maxed = Object.fromEntries(Object.entries(SAMPLE).map(([slot, [gid]]) => [slot, [gid, 10]]));
  const fields = Object.entries(maxed).map(([slot, [gid, level]]) => ({ slot: +slot, gid, level }));
  const stored = { ['travianQoL.buildFields.' + host]: { 77: { name: 'Home', fields, buildings: { 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 15: 0, 37: 0 }, updatedAt: 1 } } };
  const h = dorf1(stored, maxed, '<svg class="villageCenter"><path></path></svg>');
  h.feature.init();
  await wait(20);
  assert.equal(h.doc.querySelectorAll('a.resourceField[data-tqol-bo]').length, 0, 'no field marked');
  assert.ok(h.doc.querySelector('svg.villageCenter > path[data-tqol-bo="1"]'), 'village centre marked for the Grain Mill');
  h.feature.destroy();
  h.w.close();
});

test('boost buildings: suggested once their field is ready, and raise field bonus', () => {
  const B = loadCore();
  const crop10 = Array.from({ length: 6 }, (_, i) => ({ slot: i + 1, gid: 4, level: 10 }));
  const steps = B.plan(crop10, [0, 0, 0, 0], 3, { buildings: { 15: 10 } });
  assert.equal(steps[0].kind, 'building');
  assert.equal(steps[0].name, 'Grain Mill');
  assert.deepEqual([steps[0].from, steps[0].to], [0, 1]);
  assert.equal(B.plan(crop10, [0, 0, 0, 0], 1).length, 0, 'no extra: fields only, all maxed');
  const low = [{ slot: 1, gid: 1, level: 9 }];
  const lowSteps = B.plan(low, [0, 0, 0, 0], 3, { buildings: { 15: 10 } });
  const saw = lowSteps.findIndex((s) => s.name === 'Sawmill');
  const wood10 = lowSteps.findIndex((s) => s.kind === 'field' && s.to === 10);
  assert.ok(saw === -1 || saw > wood10, 'sawmill only after woodcutter 10');
  assert.equal(B.plan(low, [0, 0, 0, 0], 3, { buildings: { 15: 3 } }).some((s) => s.name === 'Sawmill'), false, 'sawmill needs main building 5');
  assert.equal(B.boostPct({ 8: 5, 9: 2 }, 3), 35);
});

test('Hero\'s Mansion cost matches kirilloid T4', () => {
  const B = loadCore();
  assert.deepEqual([...B.MANSION.cost], [80, 120, 70, 90]);
  assert.equal(B.MANSION.k, 1.33);
});

test('planned oasis: Hero\'s Mansion step to 10 for the first oasis', () => {
  const B = loadCore();
  const crop = Array.from({ length: 15 }, (_, i) => ({ slot: i + 1, gid: 4, level: 10 }));
  const steps = B.plan(crop, [0, 0, 0, 0], 6, { buildings: { 15: 10, 8: 5, 9: 5, 37: 9 }, plannedOases: [[0, 0, 0, 50]], ownedOases: 0 });
  const oasis = steps.find((s) => s.kind === 'oasis');
  assert.ok(oasis, 'oasis step planned');
  assert.deepEqual([oasis.from, oasis.to], [9, 10]);
  assert.equal(steps.filter((s) => s.kind === 'oasis').length, 1, 'taken once');
});

test('village centre: building levels are saved next to the fields', async () => {
  const body = `<div class="villageList"><div class="listEntry active" data-did="77"><span class="name">Home</span></div></div>
    <div id="villageContent">
      <div class="buildingSlot a33 g37" data-gid="37"><a data-level="9" class="level"></a></div>
      <div class="buildingSlot a35 g8" data-gid="8"><a data-level="4" class="level underConstruction"></a></div>
      <div class="buildingSlot a26 g15" data-gid="15"><a data-level="15" class="level"></a></div>
    </div>`;
  const key = 'travianQoL.buildFields.ts1.x1.europe.travian.com';
  const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/village', runScripts: 'outside-only' });
  const w = dom.window, local = { [key]: { 77: { name: 'Home', fields: [{ slot: 1, gid: 4, level: 3 }], updatedAt: 1 } } };
  w.chrome = { storage: { local: { get: (k, cb) => cb(k in local ? { [k]: local[k] } : {}), set: (o) => Object.assign(local, o) }, onChanged: { addListener() {}, removeListener() {} } } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['lib/registry.js', 'features/build-order/core.js', 'features/build-order/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  const feature = w.TravianQoL.features.find((f) => f.id === 'build-order');
  feature.init();
  await wait(20);
  const entry = local[key][77];
  assert.deepEqual({ ...entry.buildings }, { 5: 0, 6: 0, 7: 0, 8: 5, 9: 0, 15: 15, 37: 9 });
  assert.equal(entry.fields.length, 1, 'fields kept');
  feature.destroy();
  w.close();
});

test('dorf1: a field already being upgraded is skipped, the glow moves on', async () => {
  const h = dorf1();
  h.feature.init();
  await wait(20);
  const glow = () => h.doc.querySelector('a.resourceField[data-tqol-bo="1"]');
  assert.ok(glow().classList.contains('buildingSlot8'), 'best field first');
  h.doc.querySelector('a.buildingSlot8').classList.add('underConstruction');
  await wait(250);
  assert.equal(h.doc.querySelectorAll('a.resourceField[data-tqol-bo]').length, 1, 'still one glow');
  assert.ok(!glow().classList.contains('buildingSlot8'), 'queued field no longer glows');
  h.feature.destroy();
  h.w.close();
});

test('boost schedule: step when unlocked by fields, blocker when a building is missing', () => {
  const B = loadCore();
  const extra = { buildings: { 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 15: 10, 37: 0 } };
  const out = B.boostSchedule(sampleFields(), [0, 0, 0, 0], extra, 450);
  const by = Object.fromEntries(out.map((b) => [b.gid, b]));
  assert.equal(out.length, 5);
  assert.ok(by[5].step > 0, 'sawmill planned once a woodcutter reaches 10');
  assert.deepEqual({ ...by[5].blocker }, { name: 'Woodcutter', level: 10 });
  assert.ok(by[8].step > 0 && by[8].step < by[9].step, 'grain mill before bakery');
  const steps = B.plan(sampleFields(), [0, 0, 0, 0], by[5].step, extra);
  assert.equal(steps.at(-1).gid, 5, 'step number points at the sawmill');

  const noMain = B.boostSchedule(sampleFields(), [0, 0, 0, 0], { buildings: { 15: 3 } }, 450);
  const saw = noMain.find((b) => b.gid === 5);
  assert.equal(saw.step, null);
  assert.deepEqual({ ...saw.blocker }, { name: 'Main Building', level: 5 });

  const maxed = B.boostSchedule(sampleFields(), [0, 0, 0, 0], { buildings: { 5: 5, 15: 10 } }, 50);
  assert.equal(maxed.find((b) => b.gid === 5).step, null);
});

test('dorf1: the next field glows while the build queue is full', async () => {
  const full = dorf1();
  full.doc.body.insertAdjacentHTML('beforeend', '<div class="buildingList"><ul><li><span class="timer" value="60"></span></li></ul></div>');
  full.feature.init();
  await wait(20);
  assert.equal(full.doc.querySelectorAll('a.resourceField[data-tqol-bo]').length, 1, 'queue full: glow');
  full.feature.destroy();
  full.w.close();
});

test('queued fields: saved as building and listed above the plan in the settings tab', async () => {
  const h = dorf1();
  h.feature.init();
  await wait(20);
  const key = 'travianQoL.buildFields.ts1.x1.europe.travian.com';
  const fields = h.local[key][77].fields;
  assert.deepEqual([...fields.filter((f) => f.building).map((f) => f.slot)], [12, 13]);
  h.feature.destroy();
  h.w.close();

  const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  const store = { [key]: { 77: { name: 'Home', fields, updatedAt: Date.now() } } };
  w.chrome = { tabs: { query: async () => [] }, storage: { local: { get: async () => store, set: (o, cb) => cb && cb() }, onChanged: { addListener() {} } } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx);
  await wait(50);
  const rows = [...w.document.querySelectorAll('.bo__table tbody tr.is-queued')];
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /Cropland4 → 5Upgrading/);
  assert.ok(rows[1].nextElementSibling.classList.contains('is-next'), 'plan follows the queued rows');
  w.close();
});
