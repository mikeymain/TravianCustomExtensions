const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

const entry = (did, name, x, y, active) => `<li class="listEntry village${active ? ' active' : ''}">
  <a href="/dorf1.php?newdid=${did}&amp;"><span class="name">${name}</span>
  <span class="coordinatesGrid"><span class="coordinateX">(${x}</span><span class="coordinatesWrapper">|</span><span class="coordinateY">${y})</span></span></a></li>`;
const sidebar = (list) => `<div id="sidebarBoxVillagelist"><ul>${list.join('')}</ul></div>`;

// Panel with Gaul unit inputs (u21..u30), the sidebar village list and a coords field.
function setup({ villages, coords, store = {} }) {
  const inputs = Array.from({ length: 10 }, (_, i) =>
    `<input id="_vptroop-u${21 + i}" value="0"><input id="_vpsmithy-u${21 + i}" value="0">`).join('');
  const { document } = parseHTML(`<html><body>${sidebar(villages)}<input id="_vpcoords" value="${coords}">${inputs}
    <button id="_vpfetch-troops"></button></body></html>`);
  const sets = [];
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL, console,
    chrome: { storage: { local: {
      get: async () => JSON.parse(JSON.stringify(store)),
      set: async (o) => { sets.push(o); Object.assign(store, JSON.parse(JSON.stringify(o))); } } } },
    setTimeout: () => 0, clearTimeout: () => {} });
  for (const file of ['constants.js', 'utils.js', 'storage.js', 'ui.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext('detectTribe = () => 3; renderResults = () => {}; log = () => {};', context);
  const run = (code) => vm.runInContext(code, context);
  return { run, context, document, store, sets, val: (id) => document.getElementById(id).value };
}

const rally = (activeDid, counts) => `<html><body>${sidebar([entry(activeDid, 'x', 0, 0, true)])}
  <div id="build" class="gid16 level10"><table class="troop_details">
    <thead><tr><td class="role"><a href="/profile/1">Me</a></td><td colspan="11">Troops</td></tr></thead>
    <tbody class="units"><tr id="unitRowAtTown"><th class="coords"></th>
      ${[21, 22, 23, 24].map((u) => `<td class="uniticon"><img class="unit u${u}"></td>`).join('')}
      <td class="uniticon"><img class="unit uhero"></td></tr></tbody>
    <tbody class="units last"><tr><th></th>${counts.map((c) => `<td class="unit${c === '0' ? ' none' : ''}">${c}</td>`).join('')}</tr></tbody>
  </table></div></body></html>`;
const respond = (body, url = 'https://ts6.x1.europe.travian.com/building?tt=1&filter=3&id=16') =>
  async () => ({ ok: true, status: 200, url, text: async () => body });
const plain = (o) => JSON.parse(JSON.stringify(o));

test('Fetch Troops rejects a rally point rendered for another village', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true), entry(22, 'B', 30, 40, false)], coords: '30|40' });
  s.context.fetch = respond(rally(11, ['5', '0', '0', '7', '1']));
  await assert.rejects(s.run('fetchVillageTroops("22")'), /another village/);
  s.context.fetch = respond(rally(22, ['5', '0', '0', '7', '1']));
  assert.deepEqual(plain(await s.run('fetchVillageTroops("22")')), { '3-1': 5, '3-4': 7 });
});

test('Fetch Troops reads thousands separators and bidi marks, and skips the hero column', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true)], coords: '10|20' });
  s.context.fetch = respond(rally(11, ['\u202d1.234\u202c', '0', '\u200e2,500', '9', '1']));
  assert.deepEqual(plain(await s.run('fetchVillageTroops("11")')), { '3-1': 1234, '3-3': 2500, '3-4': 9 });
});

test('smithy levels from another village are not returned', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true), entry(22, 'B', 30, 40, false)], coords: '30|40' });
  const page = `<html><body>${sidebar([entry(11, 'A', 10, 20, true)])}<div id="build"><div><img class="unit u21"><span class="level">7</span></div></div></body></html>`;
  s.context.fetch = respond(page);
  assert.equal(await s.run('fetchVillageSmithy("22")'), null);
  assert.deepEqual(plain(await s.run('fetchVillageSmithy("11")')), { u21: 7 });
});

