const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const file = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'build-order', 'guide-4p.js');
function load() {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  return ctx.TravianQoLGuide4P;
}
const fields = (gid, levels) => levels.map((level, i) => ({ slot: gid * 10 + i, gid, level }));
const step = (G, label) => G.STEPS.find((s) => s.label === label);

test('step ids are unique and sequential', () => {
  const G = load();
  assert.deepEqual(G.STEPS.map((s) => s.id), G.STEPS.map((_, i) => i + 1));
});

test('field counts are cumulative: 1x to 4 does not tick on one level-2 field', () => {
  const G = load();
  assert.equal(G.isDone(step(G, 'Cropland 1x to 2'), fields(4, [2, 0, 0]), {}), true);
  assert.equal(G.isDone(step(G, 'Cropland 1x to 4'), fields(4, [4, 0, 0]), {}), true);
  assert.equal(G.isDone(step(G, 'Cropland 2nd to 4'), fields(4, [4, 0, 0]), {}), false);
  assert.equal(G.isDone(step(G, 'Cropland 2nd to 4'), fields(4, [4, 4, 0]), {}), true);
});

test('"All ... to N" needs every field of that type', () => {
  const G = load();
  const s = step(G, 'All Woodcutters to 2');
  assert.equal(G.isDone(s, fields(1, [2, 2, 1, 2]), {}), false);
  assert.equal(G.isDone(s, fields(1, [2, 2, 2, 2]), {}), true);
  assert.equal(G.isDone(s, [], {}), false);
});

test('even growth needs one field of each type', () => {
  const G = load();
  const s = step(G, 'Even growth: 1 of each to 2');
  const some = [...fields(1, [2]), ...fields(2, [2]), ...fields(3, [2])];
  assert.equal(G.isDone(s, some, {}), false);
  assert.equal(G.isDone(s, [...some, ...fields(4, [3])], {}), true);
});

test('multi-cranny steps raise every cranny one breakpoint at a time', () => {
  const G = load();
  const to3 = { k: 'b', g: 23, n: 7, to: 3 };
  const to7 = { k: 'b', g: 23, n: 7, to: 7 };
  assert.equal(G.tierLevel(to3, [10, 1, 1]), 1, 'build all seven to 1 first');
  assert.equal(G.tierLevel(to3, [10, 1, 1, 1, 1, 1, 2]), 3);
  assert.equal(G.tierLevel(to7, [10, 3, 3, 3, 3, 3, 3]), 6);
  assert.equal(G.tierLevel(to7, [10, 6, 6, 6, 6, 6, 6]), 7);
  assert.equal(G.tierLevel({ k: 'b', g: 23, n: 1, to: 6 }, [3]), 6, 'single cranny steps unchanged');
  const pick = G.pickBuilding({ ...to7, to: G.tierLevel(to7, [10, 6, 4, 3, 3, 3, 3]) }, [
    { gid: 23, slot: 20, level: 10 }, { gid: 23, slot: 21, level: 6 }, { gid: 23, slot: 22, level: 4 }, { gid: 23, slot: 23, level: 3 }]);
  assert.equal(pick.slot, 22, 'closest cranny below the breakpoint');
});

test('multi-slot crannies are counted per slot', () => {
  const G = load();
  const s = step(G, '7 Crannies to 3');
  assert.equal(G.isDone(s, [], { 23: [10, 3, 3, 3, 3, 3, 2] }), false);
  assert.equal(G.isDone(s, [], { 23: [10, 3, 3, 3, 3, 3, 3] }), true);
});

test('any tribe wall counts and missing slots are not done', () => {
  const G = load();
  const s = step(G, 'Wall 3');
  assert.equal(G.isDone(s, [], { 33: [3] }), true);
  assert.equal(G.isDone(s, [], { 31: [2] }), false);
  assert.equal(G.isDone(s, [], {}), false);
});

test('manual steps return null', () => {
  const G = load();
  assert.equal(G.isDone(step(G, 'Party 1'), [], {}), null);
});

test('net cost subtracts the task reward', () => {
  const G = load();
  const s = step(G, 'Embassy 1');
  assert.equal(G.netCost(s), -660);
  assert.equal(G.costPerCp(s), -132);
  assert.equal(G.costPerCp(step(G, 'Party 2')), null);
});

