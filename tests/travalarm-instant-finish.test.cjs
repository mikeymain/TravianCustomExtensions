const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { parseGoldAmount, alarmsFinishedByGold } = require(
  path.join(__dirname, '..', 'extensions', 'travAlarm', 'instant-finish.js'),
);

const NOW = 1_000_000;
const TAG = '[eu1]';
const alarm = (name, inMs, customType) => ({ id: name, name, customType, scheduledTime: NOW + inMs });
const names = (list) => list.map((a) => a.name);

test('parseGoldAmount reads grouped numbers with bidi marks', () => {
  assert.equal(parseGoldAmount('‭1,171‬'), 1171);
  assert.ok(Number.isNaN(parseGoldAmount('')));
});

test('removes listed building alarms of the active village only', () => {
  const alarms = [
    alarm(`Hero's Mansion lvl 7 (v2) ${TAG}`, 3_000_000),
    alarm(`Hero's Mansion lvl 8 (v2) ${TAG}`, 7_000_000),
    alarm(`Hero's Mansion lvl 9 (v2) ${TAG}`, 9_000_000),
    alarm(`Hero's Mansion lvl 7 (v3) ${TAG}`, 3_000_000),
    alarm(`Granary lvl 5 (v2) ${TAG} #2`, 3_000_000),
  ];
  const orders = [
    { name: "Hero's Mansion", level: '7' },
    { name: "Hero's Mansion", level: '8' },
    { name: 'Granary', level: '5' },
  ];
  assert.deepEqual(names(alarmsFinishedByGold(alarms, orders, 'v2', TAG, NOW)), [
    `Hero's Mansion lvl 7 (v2) ${TAG}`,
    `Hero's Mansion lvl 8 (v2) ${TAG}`,
    `Granary lvl 5 (v2) ${TAG} #2`,
  ]);
});

test('removes research alarms naming a listed unit, keeps other custom types', () => {
  const alarms = [
    alarm(`🎓 Academy: Legionnaire (v2) ${TAG}`, 3_000_000, 'research'),
    alarm(`🎓 Academy: Praetorian (v2) ${TAG}`, 3_000_000, 'research'),
    alarm(`🎓 Barracks (v2) ${TAG}`, 3_000_000, 'training'),
  ];
  const orders = [{ name: 'Legionnaire', level: '' }];
  assert.deepEqual(names(alarmsFinishedByGold(alarms, orders, 'v2', TAG, NOW)), [
    `🎓 Academy: Legionnaire (v2) ${TAG}`,
  ]);
});

test('leaves alarms about to fire alone', () => {
  const alarms = [alarm(`Granary lvl 5 (v2) ${TAG}`, 5_000)];
  assert.deepEqual(alarmsFinishedByGold(alarms, [{ name: 'Granary', level: '5' }], 'v2', TAG, NOW), []);
});
