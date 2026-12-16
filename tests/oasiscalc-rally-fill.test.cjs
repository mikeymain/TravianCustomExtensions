const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const src = fs.readFileSync(path.join(__dirname, '../extensions/OasisCalc/rally-fill.js'), 'utf8');

const KEY = '_tpts6x_123';
const PAGE = '<html><body><form>' +
  [1, 2, 4, 11].map((t) => `<input name="troop[t${t}]" value="">`).join('') +
  '<input name="troop[t5]" value="" disabled></form></body></html>';

async function runFill(store, search = '?gid=16&tt=2&eventType=4&targetMapId=123', page = PAGE) {
  const { document, window } = parseHTML(page);
  const removed = [];
  const polls = [];
  const chrome = { storage: { local: {
    get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in store).map((k) => [k, store[k]])),
    remove: async (keys) => { for (const k of [].concat(keys)) { removed.push(k); delete store[k]; } },
  } } };
  const context = vm.createContext({ document, chrome, URLSearchParams, setTimeout: () => 0, clearTimeout: () => {}, setInterval: (fn) => polls.push(fn), clearInterval: () => {},
    Event: window.Event, MutationObserver: window.MutationObserver,
    location: { search, hostname: 'ts6.x1.europe.travian.com' } });
  vm.runInContext(src, context);
  await new Promise((r) => setImmediate(r));
  const val = (t) => document.querySelector(`input[name="troop[t${t}]"]`).value;
  const poll = () => polls.forEach((fn) => fn());
  return { val, removed, document, poll };
}

test('fills the unit amounts and the hero from the stored payload, then removes it', async () => {
  const { val, removed } = await runFill({ [KEY]: { troops: { 4: '12', 1: 1 }, hero: true, ts: Date.now() } });
  assert.equal(val(4), '12');
  assert.equal(val(1), '1');
  assert.equal(val(11), '1');
  assert.equal(val(2), '');
  assert.ok(removed.includes(KEY));
});

test('skips disabled fields, stale payloads and other targets', async () => {
  assert.equal((await runFill({ [KEY]: { troops: { 5: 3 }, ts: Date.now() } })).val(5), '');
  assert.equal((await runFill({ [KEY]: { troops: { 4: 3 }, ts: Date.now() - 11 * 60000 } })).val(4), '');
  assert.equal((await runFill({ [KEY]: { troops: { 4: 3 }, ts: Date.now() } }, '?gid=16&tt=2&targetMapId=999')).val(4), '');
});

test('hero Send with "add 1 unit" fills the escort unit and the hero', async () => {
  const { document } = parseHTML('<html><body><script>var d = {"village": {"tribeId": 7}};</script>' +
    '<input type="checkbox" id="_vpescort-enabled" checked><select id="_vpescort-unit"><option value="default" selected>x</option></select></body></html>');
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php', origin: 'https://ts6.x1.europe.travian.com' };
  document.getElementById('_vpescort-enabled').checked = true; // linkedom has no checked property
  const store = {};
  const chrome = { storage: { local: { set: async (o) => Object.assign(store, o), get: async () => ({}) } } };
  const ctx = vm.createContext({ document, DOMParser: require('linkedom').DOMParser, location, window: { location }, URL,
    chrome, setTimeout: () => 0, clearTimeout: () => {}, console });
  const root = path.join(__dirname, '../extensions/OasisCalc');
  for (const f of ['constants.js', 'utils.js', 'analyzer.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
  vm.runInContext(`stashRallyPayload('/build.php?gid=16&tt=2&eventType=4&targetMapId=123',
    { hero: true, troops: getEscortTroops(), ts: Date.now() })`, ctx);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(Object.keys(store).sort(), [KEY, '_tpts6x_last']);
  const { val } = await runFill(store);
  assert.equal(val(4), '1');
  assert.equal(val(11), '1');
});

test('fills after the redirect to /building drops the target from the URL', async () => {
  const last = '_tpts6x_last';
  const { val } = await runFill({ [last]: { troops: { 4: 7 }, hero: true, targetMapId: '123', ts: Date.now() } }, '?id=16&gid=16');
  assert.equal(val(4), '7');
  assert.equal(val(11), '1');
});

test('a latest Send for another target does not fill this one', async () => {
  const last = '_tpts6x_last';
  const { val } = await runFill({ [last]: { troops: { 4: 7 }, targetMapId: '555', ts: Date.now() } });
  assert.equal(val(4), '');
});

test('fills the hero when its field renders after the unit fields', async () => {
  const page = '<html><body><form><input name="troop[t4]" value=""></form></body></html>';
  const { val, document } = await runFill({ [KEY]: { troops: { 4: 2 }, hero: true, ts: Date.now() } }, undefined, page);
  assert.equal(val(4), '2');
  const hero = document.createElement('input');
  hero.setAttribute('name', 'troop[t11]');
  document.querySelector('form').appendChild(hero);
  await new Promise((r) => setImmediate(r));
  assert.equal(val(11), '1');
});

test('sets the hero again when the page clears it after the fill', async () => {
  const { val, document, poll } = await runFill({ [KEY]: { troops: { 4: 3 }, hero: true, ts: Date.now() } });
  assert.equal(val(11), '1');
  document.querySelector('input[name="troop[t11]"]').value = '';
  document.querySelector('input[name="troop[t4]"]').value = '';
  poll();
  assert.equal(val(11), '1');
  assert.equal(val(4), '3');
});
