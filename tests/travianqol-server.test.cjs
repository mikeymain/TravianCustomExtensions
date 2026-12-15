const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'TravianQoL', 'options', 'server.js'), 'utf8');
const KEY = 'travianQoL.optionsServer';

function load(tabs, store = {}) {
  const listeners = [];
  const window = {};
  const chrome = {
    tabs: { query: async () => tabs },
    storage: {
      local: {
        get: async (keys) => (keys == null
          ? { ...store }
          : Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, store[k]]))),
        set: (o) => Object.assign(store, o),
        remove: (k) => delete store[k],
      },
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  };
  vm.runInNewContext(SRC, { window, chrome, URL });
  return { Server: window.TravianQoLServer, store, listeners };
}

test('only game-world hosts count as servers', () => {
  const { Server } = load([]);
  for (const host of ['ts1.x1.europe.travian.com', 'ts20.x2.international.travian.com', 'rof.x3.arabics.travian.com', 'ts5.travian.de']) {
    assert.ok(Server.isGameHost(host), host);
  }
  for (const host of ['lobby.legends.travian.com', 'www.travian.com', 'support.travian.com', 'example.com', '', null]) {
    assert.ok(!Server.isGameHost(host), String(host));
  }
});

test('the active Travian tab sets the server and saves it', async () => {
  const { Server, store } = load([
    { url: 'https://lobby.legends.travian.com/', active: true },
    { url: 'https://ts2.x1.europe.travian.com/dorf1.php', active: false },
  ], { [KEY]: 'ts9.x1.europe.travian.com' });
  await Server.ready;
  assert.equal(Server.get(), 'ts2.x1.europe.travian.com');
  assert.equal(Server.detected(), 'ts2.x1.europe.travian.com');
  assert.equal(store[KEY], 'ts2.x1.europe.travian.com');
});

test('without a Travian tab the saved server is reused, and changes reach every listener', async () => {
  const { Server, store, listeners } = load([], { [KEY]: 'ts9.x1.europe.travian.com' });
  await Server.ready;
  assert.equal(Server.get(), 'ts9.x1.europe.travian.com');
  assert.equal(Server.pick(['ts1.x1.europe.travian.com']), 'ts1.x1.europe.travian.com', 'pick falls back without changing the choice');
  assert.equal(Server.get(), 'ts9.x1.europe.travian.com');
  const seen = [];
  Server.onChange((host) => seen.push(host));
  Server.set('ts1.x1.europe.travian.com');
  Server.set('lobby.legends.travian.com');
  assert.equal(store[KEY], 'ts1.x1.europe.travian.com');
  listeners[0]({ [KEY]: { newValue: 'ts3.x1.europe.travian.com' } }, 'local');
  assert.deepEqual(seen, ['ts1.x1.europe.travian.com', 'ts3.x1.europe.travian.com']);
});

const HIDDEN = 'travianQoL.hiddenServers';
const A = 'ts1.x1.europe.travian.com';
const B = 'ts8.x1.europe.travian.com';

test('a removed server leaves every list and clears the choice', async () => {
  const { Server, store } = load([], { [KEY]: B });
  await Server.ready;
  const seen = [];
  Server.onChange((host) => seen.push(host));
  Server.remove(B);
  assert.deepEqual(Server.visible([A, B]), [A]);
  assert.deepEqual([...store[HIDDEN]], [B]);
  assert.equal(Server.get(), null);
  assert.ok(!(KEY in store));
  assert.deepEqual(seen, [null]);
  Server.remove('lobby.legends.travian.com');
  assert.deepEqual([...store[HIDDEN]], [B]);
});

test('removed servers stay hidden on reload and are not reused as the saved choice', async () => {
  const { Server } = load([], { [KEY]: B, [HIDDEN]: [B] });
  await Server.ready;
  assert.equal(Server.get(), null);
  assert.deepEqual(Server.visible([A, B]), [A]);
});

test('an open Travian tab on a removed server brings it back', async () => {
  const { Server, store } = load([{ url: `https://${B}/dorf1.php`, active: true }], { [HIDDEN]: [B] });
  await Server.ready;
  assert.equal(Server.get(), B);
  assert.deepEqual(Server.visible([A, B]), [A, B]);
  assert.deepEqual([...store[HIDDEN]], []);
});

test('servers removed in another settings window reach every listener', async () => {
  const { Server, listeners } = load([], { [KEY]: B });
  await Server.ready;
  const seen = [];
  Server.onChange((host) => seen.push(host));
  listeners[0]({ [HIDDEN]: { newValue: [B] } }, 'local');
  assert.equal(Server.get(), null);
  assert.deepEqual(Server.visible([A, B]), [A]);
  assert.deepEqual(seen, [null]);
});

test('every tab gets one server list built from all stored QoL data', async () => {
  const C = 'ts30.x3.asia.travian.com';
  const D = 'ts12.x1.international.travian.com';
  const { Server, listeners } = load([], {
    [`travianQoL.buildFields.${A}`]: {},
    [`tlw_tribe_${B}`]: 'Gauls',
    'tlw_tribe_global': 'Teutons',
    'travianQoL.farmTargets': { [`${C}|123`]: {} },
    'travianQoL.oasisKills': { 'lobby.legends.travian.com|1': {} },
  });
  await Server.ready;
  assert.deepEqual([...Server.list()], [A, C, B].sort());
  const seen = [];
  Server.onChange(() => seen.push([...Server.list()]));
  listeners[0]({ 'travianQoL.oasisKills': { newValue: { [`${D}|9`]: {} } } }, 'local');
  assert.deepEqual(seen, [[A, B, C, D].sort()]);
  Server.remove(C);
  assert.deepEqual([...Server.list()], [A, B, D].sort());
});
