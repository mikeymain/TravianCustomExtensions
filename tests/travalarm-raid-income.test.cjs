const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { worker, root } = require('./helpers/travalarm-worker.cjs');

const ORIGIN = 'https://ts1.x1.example.travian.com';
const income = (extra = {}) => ({ type: 'RAID_INCOME', origin: ORIGIN, perHour: 1200, updatedAt: Date.parse('2026-09-26T11:30:00Z'), ...extra });

async function receive(w, msg) {
  w.context.chrome.runtime.onMessageExternal.emit(msg, { id: 'other' }, () => {});
  await w.flush();
}

test('background stores valid raid income per origin', async () => {
  const w = await worker();
  await receive(w, income());
  assert.deepEqual(w.data._w4raid, { [ORIGIN]: { perHour: 1200, updatedAt: income().updatedAt } });
});

test('background rejects malformed raid income', async () => {
  const w = await worker();
  for (const bad of [
    income({ type: 'OTHER' }),
    income({ origin: 'https://evil.example.com' }),
    income({ origin: 'https://x.travian.com.evil.net' }),
    income({ perHour: -1 }),
    income({ perHour: 2e6 }),
    income({ perHour: '5' }),
    income({ updatedAt: Date.parse('2026-09-27T00:00:00Z') }),
  ]) await receive(w, bad);
  assert.equal(w.data._w4raid, undefined);
});

function content(stored, now = Date.now()) {
  const dom = new JSDOM('<html><body></body></html>', { url: `${ORIGIN}/dorf1.php`, runScripts: 'outside-only' });
  const w = dom.window;
  w.api = { storage: { local: { get: async () => ({ _w4raid: stored }) }, onChanged: { addListener() {} } } };
  w.Date.now = () => now;
  for (const file of ['helpers.js', 'scanners.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), dom.getInternalVMContext());
  return w;
}

test('raidIncomePerHour reads this origin and ignores stale data', async () => {
  const now = Date.now();
  const fresh = content({ [ORIGIN]: { perHour: 900, updatedAt: now - 3600000 }, 'https://other.travian.com': { perHour: 5, updatedAt: now } });
  await new Promise(setImmediate);
  assert.equal(fresh.raidIncomePerHour(), 900);
  const stale = content({ [ORIGIN]: { perHour: 900, updatedAt: now - 25 * 3600000 } });
  await new Promise(setImmediate);
  assert.equal(stale.raidIncomePerHour(), 0);
  const none = content(undefined);
  await new Promise(setImmediate);
  assert.equal(none.raidIncomePerHour(), 0);
});
