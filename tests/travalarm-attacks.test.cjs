const test = require('node:test');
const assert = require('node:assert/strict');
const { worker, observation, attackEvents } = require('./helpers/travalarm-worker.cjs');

test('detection is one shot across ticks and repeated observations', async () => {
  const w = await worker(); const a = observation(w.now());
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  await w.tick(5000);
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  assert.equal(attackEvents(w).length, 1);
  assert.equal(w.data._w4a.length, 1);
});
test('imminent fires once and cards expire at impact, not warning time', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now()), observation(w.now(), 'imminent')] });
  await w.tick(100000);
  assert.equal(attackEvents(w).length, 2);
  assert.equal(w.data._w4a.length, 2);
  await w.tick(20000);
  assert.equal(w.data._w4a.length, 0);
  assert.equal(w.messages.at(-1).activeAttackIds.length, 0);
});
test('dismissal persists through refresh and restart but permits future waves', async () => {
  let w = await worker(); const a = observation(w.now());
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  await w.send({ type: 'DELETE_ALARM', id: w.data._w4a[0].id });
  w = await worker(w.data, { now: w.now() });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  assert.equal(w.data._w4a.length, 0);
  await w.send({ type: 'REFRESH_ALARMS', buildings: [{ ...a, impactAt: a.impactAt + 60000 }] });
  assert.equal(attackEvents(w).length, 1);
});
test('same village name and arrival on different servers remain independent', async () => {
  const w = await worker(); const a = observation(w.now());
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a, { ...a, name: a.name.replace('[s1]', '[s2]'), attackScope: 's2|42|Enemy attacks Home' }] });
  assert.equal(w.data._w4a.length, 2);
  assert.equal(attackEvents(w).length, 2);
});
test('worker restart does not replay a consumed attack', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now())] });
  const next = await worker(w.data, { now: w.now() + 1000 });
  assert.equal(attackEvents(next).length, 0);
  assert.equal(next.messages.filter(m => m.type === 'PLAY_SOUND').length, 0);
});
test('cold-start deletion waits for saved alarms to load', async () => {
  const w = await worker({ _w4a: [{ ...observation(Date.now()), id: 'old', scheduledTime: Date.now() + 100000 }] }, { cold: true });
  await w.send({ type: 'DELETE_ALARM', id: 'old' });
  w.release(); await w.flush();
  assert.equal(w.data._w4a.length, 0);
});
test('silencing immediately removes a sounding attack from audio eligibility', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now())] });
  await w.send({ type: 'SILENCE_ALARM', id: w.data._w4a[0].id });
  assert.deepEqual(w.messages.at(-1).activeAttackIds, []);
});
test('late and stale observations never resurrect landed attacks', async () => {
  const w = await worker(); const a = observation(w.now());
  await w.tick(180000);
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  assert.equal(w.data._w4a.length, 0);
  assert.equal(attackEvents(w).length, 0);
});

test('resetting a ringing daily alarm stops ordinary sound immediately', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [{ name: 'Daily [s1]', customType: 'daily', delay: 0 }] });
  assert.equal(w.messages.at(-1).normal, true);
  await w.send({ type: 'EDIT_ALARM', id: w.data._w4a[0].id, newDelay: 60000 });
  assert.equal(w.messages.at(-1).normal, false);
});
test('clearing the final ordinary alarm updates sound immediately', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [{ name: 'Storage [s1]', customType: 'storage', delay: 0 }] });
  await w.send({ type: 'CLEAR_STALE_STORAGE', activeNames: [], serverTag: '[s1]' });
  assert.equal(w.messages.at(-1).normal, false);
});
test('wave count changes update the card without rearming sound', async () => {
  const w = await worker(); const a = observation(w.now());
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [{ ...a, name: a.name.replace(' @ ', ' (wave ×2) @ '), waveCount: 2 }] });
  assert.ok(w.data._w4a[0].name.includes('(wave ×2)'));
  assert.equal(attackEvents(w).length, 1);
});
test('refresh and dismissal received together retain message ordering', async () => {
  const w = await worker(); const a = observation(w.now());
  await Promise.all([
    w.send({ type: 'REFRESH_ALARMS', buildings: [a] }),
    w.send({ type: 'DELETE_ALARM', name: a.name }),
  ]);
  assert.equal(w.data._w4a.length, 0);
});
test('arrival jitter and remaining members of a landed wave do not replay it', async () => {
  const w = await worker(); const a = observation(w.now(), 'detected', { waveEndAt: w.now() + 124000 });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [a] });
  await w.tick(120000);
  await w.send({ type: 'REFRESH_ALARMS', buildings: [{ ...a, impactAt: a.impactAt + 4000 }] });
  assert.equal(attackEvents(w).length, 1);
  assert.equal(w.data._w4a.length, 0);
});

test('legacy notified cards migrate without replay and keep imminent warning', async () => {
  const now = Date.parse('2026-09-26T23:59:00Z');
  const detected = observation(now), imminent = observation(now, 'imminent');
  const legacy = (a, id, notified) => ({ id, name: a.name, customType: 'attack', scheduledTime: a.dueAt, createdAt: now, notified });
  const w = await worker({ _w4a: [legacy(detected, 'd', true), legacy(imminent, 'i', false)] }, { now });
  assert.equal(attackEvents(w).length, 0);
  await w.send({ type: 'REFRESH_ALARMS', buildings: [detected, imminent] });
  assert.equal(w.data._w4a.length, 2);
  await w.tick(100000);
  assert.equal(attackEvents(w).length, 1);
  assert.equal(attackEvents(w)[0].phase, 'imminent');
});
test('old saved attacks do not roll forward to today on restart', async () => {
  const old = Date.parse('2026-09-24T12:00:00Z');
  const a = observation(old);
  const w = await worker({ _w4a: [{ id: 'old', name: a.name, customType: 'attack', scheduledTime: old, notified: true }] });
  assert.equal(w.data._w4a.length, 0);
  assert.equal(attackEvents(w).length, 0);
});
test('muting attacks does not replay consumed detection when enabled again', async () => {
  const w = await worker();
  await w.send({ type: 'SET_SOUND_CATEGORY', category: 'attack', enabled: false });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now()), observation(w.now(), 'imminent')] });
  await w.send({ type: 'SET_SOUND_CATEGORY', category: 'attack', enabled: true });
  assert.equal(attackEvents(w).length, 0);
  await w.tick(100000);
  assert.equal(attackEvents(w).length, 1);
});
test('a stale tab cannot auto-clear a tracked attack from sidebar absence', async () => {
  const w = await worker();
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now())] });
  await w.send({ type: 'DELETE_ALARM', id: w.data._w4a[0].id, autoClear: true });
  assert.equal(w.data._w4a.length, 1);
});

test('dismissal while audio document opens prevents stale queued playback', async () => {
  let release;
  const audioGate = new Promise(resolve => { release = resolve; });
  const w = await worker({}, { audioGate });
  await w.send({ type: 'REFRESH_ALARMS', buildings: [observation(w.now())] });
  await w.send({ type: 'DELETE_ALARM', id: w.data._w4a[0].id });
  release(); await w.flush();
  assert.equal(attackEvents(w).length, 0);
});
