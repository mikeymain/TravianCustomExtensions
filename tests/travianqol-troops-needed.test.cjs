// Farm list troops needed: round trips at the slowest unit, copies per slot.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const FILES = ['lib/registry.js', 'features/farmlist-troops-needed/core.js', 'features/farmlist-troops-needed/index.js'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function harness(body, { host = 'ts1.x1.europe.travian.com', stored = {} } = {}) {
  const dom = new JSDOM(`<html><body><div id="content">${body}</div></body></html>`, { url: `https://${host}/build.php?id=39&gid=16&tt=99`, runScripts: 'outside-only' });
  const w = dom.window;
  const local = { ...stored };
  w.chrome = {
    storage: {
      local: { get: (k, cb) => cb(Object.fromEntries([].concat(k).filter((x) => x in local).map((x) => [x, local[x]]))), set: (o) => Object.assign(local, o) },
      onChanged: { addListener() {} },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, local, core: w.TravianQoLTroopsNeeded, feature: w.TravianQoL.features[0] };
}

const row = ({ units, dist, disabled = false }) =>
  `<tr class="slot${disabled ? ' disabled' : ''}"><td class="troops"><div>${units
    .map(([tribe, t, n]) => `<span><i class="unit_small tribe${tribe} t${t}"></i><span class="value">${n}</span></span>`)
    .join('')}</div></td><td class="distance"><span class="value">&#x202D;${dist}&#x202C;</span></td></tr>`;
const list = (rows, id = 7) =>
  `<div class="farmListWrapper"><div class="farmListHeader"><div class="farmListName"><div class="name">L</div></div></div><input type="hidden" data-farm-list-id="${id}"><table class="slots"><tbody>${rows}</tbody></table></div>`;

test('travel time: TS only speeds up fields beyond 20', () => {
  const { core } = harness('');
  assert.equal(core.travelSeconds(7, 7), 3600);
  assert.equal(core.travelSeconds(40, 10, 0), 4 * 3600);
  assert.equal(core.travelSeconds(40, 10, 5), (20 + 20 / 2) / 10 * 3600);
  assert.equal(core.serverTroopSpeed('ts30.x3.europe.travian.com'), 2);
  assert.equal(core.serverTroopSpeed('ts1.x1.europe.travian.com'), 1);
});

test('slot needs ceil(round trip / interval) copies, at its slowest unit', () => {
  const { doc, core } = harness(list(
    // Gaul TT (19) + phalanx (7): phalanx speed 7, 7 fields -> 1 h each way, 2 h round trip.
    row({ units: [[3, 4, 5], [3, 1, 2]], dist: '7.0' }) +
    // TT alone, 9.5 fields -> 0.5 h each way, 1 h round trip.
    row({ units: [[3, 4, 3]], dist: '9.5' }) +
    row({ units: [[3, 4, 100]], dist: '1', disabled: true }),
  ));
  const slots = [...doc.querySelectorAll('tr.slot')].map(core.readSlot);
  const needs = core.listNeeds(slots, { intervalMin: 30 });
  assert.deepEqual(JSON.parse(JSON.stringify(needs.units)), [{ tribe: 3, t: 1, count: 8 }, { tribe: 3, t: 4, count: 5 * 4 + 3 * 2 }]);
  assert.equal(needs.slots, 2);
  assert.equal(needs.longest, 7200);
  const once = core.listNeeds(slots, { intervalMin: 600 });
  assert.equal(once.units.find((u) => u.t === 4).count, 8, 'interval longer than trips needs one set');
});

test('farm list page records slots silently and adds nothing to the page', async () => {
  const body = list(row({ units: [[3, 4, 5]], dist: '19' }).replace('<tr class="slot">', '<tr class="slot"><td><input data-slot-id="11" data-farm-list-id="7"></td>'));
  const h = harness(body, { stored: { 'travianQoL.farmSlots': { 'ts1.x1.europe.travian.com|99': { listId: '7', units: [], dist: 1, seenAt: Date.now() } } } });
  const before = h.doc.body.innerHTML;
  h.feature.init();
  await wait(10);
  assert.equal(h.doc.body.innerHTML, before);
  const slots = h.local['travianQoL.farmSlots'];
  assert.deepEqual(Object.keys(slots), ['ts1.x1.europe.travian.com|11'], 'slot removed from a shown list is dropped');
  const s = slots['ts1.x1.europe.travian.com|11'];
  assert.equal(s.listId, '7');
  assert.equal(s.list, 'L');
  assert.equal(s.dist, 19);
  assert.deepEqual(JSON.parse(JSON.stringify(s.units)), [{ tribe: 3, t: 4, count: 5 }]);
  h.feature.destroy();
});

