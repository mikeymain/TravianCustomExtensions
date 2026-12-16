const test = require('node:test');
const assert = require('node:assert/strict');
const { worker } = require('./helpers/travalarm-worker.cjs');

const name = '30m | Home [s1]';
const interval = 30 * 60_000;
const preset = (w, customType, delay) => w.send({
  type: 'REFRESH_ALARMS',
  buildings: [{ name, customType, delay, recurring: delay }],
});
const ringing = w => w.messages.filter(m => m.type === 'SYNC_SOUND').at(-1)?.normal;

test('same-named Daily and Farm List presets keep their own timers and sound settings', async () => {
  for (const order of [['daily', 'farmlist'], ['farmlist', 'daily']]) {
    const w = await worker({ _w4sc_snd: { daily: false } });
    for (const type of order) await preset(w, type, interval);
    assert.deepEqual(w.data._w4a.map(a => a.customType), order);
    await w.tick(interval);
    assert.equal(ringing(w), true);
  }
});

test('a Farm List card reset uses the latest preset interval after a worker restart', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const { id } = w.data._w4a[0];
  const newInterval = 10 * 60_000;
  await preset(w, 'farmlist', newInterval);
  const restored = await worker(w.data, { now: w.now() });
  await restored.tick(newInterval);
  assert.equal(ringing(restored), true);

  // An already-rendered card can still send the old interval.
  await restored.send({ type: 'EDIT_ALARM', id, newDelay: interval });
  assert.equal(ringing(restored), false);
  assert.equal(restored.data._w4a[0].scheduledTime, restored.now() + newInterval);
  assert.equal(restored.data._w4a[0].notified, false);
  await restored.tick(newInterval);
  assert.equal(ringing(restored), true);
});

test('repeating the same Farm List preset preserves the deadline before and after expiry', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const deadline = w.data._w4a[0].scheduledTime;
  await w.tick(interval - 1000);
  await preset(w, 'farmlist', interval);
  assert.equal(w.data._w4a[0].scheduledTime, deadline);
  await w.tick(1000);
  await preset(w, 'farmlist', interval);
  assert.equal(ringing(w), true);
  assert.equal(w.data._w4a[0].scheduledTime, deadline);
});

test('a stale Farm List card cannot restart a newer countdown', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const { id, scheduledTime } = w.data._w4a[0];
  const reset = { type: 'EDIT_ALARM', id, newDelay: interval, expectedScheduledTime: scheduledTime };
  await w.tick(interval);
  await w.send(reset);
  const nextDeadline = w.data._w4a[0].scheduledTime;
  await w.tick(2000);
  await w.send(reset);
  assert.equal(w.data._w4a[0].scheduledTime, nextDeadline);
});

test('a Farm List reminder uses its own sound setting even with a storage emoji in the name', async () => {
  const w = await worker({ _w4sc_snd: { storage: false } });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [
    { name: '📦 | Home [s1]', customType: 'farmlist', delay: interval, recurring: interval },
  ] });
  await w.tick(interval);
  assert.equal(ringing(w), true);
});

test('a worker waking after the Farm List deadline rings immediately and keeps the deadline', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const deadline = w.data._w4a[0].scheduledTime;
  const restored = await worker(w.data, { now: deadline + 9000 });
  assert.equal(ringing(restored), true);
  assert.equal(restored.data._w4a[0].scheduledTime, deadline);
});

test('each Farm List restart is recorded in a short local log', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const { id, scheduledTime } = w.data._w4a[0];
  await w.tick(interval);
  await w.send({ type: 'EDIT_ALARM', id, newDelay: interval, expectedScheduledTime: scheduledTime });
  assert.deepEqual(w.data._w4flog, [{
    at: w.now(), via: 'EDIT_ALARM', from: scheduledTime, to: w.now() + interval, url: '',
  }]);
  for (let i = 0; i < 12; i++) {
    const current = w.data._w4a[0].scheduledTime;
    await w.tick(1000);
    await w.send({ type: 'EDIT_ALARM', id, newDelay: interval, expectedScheduledTime: current });
  }
  assert.equal(w.data._w4flog.length, 10);
});

test('a farm list Start in Travian QoL restarts only Farm List cards with the same period', async () => {
  const w = await worker();
  const tenMin = 10 * 60_000;
  await w.send({ type: 'REFRESH_ALARMS', buildings: [
    { name: '10m | Home [s1]', customType: 'farmlist', delay: tenMin, recurring: tenMin },
    { name: 'check | Home [s1]', customType: 'farmlist', delay: 3 * 3600_000, recurring: 3 * 3600_000 },
  ] });
  await w.tick(4 * 60_000);
  const at = w.now();
  const checkBefore = w.data._w4a.find(a => a.name.startsWith('check')).scheduledTime;
  const reply = await w.sendExternal({ type: 'FARM_LISTS_STARTED', intervals: [tenMin], at });
  assert.equal(reply.ok, true);
  assert.equal(w.data._w4a.find(a => a.name.startsWith('10m')).scheduledTime, at + tenMin);
  assert.equal(w.data._w4a.find(a => a.name.startsWith('check')).scheduledTime, checkBefore);
});

test('a stale or malformed farm list Start message changes nothing', async () => {
  const w = await worker();
  await preset(w, 'farmlist', interval);
  const before = w.data._w4a[0].scheduledTime;
  await w.tick(5 * 60_000);
  await w.sendExternal({ type: 'FARM_LISTS_STARTED', intervals: [interval], at: w.now() - 5 * 60_000 });
  await w.sendExternal({ type: 'FARM_LISTS_STARTED', intervals: ['x'], at: w.now() });
  await w.sendExternal({ type: 'EDIT_ALARM', id: w.data._w4a[0].id, newDelay: 1000 });
  assert.equal(w.data._w4a[0].scheduledTime, before);
});