test('options tab: guide ticks detected steps, marks the next one, saves manual ticks', async () => {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const key = 'travianQoL.buildFields.ts1.x1.europe.travian.com';
  const f = (gid, level, slot) => ({ slot, gid, level });
  const fieldsList = [f(1, 2, 1), f(2, 2, 2), f(3, 2, 3), f(4, 2, 4)];
  const saved = {};
  const store = { [key]: { 1: { name: 'Home', population: 100, cpPerDay: 50, fields: fieldsList, slots: { 15: [1], 16: [1] }, updatedAt: Date.now() } } };
  const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = { tabs: { query: async () => [] }, storage: { local: { get: async () => store, set: (o, cb) => { Object.assign(saved, o); cb && cb(); } }, onChanged: { addListener() {} } } };
  const ctx = dom.getInternalVMContext();
  for (const file of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
  await new Promise((r) => setTimeout(r, 50));
  const rows = [...w.document.querySelectorAll('.bo__guide tbody tr')];
  const byLabel = (text) => rows.find((r) => r.textContent.includes(text));
  assert.equal(byLabel('All resource fields to 4').querySelector('.bo__guide-hint')?.textContent, 'Reach in 12–16h');
  assert.equal(byLabel('Party 1').querySelector('.bo__guide-hint')?.textContent, 'Start by 48h');
  assert.equal(byLabel('Population 100').querySelector('input').checked, true);
  assert.equal(byLabel('Population 150').querySelector('input').checked, false);
  assert.equal(byLabel('Culture points 50/day').querySelector('input').checked, true);
  assert.equal(byLabel('Culture points 100/day').querySelector('input').checked, false);
  assert.ok(byLabel('Main Building 1').classList.contains('is-done'));
  assert.ok(byLabel('Even growth: 1 of each to 2').classList.contains('is-done'));
  assert.ok(!byLabel('Clay Pit 1x to 4').classList.contains('is-done'));
  const next = w.document.querySelector('.bo__guide tr.is-next');
  assert.match(next.textContent, /Hero adventure/);
  next.querySelector('.bo__guide-name').click();
  assert.deepEqual([...Object.values(saved)[0][1]], [1]);
  assert.match(w.document.querySelector('.bo__guide tr.is-next').textContent, /Activate \+25% production/);
  w.document.querySelector('.bo__guide button').click();
  const nextBox = w.document.querySelector('.bo__guide tr.is-next input');
  nextBox.focus();
  nextBox.click();
  assert.equal(w.document.activeElement, w.document.querySelector('.bo__guide tr.is-next input'));
  w.close();
});

test('options tab: Start here ticks every unfinished earlier step by hand', async () => {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const key = 'travianQoL.buildFields.ts1.x1.europe.travian.com';
  const f = (gid, level, slot) => ({ slot, gid, level });
  const saved = {};
  const store = { [key]: { 1: { name: 'Home', fields: [f(1, 2, 1), f(2, 1, 2), f(3, 1, 3), f(4, 2, 4)], slots: { 15: [1], 16: [1] }, updatedAt: Date.now() } } };
  const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = { tabs: { query: async () => [] }, storage: { local: { get: async () => store, set: (o, cb) => { Object.assign(saved, o); cb && cb(); } }, onChanged: { addListener() {} } } };
  for (const file of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), dom.getInternalVMContext());
  }
  await wait(50);
  const row = (text) => [...w.document.querySelectorAll('.bo__guide tbody tr')].find((r) => r.textContent.includes(text));
  assert.equal(row('Hero adventure').querySelector('.bo__guide-start'), null);
  row('Clay Pit 1x to 2').querySelector('.bo__guide-start').click();
  assert.deepEqual([...Object.values(saved)[0][1]], [1, 6]);
  assert.match(w.document.querySelector('.bo__guide tr.is-next').textContent, /Clay Pit 1x to 2/);
  assert.equal(row('Clay Pit 1x to 2').querySelector('input').checked, false);
  w.close();
});

test('options tab: Hide done and Show done survive reopening the guide', async () => {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const store = {
    [FIELD_KEY]: { 77: { name: 'Home', fields: READY_FIELDS, slots: READY_SLOTS, layout: {
      19: { gid: 11, level: 1 }, 20: { gid: 0, level: 0 },
    } } },
  };
  async function openGuide() {
    const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
    const w = dom.window;
    w.chrome = { tabs: { query: async () => [] }, storage: {
      local: { get: async () => ({ ...store }), set: (items, done) => { Object.assign(store, items); done?.(); } },
      onChanged: { addListener() {} },
    } };
    for (const file of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) {
      vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), dom.getInternalVMContext());
    }
    await wait(0);
    return w;
  }
  const toggle = (w) => w.document.querySelector('.bo__guide button');
  let w = await openGuide();
  assert.equal(toggle(w).textContent, 'Hide done');
  toggle(w).click();
  w.close();

  w = await openGuide();
  assert.equal(toggle(w).textContent, 'Show done');
  assert.equal(w.document.querySelectorAll('.bo__guide tr.is-done').length, 0);
  toggle(w).click();
  w.close();

  w = await openGuide();
  assert.equal(toggle(w).textContent, 'Hide done');
  assert.ok(w.document.querySelector('.bo__guide tr.is-done'));
  const useLayout = [...w.document.querySelectorAll('.bo__guide button')].find((button) => button.textContent === 'Use this village layout');
  useLayout.click();
  assert.equal(useLayout.textContent, 'Layout saved');
  assert.equal(JSON.stringify(store['travianQoL.buildGuideLayout']), '{"19":11}');
  w.close();
});

// --- in-game glow driven by the guide ----------------------------------------

const HOST = 'ts1.x1.europe.travian.com';
const FIELD_KEY = `travianQoL.buildFields.${HOST}`;
const GUIDE_KEY = `travianQoL.buildGuide.${HOST}`;

