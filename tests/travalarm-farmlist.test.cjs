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
