const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { worker, root } = require('./helpers/travalarm-worker.cjs');

function page(html = '', files = ['state.js', 'fetchers.js']) {
  const dom = new JSDOM(html, { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
  const w = dom.window, messages = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  w.chrome = {
    runtime: { sendMessage: async m => { messages.push(m); } },
    storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } },
  };
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), dom.getInternalVMContext());
  w.eval('withVillageLock = async fn => fn(); isPlayerActive = () => true;');
  return { w, messages, close: () => w.close() };
}

test('resource-village attack check keeps running after an early exit', async () => {
  const p = page();
  try {
    await p.w.checkResourceVillageAttacks();
    assert.equal(p.w.eval('fetchState.attackCheck.isFetching'), false);
  } finally { p.close(); }
});

test('a fetch cooldown survives a page reload and can be reset', () => {
  const p = page();
  try {
    assert.equal(p.w.eval('canFetch("hero", 60000)'), true);
    // A reload starts with fresh in-memory state; the stored cooldown must hold.
    p.w.eval('fetchState.hero.isFetching = false; fetchState.hero.lastTime = 0;');
    assert.equal(p.w.eval('canFetch("hero", 60000)'), false);
    p.w.eval('fetchState.hero.isFetching = false; resetFetchCooldown("hero");');
    assert.equal(p.w.eval('canFetch("hero", 60000)'), true);
  } finally { p.close(); }
});

test('a warehouse error page cannot clear storage alarms', async () => {
  const p = page();
  try {
    p.w.fetch = async () => ({ ok: false, status: 503, text: async () => '<table id="warehouse"><tbody></tbody></table>' });
    await p.w.fetchWarehouseData();
    assert.ok(!p.messages.some(m => /^CLEAR_STALE/.test(m.type)));
    assert.equal(p.w.eval('fetchState.warehouse.isFetching'), false);
  } finally { p.close(); }
});

test('a building timer without a value is skipped and keeps its alarm', () => {
  const p = page(
    '<ul class="buildingList"><li>Granary Level 5<span class="timer"></span></li>' +
    '<li>Barracks Level 3<span class="timer" value="600"></span></li></ul>',
    ['state.js', 'helpers.js', 'scanners.js'],
  );
  try {
    const result = p.w.scanBuildings('Home');
    assert.deepEqual([...result.newBuildings.map(b => b.delay)], [601700]);
    assert.equal(result.matchedIds, null);
  } finally { p.close(); }
});

test('a master builder row waiting for resources sets no building alarm', () => {
  const p = page(
    '<div class="buildingList"><h5>Master builder:</h5><ul>' +
    '<li><div class="name active">Cropland <span class="lvl">Level 4</span></div>' +
    '<div class="buildStart">Start of construction in <span class="timer" value="3521">0:58:41</span>.</div></li>' +
    '<li><div class="name inactive">Woodcutter <span class="lvl">Level 4</span></div></li>' +
    '</ul></div>',
    ['state.js', 'helpers.js', 'scanners.js'],
  );
  try {
    assert.equal(p.w.scanBuildings('Home').newBuildings.length, 0);
  } finally { p.close(); }
});

test('a same-named build matches the alarm with the closest finish time', () => {
  const p = page(
    '<ul class="buildingList"><li>Cranny Level 1<span class="timer" value="15"></span></li></ul>',
    ['state.js', 'helpers.js', 'scanners.js'],
  );
  try {
    const tag = p.w.eval('serverTag');
    // The first cranny is about to finish; the second finishes ~15 s later.
    p.w.eval(`currentAlarms = [
      { id: 'first', name: 'Cranny lvl 1 (Home) ${tag}', scheduledTime: Date.now() + 2000 },
      { id: 'second', name: 'Cranny lvl 1 (Home) ${tag} #2', scheduledTime: Date.now() + 17000 },
    ]`);
    const result = p.w.scanBuildings('Home');
    assert.deepEqual([...result.matchedIds], ['second']);
    assert.equal(result.newBuildings.length, 0);
  } finally { p.close(); }
});

test('alarm names render page text literally in the widget card', () => {
  const p = page('', ['state.js', 'icons.js', 'helpers.js', 'ui.js']);
  try {
    const html = p.w.getNameOnlyDisplay('⚠️ Attack Imminent: <img src=x onerror=alert(1)>', false);
    const el = p.w.document.createElement('div');
    el.innerHTML = html;
    assert.equal(el.querySelector('img'), null);
    assert.match(el.textContent, /<img src=x onerror=alert\(1\)>/);
  } finally { p.close(); }
});

test('a malformed stored alarm does not stop the rest from loading', async () => {
  const w = await worker({ _w4a: [null, 7, { noName: true }, { id: 'ok', name: '⭐ Tea ts1', scheduledTime: Date.parse('2026-09-26T13:00:00Z') }] });
  const loaded = vm.runInContext('[_stateLoaded, alarms.map(a => a.id)]', w.context);
  assert.equal(loaded[0], true);
  assert.deepEqual([...loaded[1]], ['ok']);
});