test('options tab: removing a village clears its snapshot and keeps its saved guide progress', async () => {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const otherHost = 'ts2.x1.europe.travian.com';
  const village = { name: 'Home', fields: [{ slot: 1, gid: 1, level: 2 }] };
  const store = {
    [FIELD_KEY]: { 1: { ...village, updatedAt: 3 }, 2: { ...village, name: 'Second', updatedAt: 2, count: 2 } },
    [`travianQoL.buildFields.${otherHost}`]: { 1: { ...village, updatedAt: 1 } },
    [GUIDE_KEY]: { 1: [1] },
  };
  let storageChanged;
  const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = {
    tabs: { query: async () => [] },
    storage: {
      local: {
        get: async () => store,
        set: (items, cb) => { Object.assign(store, items); cb?.(); },
      },
      onChanged: { addListener: (fn) => { storageChanged = fn; } },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const file of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
  await wait(50);
  const selector = w.document.querySelector('#bo-village');
  assert.equal(selector.value, `${HOST}|1`);
  w.document.querySelector('#bo-manage summary').click();
  assert.equal(w.document.querySelector('#bo-manage').open, true);
  w.document.querySelector(`[data-remove-village="${HOST}|1"]`).click();
  await wait(50);
  assert.deepEqual(Object.keys(store[FIELD_KEY]), ['2']);
  assert.ok(store[`travianQoL.buildFields.${otherHost}`][1]);
  assert.equal(selector.value, `${HOST}|2`);
  assert.equal(w.document.querySelector('.bo__guide').open, false);
  storageChanged({ [FIELD_KEY]: {} }, 'local');
  await wait(50);
  assert.equal(selector.options.length, 1, 'only the chosen server is listed');
  assert.deepEqual([...w.document.querySelector('#bo-server').options].map((o) => o.value), [HOST, otherHost].sort());
  store[FIELD_KEY][1] = { ...village, updatedAt: 4 };
  storageChanged({ [FIELD_KEY]: {} }, 'local');
  await wait(50);
  assert.equal(selector.options.length, 2);
  selector.value = `${HOST}|1`;
  selector.dispatchEvent(new w.Event('change'));
  assert.equal(selector.value, `${HOST}|1`);
  assert.match(w.document.querySelector('.bo__guide .is-done').textContent, /Hero adventure/);
  w.close();
});

function gameTab(page, bodyHtml, stored, villages = 1, sidebar = 'class="villageList"') {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const list = Array.from({ length: villages }, (_, i) => `<div class="listEntry${i === 0 ? ' active' : ''}" data-did="${77 + i}"><span class="name">V${i}</span></div>`).join('');
  const dom = new JSDOM(`<html><head></head><body><div ${sidebar}>${list}</div>${bodyHtml}</body></html>`, { url: `https://${HOST}/${page}`, runScripts: 'outside-only' });
  const w = dom.window;
  const local = { ...stored };
  w.chrome = { storage: {
    local: {
      get: (k, cb) => cb(Object.fromEntries([].concat(k).filter((x) => x in local).map((x) => [x, local[x]]))),
      set: (o) => Object.assign(local, o),
    },
    onChanged: { addListener() {}, removeListener() {} },
  } };
  const ctx = dom.getInternalVMContext();
  for (const f of ['lib/registry.js', 'features/build-order/core.js', 'features/build-order/guide-4p.js', 'features/build-order/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  return { w, doc: w.document, local, feature: w.TravianQoL.features.find((x) => x.id === 'build-order') };
}

const resFields = (levels) => levels.map(([gid, level], i) => ({ slot: i + 1, gid, level }));
const dorf1Html = (fields) => `<div id="resourceFieldContainer">${fields.map((f) => `<a class="resourceField gid${f.gid} buildingSlot${f.slot} level${f.level}" href="/s"><div class="labelLayer">${f.level}</div></a>`).join('')}</div>`;
// Everything before "Main Building 3" is done.
const READY_SLOTS = { 10: [1], 11: [1], 15: [1], 16: [1] };
const READY_FIELDS = resFields([[1, 2], [2, 2], [3, 2], [4, 2]]);

test('single woodcutter stays marked while its upgrade from level 2 to 3 is queued', async () => {
  const fields = resFields([[1, 2], [1, 2], [2, 2], [3, 2], [4, 2]]);
  const prior = load().STEPS.filter(s => s.id < step(load(), 'Woodcutter 1x to 4').id).map(s => s.id);
  const h = gameTab('resources', dorf1Html(fields), { [FIELD_KEY]: { 77: { slots: READY_SLOTS } }, [GUIDE_KEY]: { 77: prior } });
  h.feature.init();
  await wait(30);
  const first = h.doc.querySelector('.buildingSlot1');
  assert.equal(first.dataset.tqolBo, '1');
  first.classList.add('underConstruction');
  await wait(220);
  assert.equal(first.dataset.tqolBo, '1');
  first.className = 'resourceField gid1 buildingSlot1 level3';
  await wait(220);
  assert.equal(first.dataset.tqolBo, '1');
  h.feature.destroy();
  h.w.close();
});

test('village snapshot checks population and CP/day against the active village thresholds', async () => {
  const h = gameTab('resources', '<div id="sidebarAfterContent">Population: 100</div>' + dorf1Html(READY_FIELDS), {});
  h.w.fetch = async () => ({ ok: true, text: async () => '<table id="culture_points"><tr><td class="vil"><a href="?newdid=88">Other</a></td><td class="cps">800</td></tr><tr><td class="vil"><a href="?newdid=77">Home</a></td><td class="cps">50</td></tr></table>' });
  h.feature.init();
  await wait(30);
  const village = h.local[FIELD_KEY][77];
  const guide = load();
  for (const [label, expected] of [['Population 100', true], ['Population 150', false], ['Culture points 50/day', true], ['Culture points 100/day', false]]) {
    assert.equal(guide.isDone(step(guide, label), [], {}, village), expected, label);
  }
  h.feature.destroy();
  h.w.close();
});

test('guide mode, resources view: the field the guide wants glows, not the best payback', async () => {
  const fields = resFields([[1, 1], [1, 1], [2, 2], [3, 2], [4, 2]]);
  const h = gameTab('dorf1.php', dorf1Html(fields), { [FIELD_KEY]: { 77: { name: 'V0', fields, slots: READY_SLOTS } } });
  h.feature.init();
  await wait(30);
  const marked = [...h.doc.querySelectorAll('a.resourceField[data-tqol-bo]')];
  assert.equal(marked.length, 1);
  assert.ok(marked[0].classList.contains('buildingSlot1'), 'woodcutter 1x to 2 comes first');
  h.feature.destroy();
  h.w.close();
});

test('guide mode keeps the iron glow while the queue is full', async () => {
  const fields = resFields([[1, 2], [2, 1], [3, 1], [4, 2]]);
  const resources = dorf1Html(fields).replace('buildingSlot2 level1', 'buildingSlot2 level1 underConstruction');
  const queue = '<ul class="buildingList"><li>Clay Pit Level 2 <span class="timer"></span></li></ul>';
  const h = gameTab('dorf1.php', resources + queue, { [FIELD_KEY]: { 77: { name: 'V0', fields, slots: READY_SLOTS } } });
  h.feature.init();
  await wait(30);
  const marked = [...h.doc.querySelectorAll('a.resourceField[data-tqol-bo]')];
  assert.deepEqual(marked.map((field) => field.classList.contains('gid3')), [true]);
  h.feature.destroy();
  h.w.close();
});

test('village-centre glow stays while the queue fills', async () => {
  const html = '<div id="sidebarBoxLinklist"><a href="/linklist">Edit link list</a></div>'
    + '<div id="villageContent"><div class="buildingSlot a26 g15" data-gid="15"><a data-level="2"></a></div>'
    + '<div class="buildingSlot a20 g11" data-gid="11"><a data-level="1"></a></div>'
    + '<div class="buildingSlot a19 g10" data-gid="10"><a data-level="1"></a></div>'
    + '<div class="buildingSlot a39 g16" data-gid="16"><a data-level="1"></a></div></div>'
    + '<ul class="buildingList"><li><span class="timer"></span></li></ul>';
  const h = gameTab('village', html, { [FIELD_KEY]: { 77: { fields: READY_FIELDS } } });
  h.feature.init();
  await wait(30);
  assert.equal(h.doc.querySelector('[data-tqol-bo]')?.dataset.gid, '15');
  const queue = h.doc.querySelector('.buildingList');
  queue.insertAdjacentHTML('beforeend', '<li><span class="timer"></span></li>');
  await wait(220);
  assert.equal(h.doc.querySelector('[data-tqol-bo]')?.dataset.gid, '15');
  h.feature.destroy();
  h.w.close();
});

test('guide mode, resources view: the village glows for a building step', async () => {
  const html = dorf1Html(READY_FIELDS).replace('</a></div>', '</a><a class="village buildingView" href="/village"></a></div>');
  const h = gameTab('dorf1.php', html, { [FIELD_KEY]: { 77: { name: 'V0', fields: READY_FIELDS, slots: READY_SLOTS } } });
  h.feature.init();
  await wait(30);
  assert.ok(h.doc.querySelector('#resourceFieldContainer a.village[data-tqol-bo="1"]'));
  assert.equal(h.doc.querySelectorAll('a.resourceField[data-tqol-bo]').length, 0, 'next step is Main Building 3');
  h.feature.destroy();
  h.w.close();
});

test('resources view glows on the native village-centre SVG path once an iron upgrade finishes', async () => {
  const fields = resFields([[1, 2], [2, 2], [3, 1], [3, 1], [4, 2]]);
  const html = dorf1Html(fields).replaceAll('level1"', 'level1 underConstruction"')
    .replace('</a></div>', '</a><a class="villageCenter" href="/village"></a><svg class="villageCenter"><path d="M0 5L10 0L20 5L10 10Z"></path></svg></div>')
    + '<ul class="buildingList"><li><span class="timer"></span></li><li><span class="timer"></span></li></ul>';
  const h = gameTab('resources', html, { [FIELD_KEY]: { 77: { slots: READY_SLOTS } } }, 1, 'id="sidebarBoxVillagelist"');
  h.feature.init();
  await wait(30);
  const path = h.doc.querySelector('svg.villageCenter path');
  assert.equal(path.getAttribute('data-tqol-bo'), '1');
  assert.equal(h.doc.querySelector('a.villageCenter').hasAttribute('data-tqol-bo'), false);
  assert.equal(h.doc.querySelector('#tqol-bo-village-hint'), null);
  h.feature.destroy();
  assert.equal(path.hasAttribute('data-tqol-bo'), false);
  h.w.close();
});

test('resources view does not mark the village-centre hotspot before any building snapshot exists', async () => {
  const html = dorf1Html(READY_FIELDS).replace('</a></div>', '</a><svg class="villageCenter"><path></path></svg></div>');
  const h = gameTab('dorf1.php', html, {});
  h.feature.init();
  await wait(30);
  assert.equal(h.doc.querySelector('svg.villageCenter path').hasAttribute('data-tqol-bo'), false);
  assert.equal(h.doc.querySelector('#tqol-bo-village-hint'), null);
  h.feature.destroy();
  h.w.close();
});

test('all-fields steps highlight the lowest available level across the requested field types', async () => {
  const fields = resFields([[1, 2], [1, 1], [2, 1], [3, 0], [4, 3]]);
  const resources = dorf1Html(fields).replace('buildingSlot3 level1', 'buildingSlot3 level1 underConstruction');
  const guide = load();
  for (const [label, expectedSlot] of [['All Woodcutters to 3', 2], ['All resource fields to 4', 4]]) {
    const previous = guide.STEPS.filter((step) => step.id < guide.STEPS.find((step) => step.label === label).id);
    const h = gameTab('resources', resources, {
      [FIELD_KEY]: { 77: { fields, slots: READY_SLOTS } },
      [GUIDE_KEY]: { 77: previous.map((step) => step.id) },
    });
    h.feature.init();
    await wait(30);
    assert.ok(h.doc.querySelector(`.buildingSlot${expectedSlot}[data-tqol-bo="1"]`), label);
    h.feature.destroy();
    h.w.close();
  }
});

test('farm unit research highlights the Academy, then training highlights the Stable until checked', async () => {
  const guide = load();
  const research = step(guide, 'Research farm unit');
  const training = step(guide, 'Train 8 farm units');
  const previous = guide.STEPS.filter((s) => s.id < research.id).map((s) => s.id);
  const state = (ticks) => ({ [GUIDE_KEY]: { 77: ticks }, [FIELD_KEY]: { 77: {
    fields: READY_FIELDS, slots: { 20: [3], 22: [5] },
  } } });
  const queue = '<ul class="buildingList"><li><span class="timer"></span></li></ul>';
  const resources = dorf1Html(READY_FIELDS).replace('</a></div>', '</a><a class="villageCenter" href="/village"></a></div>');
  const village = '<div id="villageContent"><div class="buildingSlot a22" data-gid="22"><a data-level="5"></a></div></div>';
  const academy = '<div id="content"><h1 class="titleInHeader">Academy</h1><div id="build" class="gid22"></div></div>';
  for (const [page, html, target] of [
    ['resources', resources + queue, '.villageCenter'],
    ['village', village + queue, '.buildingSlot[data-gid="22"]'],
    ['build.php?id=22', academy + queue, '.titleInHeader'],
  ]) {
    const lateAcademy = page.startsWith('build');
    const h = gameTab(page, lateAcademy ? '<div id="content"></div>' : html, state(previous));
    h.feature.init();
    try {
      await wait(0);
      if (lateAcademy) {
        h.doc.body.insertAdjacentHTML('beforeend', html.replace('id="content"', 'role="dialog"'));
        await wait(0);
        assert.equal(h.doc.querySelector(target).dataset.tqolBo, undefined);
        assert.equal(h.doc.querySelector('#tqol-bo-slot-hint').textContent, 'Starting guide · Research farm unit');
      } else {
        assert.equal(h.doc.querySelector(target).dataset.tqolBo, '1', page);
      }
    } finally {
      h.feature.destroy();
      h.w.close();
    }
  }
  for (const [page, html, target] of [
    ['resources', resources, '.villageCenter'],
    ['village', '<div id="villageContent"><div class="buildingSlot a20" data-gid="20"><a data-level="3"></a></div></div>', '.buildingSlot[data-gid="20"]'],
    ['slot?id=20', '<div id="build" class="gid20"></div>', '#tqol-bo-slot-hint'],
  ]) {
    const h = gameTab(page, page === 'resources' ? html : html + queue, state([...previous, research.id]));
    h.feature.init();
    try {
      await wait(0);
      if (page.startsWith('slot')) assert.match(h.doc.querySelector(target)?.textContent || '', /Train 8 farm units/);
      else assert.equal(h.doc.querySelector(target).dataset.tqolBo, '1', page);
      assert.equal(h.doc.querySelector('.resourceField[data-tqol-bo="1"]'), null);
    } finally {
      h.feature.destroy();
      h.w.close();
    }
  }
  const h = gameTab('resources', resources, state([...previous, research.id, training.id]));
  h.feature.init();
  try {
    await wait(0);
    assert.ok(h.doc.querySelector('.resourceField[data-tqol-bo="1"]'));
    assert.equal(h.doc.querySelector('.villageCenter').dataset.tqolBo, undefined);
  } finally {
    h.feature.destroy();
    h.w.close();
  }
});

test('training cards identify the troop by its icon and put the guide count after the native duration', async () => {
  const guide = load();
  const card = (unit, present) => '<div class="action troop"><div class="innerTroopWrapper"><div class="details">' +
    '<div class="title"><i class="unit u' + unit + '"></i>Unit <span class="furtherInfo">(present ' + present + ')</span></div>' +
    '<div class="inlineIcon"><i class="clock"></i><span>0:33:29</span></div>' +
    '<div class="cta"><label>Amount <input name="t' + (unit % 10 || 10) + '" value="0"></label></div></div></div></div>';
  const queue = (unit, count) => '<table class="under_progress"><tbody><tr>' +
    '<td class="desc"><i class="unit u' + unit + '"></i>' + count + ' units</td></tr></tbody></table>';
  const label = '.tqol-guide-training-count';
  const farmId = step(guide, 'Train 8 farm units').id;
  const firstSettlerId = step(guide, 'Train settler 1').id;
  const lastSettlerId = step(guide, 'Train settlers 2-3').id;
  for (const [gid, html, ticks, villages, expected] of [
    [20, card(24, 2) + card(25, 0) + queue(24, 3) + queue(25, 12), [], 1, ' · 3 left'],
    [20, card(24, 0).replace('name="t4"', ''), [], 1, ' · 8 left'],
    [20, card(24, 10), [], 1, ' · 0 left'],
    [20, card(24, 0), [farmId], 1, null],
    [20, card(24, 0), [], 2, null],
    [25, card(30, 0), [], 1, ' · 1 left'],
    [25, card(30, 1) + queue(30, 1), [firstSettlerId], 1, ' · 1 left'],
    [25, card(30, 1), [firstSettlerId, lastSettlerId], 1, null],
  ]) {
    const h = gameTab('slot?id=28', '<div id="build" class="gid' + gid + '">' + html + '</div>',
      { [GUIDE_KEY]: { 77: ticks } }, villages);
    try {
      h.feature.init();
      await wait(0);
      const labels = h.doc.querySelectorAll(label);
      assert.equal(labels.length, expected === null ? 0 : 1);
      assert.equal(labels[0]?.textContent ?? null, expected);
      if (labels.length) assert.equal(labels[0].parentElement.textContent, '0:33:29' + expected);
      h.feature.destroy();
      assert.equal(h.doc.querySelector(label), null);
    } finally {
      h.w.close();
    }
  }
});

test('native research and completed troop counts advance both farm steps automatically', async () => {
  const guide = load();
  const research = step(guide, 'Research farm unit');
  const training = step(guide, 'Train 8 farm units');
  const state = {
    [FIELD_KEY]: { 77: { fields: READY_FIELDS, slots: { 20: [3], 22: [5] } } },
    [GUIDE_KEY]: { 77: guide.STEPS.filter((s) => s.id < research.id).map((s) => s.id) },
  };
  const icon = (id) => '<img class="unit u' + id + '">';
  const row = (id) => '<div class="research"><div class="title">' + icon(id) + '</div></div>';
  const academy = '<div id="build" class="gid22"><div class="build_details researches">' + row(22) +
    '</div><div id="researchFuture" class="researches">' + row(25) + '</div></div>';
  const queue = (id, count) => '<table class="under_progress"><tr><td class="desc">' + icon(id) + count + '</td></tr></table>';
  const stable = (present) => '<div id="build" class="gid20"><div class="action troop"><div class="title">' +
    icon(24) + '<span class="furtherInfo">(present ' + present + ')</span></div><input name="t4">' +
    '<div class="duration">0:30:00</div></div>' + queue(24, 8) + '</div>';
  for (const [html, expectedResearch, expectedTraining] of [
    [academy.replace(row(25), row(24) + row(25)), null, null],
    [academy.replace('</div></div>', '</div>' + queue(24, 1) + '</div>'), null, null],
    [academy, true, null],
    [stable(7), true, null],
    [stable(8), true, true],
  ]) {
    const h = gameTab('slot?id=20', html, state);
    h.feature.init();
    try {
      await wait(0);
      const snap = state[FIELD_KEY] = h.local[FIELD_KEY];
      const v = snap[77];
      assert.equal(guide.isDone(research, v.fields, v.slots, v), expectedResearch);
      assert.equal(guide.isDone(training, v.fields, v.slots, v), expectedTraining);
    } finally {
      h.feature.destroy();
      h.w.close();
    }
  }
  const v = state[FIELD_KEY][77];
  assert.equal(guide.nextStep(v.fields, v.slots, new Set(state[GUIDE_KEY][77]), v)?.label, 'All resource fields to 4');
});

test('own troops advances farm training only from the active village’s completed count', async () => {
  const overview = '<div id="content"><table id="troops"><thead><tr><th>Village</th>' +
    '<td><img class="unit u24"></td></tr></thead><tbody>' +
    '<tr><td class="villageName"><a href="?newdid=42">Other village</a></td><td>30</td></tr>' +
    '<tr><td class="villageName"><a href="?newdid=77">Active village</a></td><td id="own-count">7</td></tr>' +
    '</tbody></table></div>';
  const h = gameTab('village/statistics/troops/own', overview, {
    [FIELD_KEY]: { 77: { fields: READY_FIELDS, slots: { 20: [3], 22: [5] } } },
  });
  h.feature.init();
  try {
    await wait(0);
    assert.equal(h.local[FIELD_KEY][77].farmTraining, undefined);
    h.doc.querySelector('#own-count').firstChild.data = '8';
    await wait(0);
    assert.equal(h.local[FIELD_KEY][77].farmTraining, true);
    assert.equal(h.local[FIELD_KEY][77].farmResearch, true);
  } finally {
    h.feature.destroy();
    h.w.close();
  }
});

test('guide mode, village centre: the glow ignores a full queue', async () => {
  const slot = (gid, level, pos) => `<div class="buildingSlot a${pos} g${gid}" data-gid="${gid}"><a data-level="${level}" class="level"></a></div>`;
  const mainBuilding = slot(15, 2, 26).replace('class="level"', 'class="level underConstruction"');
  const html = `<div id="villageContent">${slot(10, 1, 20)}${slot(11, 1, 21)}${mainBuilding}${slot(16, 1, 39)}</div>
    <ul class="buildingList"><li>Main Building Level 3 <span class="timer"></span></li></ul>`;
  const h = gameTab('dorf2.php', html, { [FIELD_KEY]: { 77: { name: 'V0', fields: READY_FIELDS } } });
  h.feature.init();
  await wait(30);
  const marked = [...h.doc.querySelectorAll('#villageContent .buildingSlot[data-tqol-bo]')];
  assert.equal(marked.length, 1);
  assert.equal(marked[0].dataset.gid, '11', 'Granary 3 after the queued Main Building 3');
  h.feature.destroy();
  assert.equal(h.doc.querySelectorAll('[data-tqol-bo]').length, 0);
  h.w.close();
});

test('a step ticked by hand is skipped by the glow', async () => {
  const slot = (gid, level, pos) => `<div class="buildingSlot a${pos} g${gid}" data-gid="${gid}"><a data-level="${level}" class="level"></a></div>`;
  const html = `<div id="villageContent">${slot(10, 1, 20)}${slot(11, 1, 21)}${slot(15, 1, 26)}${slot(16, 1, 39)}</div>`;
  const id = load().STEPS.find((x) => x.label === 'Main Building 3').id;
  const h = gameTab('dorf2.php', html, { [FIELD_KEY]: { 77: { name: 'V0', fields: READY_FIELDS } }, [GUIDE_KEY]: { 77: [id] } });
  h.feature.init();
  await wait(30);
  const marked = [...h.doc.querySelectorAll('#villageContent .buildingSlot[data-tqol-bo]')];
  assert.equal(marked.length, 1);
  assert.equal(marked[0].dataset.gid, '11', 'Granary 3 after the ticked Main Building 3');
  h.feature.destroy();
  h.w.close();
});

test('guide glows a building under construction when it needs another level', async () => {
  const html = '<div id="villageContent">' +
    '<div class="buildingSlot a26" data-gid="15"><a data-level="1" class="underConstruction"></a></div>' +
    '<div class="buildingSlot a20" data-gid="0"><a href="/slot?id=20"></a></div>' +
    '<div class="buildingSlot a19" data-gid="11"><a data-level="1"></a></div>' +
    '<div class="buildingSlot a24" data-gid="10"><a data-level="1"></a></div>' +
    '<div class="buildingSlot a39" data-gid="16"><a data-level="1"></a></div></div>';
  const h = gameTab('village', html, { [FIELD_KEY]: { 77: { fields: READY_FIELDS } } });
  h.feature.init();
  await wait(30);
  const marked = [...h.doc.querySelectorAll('[data-tqol-bo]')];
  assert.equal(marked.length, 1);
  assert.equal(marked[0].dataset.gid, '15', 'Main Building 3 while Main Building 2 is queued');
  h.feature.destroy();
  h.w.close();
});

test('guide recommends a free matching slot from the reference layout and highlights its building card', async () => {
  const html = '<div id="villageContent">' +
    '<div class="buildingSlot a19" data-gid="0"><a href="/slot?id=19"></a></div>' +
    '<div class="buildingSlot a20" data-gid="0"><a href="/slot?id=20"></a></div>' +
    '<div class="buildingSlot a26" data-gid="15"><a data-level="1"></a></div>' +
    '<div class="buildingSlot a39" data-gid="16"><a data-level="1"></a></div></div>';
  const h = gameTab('village', html, {
    [FIELD_KEY]: { 77: { fields: READY_FIELDS } },
    'travianQoL.buildGuideLayout': { 19: 10, 20: 11 },
  });
  h.feature.init();
  await wait(30);
  assert.ok(h.doc.querySelector('.a20[data-tqol-bo="1"]'), 'Granary is planned in slot 20');
  assert.equal(h.doc.querySelector('.a19[data-tqol-bo]'), null);

  const menu = '<div id="content"></div><div role="dialog"><div class="buildingWrapper" id="contract_building11"><h2>Granary</h2></div>' +
    '<div class="buildingWrapper" id="contract_building10"><h2>Warehouse</h2></div></div>';
  h.feature.destroy();
  h.w.close();
  for (const [id, expected, queue = ''] of [[19, null], [20, 'contract_building11'], [20, 'contract_building11', '<ul class="buildingList"><li><span class="timer"></span></li></ul>']]) {
    const slot = gameTab(`slot?id=${id}`, menu.replace(/<\/div>$/, `${queue}</div>`), h.local);
    slot.feature.init();
    await wait(30);
    assert.equal(slot.doc.querySelector('.buildingWrapper[data-tqol-bo]')?.id ?? null, expected);
    const shadow = (gid) => slot.w.getComputedStyle(slot.doc.getElementById('contract_building' + gid)).boxShadow;
    if (expected) {
      assert.match(shadow(11), /rgba\(255, 180, 0/);
      // The frame is an overlay so the cost box background cannot cover it.
      assert.match(slot.doc.getElementById('tqol-bo-style').textContent, /\[id\^="contract_building"\]\[data-tqol-bo="1"\]::after \{[^}]*inset 0 0 0 3px/);
    }
    else assert.equal(shadow(11), '');
    assert.equal(shadow(10), '');
    assert.equal(!!slot.doc.querySelector('#tqol-bo-slot-hint'), !!expected);
    slot.feature.destroy();
    slot.w.close();
  }
});

test('a construction dialog mounted outside the page content highlights its card on arrival', async () => {
  const h = gameTab('slot?id=20', '<div id="content"></div>', { [FIELD_KEY]: { 77: {
    fields: READY_FIELDS, slots: { 10: [1], 15: [1], 16: [1] }, layout: { 20: { gid: 0, level: 0 } },
  } } });
  h.feature.init();
  try {
    await wait(0);
    h.doc.body.insertAdjacentHTML('beforeend', '<div role="dialog"><div id="contract_building11"></div></div>');
    await wait(0);
    assert.ok(h.doc.querySelector('#contract_building11[data-tqol-bo="1"]'));
    assert.match(h.doc.querySelector('#tqol-bo-slot-hint').textContent, /Granary 1/);
  } finally {
    h.feature.destroy();
    h.w.close();
  }
});

test('the early loader shows the Academy instruction before the normal feature loader runs', async () => {
  const guide = load();
  const research = step(guide, 'Research farm unit');
  const h = gameTab('slot?id=27', '<div id="build" class="gid22"></div>', {
    [GUIDE_KEY]: { 77: guide.STEPS.filter((s) => s.id < research.id).map((s) => s.id) },
    [FIELD_KEY]: { 77: { fields: READY_FIELDS, slots: { 22: [5] } } },
  });
  h.w.chrome.storage.sync = { get: (_, done) => done({}) };
  // Simulate parsing the sidebar after the storage reads have finished.
  h.doc.querySelector('.villageList').remove();
  try {
    const early = path.join(path.dirname(file), 'early.js');
    h.w.eval(fs.readFileSync(early, 'utf8'));
    h.doc.body.insertAdjacentHTML('beforeend', '<div class="villageList"><div class="listEntry group" data-did="0"></div><div class="listEntry village active" data-did="77"></div></div>');
    await wait(0);
    assert.match(h.doc.querySelector('#tqol-bo-slot-hint')?.textContent || '', /Research farm unit/);
  } finally {
    h.feature.destroy();
    h.w.close();
  }
});

test('guide marks both halves of a wall without storing it twice', async () => {
  const guide = load();
  const wall = step(guide, 'Wall 3');
  const html = '<div id="villageContent">' +
    '<div class="buildingSlot a40 g33 top" data-gid="33"><a data-level="1"></a></div>' +
    '<div class="buildingSlot a40 g33 bottom" data-gid="33"><a data-level="1"></a></div></div>';
  const h = gameTab('village', html, {
    [FIELD_KEY]: { 77: { fields: READY_FIELDS } },
    [GUIDE_KEY]: { 77: guide.STEPS.filter((s) => s.id < wall.id).map((s) => s.id) },
  });
  h.feature.init();
  await wait(30);
  assert.equal(h.doc.querySelectorAll('.a40[data-tqol-bo="1"]').length, 2);
  assert.equal(h.local[FIELD_KEY][77].slots[33].length, 1);
  h.feature.destroy();
  h.w.close();
});

test('a level-zero cranny step marks its preferred empty plot and construction choice', async () => {
  const guide = load();
  const cranny = step(guide, 'Cranny 3');
  const html = '<style>.buildingShape,.buildingShape path { opacity: 0; visibility: hidden; }</style>' +
    '<div id="villageContent">' +
    '<div class="buildingSlot a20 g0" data-aid="20" data-gid="0"><a class="emptyBuildingSlot" href="/slot?id=20"></a>' +
    '<svg class="buildingShape"><path d="M0 0H10V10H0Z"></path></svg></div></div>';
  const h = gameTab('village', html, {
    [FIELD_KEY]: { 77: { fields: READY_FIELDS } },
    [GUIDE_KEY]: { 77: guide.STEPS.filter((s) => s.id < cranny.id).map((s) => s.id) },
    'travianQoL.buildGuideLayout': { 20: 23 },
  });
  h.feature.init();
  await wait(30);
  assert.ok(h.doc.querySelector('.a20[data-tqol-bo="1"]'));
  assert.equal(h.w.getComputedStyle(h.doc.querySelector('.a20 .buildingShape')).visibility, 'visible');
  assert.equal(h.w.getComputedStyle(h.doc.querySelector('.a20 .buildingShape path')).opacity, '1');
  const slot = gameTab('slot?id=20', '<div id="content"><div class="buildingWrapper" id="contract_building23"></div></div>', h.local);
  slot.feature.init();
  await wait(30);
  assert.ok(slot.doc.querySelector('#contract_building23[data-tqol-bo="1"]'));
  slot.feature.destroy();
  slot.w.close();
  h.feature.destroy();
  h.w.close();
});

test('with two villages the guide does not drive the highlight', async () => {
  const fields = resFields([[1, 1], [2, 2], [3, 2], [4, 2]]);
  const h = gameTab('dorf1.php', dorf1Html(fields), { [FIELD_KEY]: { 77: { name: 'V0', fields, slots: READY_SLOTS } } }, 2);
  h.feature.init();
  await wait(30);
  const marked = h.doc.querySelectorAll('a.resourceField[data-tqol-bo]');
  assert.equal(marked.length, 1, 'payback glow as before');
  h.feature.destroy();
  h.w.close();
});

test('nextStep skips building steps while building levels are unknown', () => {
  const G = load();
  const step = G.nextStep(READY_FIELDS, null, new Set());
  assert.ok(step.need.every((n) => n.k === 'f'), step.label);
  const picked = G.pickBuilding({ k: 'b', g: 15, n: 1, to: 3 }, [{ gid: 15, level: 1, el: 'a' }, { gid: 15, level: 2, el: 'b' }]);
  assert.equal(picked.el, 'b', 'closest to the target level');
});

test('options tab: one village leads with the guide, multiple villages get it collapsed at the bottom', async () => {
  const { JSDOM } = require('jsdom');
  const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
  const G = load();
  async function layout(manualIds, secondVillage = false, latestCount) {
    const store = {
      [FIELD_KEY]: { 1: { name: 'Home', fields: [{ slot: 1, gid: 1, level: 2 }], slots: {}, updatedAt: Date.now(), count: latestCount } },
      [GUIDE_KEY]: { 1: manualIds },
    };
    if (secondVillage) {
      store[FIELD_KEY][2] = { ...store[FIELD_KEY][1], name: 'Second', updatedAt: 0, count: latestCount === undefined ? undefined : 2 };
    }
    const dom = new JSDOM(fs.readFileSync(path.join(dir, 'options/options.html'), 'utf8'), { runScripts: 'outside-only' });
    const w = dom.window;
    w.chrome = { tabs: { query: async () => [] }, storage: { local: { get: async () => store, set: (o, cb) => cb && cb() }, onChanged: { addListener() {} } } };
    const ctx = dom.getInternalVMContext();
    for (const file of ['features/build-order/core.js', 'features/build-order/guide-4p.js', 'options/server.js', 'options/build-order.js']) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
    await wait(50);
    const titles = [...w.document.querySelectorAll('#bo-root > .card .lc-card__title')].map((n) => n.textContent);
    const card = w.document.querySelector('.bo__guide');
    const initiallyOpen = card.open;
    card.open = true;
    card.querySelector('button').click();
    assert.equal(w.document.querySelector('.bo__guide').open, true);
    w.close();
    return { titles, initiallyOpen };
  }
  const first = await layout([]);
  assert.match(first.titles[0], /Starting guide/);
  assert.equal(first.initiallyOpen, true);
  const required = G.STEPS.filter((s) => !s.optional).map((s) => s.id);
  assert.match((await layout(required)).titles.at(-1), /Starting guide/);
  const multiple = await layout([], true);
  assert.match(multiple.titles.at(-1), /Starting guide/);
  assert.equal(multiple.initiallyOpen, false);
  const stale = await layout([], true, 1);
  assert.match(stale.titles[0], /Starting guide/);
  assert.equal(stale.initiallyOpen, true);
});

test('map: tiles from the OasisCalc map/position feed are recorded for Nearby', async () => {
  const h = gameTab('karte.php', '', {});
  h.feature.init();
  await wait(20);
  const response = { tiles: [
    { position: { x: 25, y: 56 }, title: '{k.fo}', text: '{a:r1} {a.r1} ‭25%‬<br />{a:r4} {a.r4} 25%<br />{k.animals}' },
    { position: { x: 26, y: 56 }, title: '{k.bt}', text: '{a:r4} {a.r4} 50%<br />{k.spieler} X' },
    { position: { x: 27, y: 56 }, title: '{k.vt} {k.f1}', text: '{a:r1} {a.r1} 4<br />{a:r4} {a.r4} 6' },
    { position: { x: 201, y: 56 }, title: '{k.fo}', text: '{a:r2} {a.r2} 25%' },
  ] };
  h.doc.dispatchEvent(new h.w.CustomEvent('oasiscalc:map-data:v1', { detail: JSON.stringify(response) }));
  await wait(600);
  const tiles = h.local[`travianQoL.mapTiles.${HOST}`];
  assert.deepEqual(JSON.parse(JSON.stringify(tiles)), {
    '25|56': { b: [25, 0, 0, 25], o: false },
    '26|56': { b: [0, 0, 0, 50], o: true },
    '27|56': 0,
    '-200|56': { b: [0, 25, 0, 0], o: false },
  });
  h.feature.destroy();
  h.w.close();
});
