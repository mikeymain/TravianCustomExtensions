const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { worker, root } = require('./helpers/travalarm-worker.cjs');

const DAY = 86400000;

function timers(hostname, cache = {}) {
  const store = { _twWorld: cache };
  const messages = [];
  const ctx = vm.createContext({
    console,
    location: { hostname },
    localStorage: { getItem: () => null, setItem() {} },
    api: {
      storage: { local: { get: async () => structuredClone(store), set: async v => Object.assign(store, v) } },
      runtime: { sendMessage: async m => { messages.push(m); return { world: null }; } },
    },
  });
  const uiHead = fs.readFileSync(path.join(root, 'ui.js'), 'utf8').split('function makeKeyboardButton')[0];
  vm.runInContext(uiHead, ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'world-timers.js'), 'utf8'), ctx);
  return { ctx, messages };
}

test('protection end uses the base days for each world speed', () => {
  const { ctx } = timers('ts1.x1.europe.travian.com');
  const start = 1793804400;
  for (const [speed, days] of [[1, 5], [2, 3], [3, 3], [5, 2], [10, 1]]) {
    assert.equal(ctx.computeProtectionEnd({ start, speed }), start * 1000 + days * DAY);
  }
  assert.equal(ctx.computeProtectionEnd({ start, speed: 7 }), null);
  assert.equal(ctx.computeProtectionEnd(null), null);
});

test('speed falls back to the xN part of the host', () => {
  const { ctx } = timers('ts21.x2.international.travian.com');
  assert.equal(ctx.computeProtectionEnd({ start: 100, speed: null }), 100000 + 3 * DAY);
});

test('countdown shows days once over 24 hours', () => {
  const { ctx } = timers('ts1.x1.europe.travian.com');
  assert.equal(ctx.formatWorldCountdown(3 * 86400 + 3725), '3d 1:02:05');
  assert.equal(ctx.formatWorldCountdown(59), '0:59');
});

test('an expired cached world from an earlier round triggers a calendar lookup', async () => {
  const host = 'ts1.x1.europe.travian.com';
  const { ctx, messages } = timers(host, { [host]: { start: 1000, speed: 1 } });
  await ctx.loadWorldTimers();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'GET_WORLD_START');
});

test('a live cached world skips the calendar lookup', async () => {
  const host = 'ts1.x1.europe.travian.com';
  const start = Math.floor(Date.now() / 1000);
  const { ctx, messages } = timers(host, { [host]: { start, speed: 1 } });
  await ctx.loadWorldTimers();
  assert.equal(messages.length, 0);
  assert.equal(vm.runInContext('worldProtectionEnd', ctx), start * 1000 + 5 * DAY);
});

test('calendar lookup matches the host and ignores worlds that have not started', async () => {
  const w = await worker();
  w.context.URL = URL; // the real service worker has URL; the VM harness does not
  const nowSec = w.now() / 1000;
  const calendar = [
    { start: nowSec + 86400, metadata: { url: 'https://ts1.x1.europe.travian.com/', speed: 1 } },
    { start: nowSec - 3600, metadata: { url: 'https://ts1.x1.europe.travian.com/', speed: 1 } },
    { start: nowSec - 60, metadata: { url: 'https://ts50.x5.international.travian.com/', speed: 5 } },
    { start: 'bad', metadata: { url: 'not a url' } },
  ];
  const fakeFetch = async () => ({ ok: true, json: async () => calendar });
  assert.deepEqual(
    { ...(await w.context.fetchWorldStart('ts1.x1.europe.travian.com', fakeFetch)) },
    { start: nowSec - 3600, speed: 1 },
  );
  assert.equal(await w.context.fetchWorldStart('ts9.x1.asia.travian.com', fakeFetch), null);
  assert.equal(await w.context.fetchWorldStart('evil.example.com', fakeFetch), null);
});
