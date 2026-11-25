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

function dorf1(stored = {}) {
  const anchors = Object.entries(SAMPLE).map(([s, [gid, level]]) => {
    const uc = s === '12' || s === '13';
    return `<a class="notNow level colorLayer resourceField gid${gid} buildingSlot${s} ${uc ? 'underConstruction' : ''} level${uc ? level - 1 : level}" href="/slot?id=${s}"><div class="labelLayer">${level}</div></a>`;
  }).join('');
  const body = `<div class="villageList"><div class="listEntry active" data-did="77"><span class="name">Home</span></div></div>
    <div id="resourceFieldContainer">${anchors}</div><table id="production"><tbody></tbody></table>`;
  const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, listeners = [];
  w.chrome = { storage: {
    local: {
      get: (k, cb) => cb(k in local ? { [k]: local[k] } : {}),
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

test('dorf1: best field glows, steps are numbered, no in-game panel, fields saved', async () => {
  const h = dorf1();
  h.feature.init();
  await wait(20);
  const first = h.doc.querySelector('a.resourceField[data-tqol-bo="1"]');
  assert.ok(first.classList.contains('buildingSlot8'));
  assert.ok(h.doc.getElementById('tqol-bo-style'));
  assert.equal(h.doc.getElementById('tqol-bo-panel'), null, 'list lives in the settings tab');
  const snap = h.local['travianQoL.buildFields.ts1.x1.europe.travian.com'][77];
  assert.equal(snap.name, 'Home');
  assert.equal(snap.fields.length, 18);
  assert.deepEqual({ ...snap.fields.find((f) => f.slot === 12) }, { slot: 12, gid: 4, level: 5 });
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