test('settings tab shows per-list totals and follows the interval', async () => {
  const html = fs.readFileSync(path.join(dir, 'options', 'options.html'), 'utf8');
  assert.match(html, /id="tn-root"/);
  const dom = new JSDOM('<div id="tn-ts"></div><select id="tn-server"></select><div id="tn-root"></div>', { runScripts: 'outside-only' });
  const w = dom.window;
  const host = 'ts1.x1.europe.travian.com';
  let local = {
    'travianQoL.farmSlots': { [`${host}|1`]: { listId: '7', list: 'Oases', listIndex: 0, dist: 19, disabled: false, units: [{ tribe: 3, t: 4, count: 5 }] } },
  };
  const listeners = [];
  w.chrome = { storage: {
    local: {
      get: async (k) => Object.fromEntries(k.filter((x) => x in local).map((x) => [x, local[x]])),
      set: async (o) => { local = { ...local, ...o }; const changes = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }])); listeners.forEach((fn) => fn(changes, 'local')); },
    },
    onChanged: { addListener: (fn) => listeners.push(fn) },
  } };
  w.TravianQoLServer = { ready: Promise.resolve(), list: () => [host], pick: (h) => h[0], set() {}, onChange() {} };
  const ctx = dom.getInternalVMContext();
  for (const f of ['features/farmlist-troops-needed/core.js', 'options/troops-needed.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  await wait(10);
  const count = () => w.document.querySelector('.tn__unit-count').textContent;
  assert.equal(w.document.querySelector('.tn__list--total .tn__name').textContent, 'Total');
  assert.equal(w.document.querySelector('.tn__list:not(.tn__list--total) .tn__name').textContent, 'Oases');
  // 19 fields at 19/h = 2 h round trip; default 10 min -> 12 copies of 5.
  assert.equal(count(), '60');
  const input = w.document.querySelector('.tn__list .tn__input');
  input.value = '60';
  input.dispatchEvent(new w.Event('change'));
  await wait(10);
  assert.equal(count(), '10');
  assert.equal(local['travianQoL.troopsNeeded'].intervals[`${host}|7`], 60);

  // Switching a list off moves it to the collapsed Off section without totals.
  const sw = w.document.querySelector('.tn__list .switch');
  sw.checked = false;
  sw.dispatchEvent(new w.Event('change'));
  await wait(10);
  assert.equal(local['travianQoL.troopsNeeded'].off[`${host}|7`], true);
  assert.equal(w.document.querySelector('.tn__unit-count'), null);
  assert.equal(w.document.querySelector('.tn__off summary').textContent, 'Off (1)');
  const back = w.document.querySelector('.tn__list--off .switch');
  back.checked = true;
  back.dispatchEvent(new w.Event('change'));
  await wait(10);
  assert.equal(count(), '10');
  assert.equal(w.document.querySelector('.tn__off'), null);
});

test('totalUnits sums the same unit across lists', () => {
  const w = { document: { getElementById: () => null } };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'options/troops-needed.js'), 'utf8'), { window: w, document: w.document });
  const totals = w.TravianQoLTroopsNeededTab.totalUnits([
    [{ tribe: 3, t: 4, count: 74 }, { tribe: 3, t: 6, count: 74 }],
    [{ tribe: 3, t: 4, count: 7 }, { tribe: 3, t: 1, count: 300 }],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(totals)), [
    { tribe: 3, t: 1, count: 300 },
    { tribe: 3, t: 4, count: 81 },
    { tribe: 3, t: 6, count: 74 },
  ]);
});

test('villageTotals groups switched-on lists by sending village', () => {
  const w = { document: { getElementById: () => null } };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'options/troops-needed.js'), 'utf8'), { window: w, document: w.document });
  const entry = (village, units) => ({ list: { village }, needs: { units } });
  const groups = w.TravianQoLTroopsNeededTab.villageTotals([
    entry('Capital', [{ tribe: 3, t: 4, count: 74 }]),
    entry('North', [{ tribe: 3, t: 1, count: 300 }]),
    entry('Capital', [{ tribe: 3, t: 4, count: 7 }]),
    entry(null, []),
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(groups.map(({ village, count, units }) => ({ village, count, units })))), [
    { village: 'Capital', count: 2, units: [{ tribe: 3, t: 4, count: 81 }] },
    { village: 'North', count: 1, units: [{ tribe: 3, t: 1, count: 300 }] },
    { village: null, count: 1, units: [] },
  ]);
  assert.equal(groups[0].entries.length, 2, 'lists stay with their village');
});

test('farm list page records the sending village of each slot', async () => {
  const body = `<div class="villageWrapper"><div class="villageHeader">Capital</div>${list(row({ units: [[3, 4, 5]], dist: '19' }).replace('<tr class="slot">', '<tr class="slot"><td><input data-slot-id="11" data-farm-list-id="7"></td>'))}</div>`;
  const h = harness(body);
  h.feature.init();
  await wait(10);
  assert.equal(h.local['travianQoL.farmSlots']['ts1.x1.europe.travian.com|11'].village, 'Capital');
  h.feature.destroy();
});
