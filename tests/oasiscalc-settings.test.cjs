const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../extensions/OasisCalc');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const ids = (src, name) => {
  const m = src.match(new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  assert.ok(m, `${name} not found`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};

test('every panel input that saves settings on edit is also restored on load', () => {
  const saved = new Set(ids(read('storage.js'), 'const SETTING_FIELDS'));
  const edited = ids(read('ui.js'), 'const settingIds');
  assert.deepEqual(edited.filter((id) => !saved.has(id)), []);
});

const vm = require('node:vm');
const { parseHTML } = require('linkedom');

// storage.js with a fake storage. applySettings and saveSettings's helpers are
// stubbed so only the radius and mode inputs are read and written.
function setupStorage(stored, { failGet = false } = {}) {
  const { document } = parseHTML('<html><body><input id="_vpradius" value="10"><input id="_vpmode" value="GRID"></body></html>');
  const sets = [];
  const listeners = [];
  const location = { hostname: 'ts8.x1.europe.travian.com', pathname: '/map' };
  const context = vm.createContext({ document, location, window: { location }, URL, console,
    chrome: { storage: {
      local: { get: async () => { if (failGet) throw new Error('read failed'); return stored; }, set: async (o) => { sets.push(o); } },
      onChanged: { addListener: (fn) => listeners.push(fn) },
    } },
    setTimeout: () => 0, clearTimeout: () => {} });
  for (const file of ['constants.js', 'utils.js', 'storage.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext(`renderResults = () => {}; saveSmithyForCurrentVillage = () => {}; detectTribe = () => null;
    getDensity = () => "normal"; getActiveVillage = () => null; log = () => {};
    applySettings = (s) => { for (const id of ["_vpradius", "_vpmode"]) if (s[id] !== undefined) document.getElementById(id).value = s[id]; };`, context);
  const run = (code) => vm.runInContext(code, context);
  const key = run('SETTINGS_KEY');
  return { run, sets, key, document, fire: (changes) => listeners.forEach((fn) => fn(changes, 'local')) };
}

test('a save before the stored settings load writes nothing', async () => {
  const s = setupStorage({});
  s.run('saveSettings()');
  assert.equal(s.sets.length, 0);
});

test('stored settings are restored, and later edits save', async () => {
  const s = setupStorage({ ['cf_ts8.x1.europe.travian.com']: { _vpradius: '25', _vpmode: 'DB' } });
  await s.run('loadSettings()');
  assert.equal(s.document.getElementById('_vpradius').value, '25');
  s.document.getElementById('_vpradius').value = '30';
  s.run('saveSettings()');
  assert.equal(s.sets.at(-1)[s.key]._vpradius, '30');
  assert.equal(s.sets.at(-1)[s.key]._vpmode, 'DB');
});

test('a failed read keeps saves off so defaults never replace stored settings', async () => {
  const s = setupStorage({}, { failGet: true });
  await s.run('loadSettings()').catch(() => {});
  s.run('saveSettings()');
  assert.equal(s.sets.length, 0);
});

test('a save from another tab updates this tab, so its next save keeps those values', async () => {
  const s = setupStorage({ ['cf_ts8.x1.europe.travian.com']: { _vpradius: '25', _vpmode: 'GRID' } });
  await s.run('loadSettings()');
  s.fire({ [s.key]: { newValue: { _vpradius: '40', _vpmode: 'DB' } } });
  assert.equal(s.document.getElementById('_vpradius').value, '40');
  s.run('saveSettings()');
  const last = s.sets.at(-1)?.[s.key];
  assert.ok(!last || (last._vpradius === '40' && last._vpmode === 'DB'));
});
