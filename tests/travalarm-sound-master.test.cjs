const test = require('node:test');
const assert = require('node:assert/strict');
const { worker } = require('./helpers/travalarm-worker.cjs');

const lastSync = w => w.messages.filter(m => m.type === 'SYNC_SOUND').at(-1);

test('the all-sounds switch mutes and restores sound without changing categories', async () => {
  const due = Date.parse('2026-09-26T11:59:00Z');
  const w = await worker({ _w4a: [{ id: 'b', name: 'Granary lvl 5 (Home) [s1]', scheduledTime: due }] });
  assert.equal(lastSync(w)?.normal, true);

  await w.send({ type: 'SET_SOUND_ENABLED', enabled: false });
  assert.equal(lastSync(w).normal, false);
  assert.equal(w.data._w4snd_on, false);
  assert.notEqual(w.data._w4sc_snd.building, false);

  await w.send({ type: 'SET_SOUND_ENABLED', enabled: true });
  assert.equal(lastSync(w).normal, true);
});

test('a stored all-sounds mute survives a worker restart', async () => {
  const due = Date.parse('2026-09-26T11:59:00Z');
  const w = await worker({ _w4snd_on: false, _w4a: [{ id: 'b', name: 'Granary lvl 5 (Home) [s1]', scheduledTime: due }] });
  assert.equal(lastSync(w)?.normal, false);
});