test('villages sharing a name keep separate troop records', async () => {
  const villages = [entry(11, '01', 10, 20, true), entry(22, '01', 30, 40, false)];
  const s = setup({ villages, coords: '30|40' });
  s.context.fetch = async (url) => {
    const did = /newdid=(\d+)/.exec(url)?.[1];
    if (url.startsWith('/village/statistics')) return { ok: false, status: 404, text: async () => '' };
    return respond(url.includes('gid=13') ? '<html><body></body></html>' : rally(did, did === '22' ? ['40', '0', '0', '8', '0'] : ['3', '0', '0', '0', '0']))();
  };
  await s.run('fetchAndStoreTroops()');
  assert.deepEqual(plain(s.store['tp_ts6.x1.europe.travian.com']), { 22: { '3-1': 40, '3-4': 8 } });
  assert.equal(s.val('_vptroop-u21'), '40');
  // The other village has no record of its own and must not read the shared name.
  s.run('document.getElementById("_vpcoords").value = "10|20"');
  await s.run('prefillTroopsFromStorage(getActiveVillage(), { reset: true })');
  assert.equal(s.val('_vptroop-u21'), '0');
});

test('Fetch Troops without a village id stores nothing unless the village is the active one', async () => {
  const noId = (active) => `<li class="listEntry village${active ? ' active' : ''}"><span class="name">B</span>
    <span class="coordinatesGrid"><span class="coordinateX">(30</span><span class="coordinateY">40)</span></span></li>`;
  const s = setup({ villages: [noId(false)], coords: '30|40' });
  let fetched = 0;
  s.context.fetch = async () => { fetched++; return { ok: false, status: 500, text: async () => '' }; };
  await s.run('fetchAndStoreTroops()');
  assert.equal(fetched, 0);
  assert.equal(s.sets.length, 0);
});

test('a village without stored troops clears the previous village counts when selected', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true), entry(22, 'B', 30, 40, false)], coords: '10|20',
    store: { 'tp_ts6.x1.europe.travian.com': { 11: { '3-1': 50 } } } });
  await s.run('prefillTroopsFromStorage(getActiveVillage())');
  assert.equal(s.val('_vptroop-u21'), '50');
  s.run('document.getElementById("_vpcoords").value = "30|40"');
  await s.run('prefillTroopsFromStorage(getActiveVillage(), { reset: true })');
  assert.equal(s.val('_vptroop-u21'), '0');
});

test('a prefill that resolves after another village was selected changes nothing', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true), entry(22, 'B', 30, 40, false)], coords: '10|20',
    store: { 'tp_ts6.x1.europe.travian.com': { 11: { '3-1': 50 } } } });
  const pending = s.run('prefillTroopsFromStorage(getActiveVillage())');
  s.run('document.getElementById("_vpcoords").value = "30|40"');
  await pending;
  assert.equal(s.val('_vptroop-u21'), '0');
});

test('smithy levels are saved only for the village whose levels the inputs show', async () => {
  const s = setup({ villages: [entry(11, 'A', 10, 20, true), entry(22, 'B', 30, 40, false)], coords: '10|20',
    store: { 'cf_ts6.x1.europe.travian.com': {}, 'sm_ts6.x1.europe.travian.com': { 11: { u21: '9' } } } });
  s.run('getDensity = () => "normal"; applySettings = () => {}');
  await s.run('loadSettings()');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.val('_vpsmithy-u21'), '9');
  // Select B: A's levels are still in the inputs until B's prefill lands.
  s.run('document.getElementById("_vpcoords").value = "30|40"; saveSettings()');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.store['sm_ts6.x1.europe.travian.com']['22'], undefined);
  assert.equal(s.store['sm_ts6.x1.europe.travian.com']['11'].u21, '9');
});
