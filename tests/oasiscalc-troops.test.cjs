const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function setup() {
  const { document } = parseHTML('<html><body></body></html>');
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout: () => 0, clearTimeout: () => {}, console,
  });
  for (const file of ['constants.js', 'utils.js', 'analyzer.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return code => vm.runInContext(code, context);
}

const TT = '{ id: "u24", name: "TT", cav: true, atk: 100, spd: 19, cost: [350, 450, 230, 60] }';
const HD = '{ id: "u26", name: "Haeduan", cav: true, atk: 140, spd: 13, cost: [500, 620, 675, 170] }';

test('Hero risk changes the score without changing estimated HP loss', () => {
  const run = setup();
  const [safe, balanced, reckless] = run(`[1, 3, 5].map(riskLevel => calculateMetrics(
    { x: 2, y: 0, animals: [{ id: 31, count: 10 }] },
    { cx: 0, cy: 0, heroOff: 740, dmgRed: 0, speed: 14, tsLvl: 0, riskLevel }))`);
  assert.ok(safe.rawScore < balanced.rawScore && balanced.rawScore < reckless.rawScore);
  assert.equal(safe.hp, reckless.hp);
});

test('Hero Best score puts the selected HP-loss band first', () => {
  const run = setup();
  const ordered = run(`[1, 2, 3, 4, 5].map(level => [2, 7, 9, 12, 17, 19, 20, 30, 31]
    .map(hp => ({ hp, rawScore: 100 - hp }))
    .sort((a, b) => compareHeroScore(a, b, getRiskThresholds(level).hpBand))
    .map(target => target.hp))`);
  assert.deepEqual(JSON.parse(JSON.stringify(ordered)), [
    [2, 7, 9, 12, 17, 19, 20, 30, 31],
    [7, 9, 12, 2, 17, 19, 20, 30, 31],
    [12, 17, 2, 7, 9, 19, 20, 30, 31],
    [20, 30, 2, 7, 9, 12, 17, 19, 31],
    [30, 31, 2, 7, 9, 12, 17, 19, 20],
  ]);
});

test('smithy level 20 attack matches the game formula', () => {
  const run = setup();
  assert.equal(run(`Math.round(troopAttack(${TT}, 20) * 10) / 10`), 127.8);
  assert.equal(run(`Math.round(troopAttack(${HD}, 20) * 10) / 10`), 180.2);
});

test('a lone TT beats 3 rats without loss but leaves one rat', () => {
  const run = setup();
  const r = run(`raidOutcome([{ id: 31, count: 3 }], [{ unit: ${TT}, count: 1, smithyLvl: 0 }], null)`);
  assert.equal(r.won, true);
  assert.equal(r.remaining, 1);
  assert.deepEqual([...r.losses], [0]);
});

test('1 TT + 1 Haeduan clear a bear at smithy 0 without loss', () => {
  const run = setup();
  const r = run(`raidOutcome([{ id: 37, count: 1 }],
    [{ unit: ${TT}, count: 1, smithyLvl: 0 }, { unit: ${HD}, count: 1, smithyLvl: 0 }], null)`);
  assert.equal(r.remaining, 0);
  assert.deepEqual([...r.losses], [0, 0]);
});

test('a small clear prefers the first loss-free count', () => {
  const run = setup();
  // 2 TT (200 vs 70) leave one rat; 3 TT clear all three.
  assert.equal(run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 31, count: 3 }] }, ${TT}, 0, 0, 0, 0, null, 5).count`), 3);
});

test('loss tolerance never changes the forecast and higher tolerance can send fewer troops', () => {
  const run = setup();
  const results = run(`[1, 2, 3, 4, 5].map(r => calculateOptimalTroopCount(
    { x: 1, y: 0, animals: [{ id: 40, count: 10 }] }, { ...${TT}, cost: [1, 1, 1, 1] }, 0, 0, 0, 0, null, r))`);
  assert.ok(results.every(result => result.reserve === results[0].reserve));
  assert.ok(results[0].count > results[4].count);
  assert.ok(results[0].lossRate >= 0.02 && results[0].lossRate <= 0.025);
  assert.ok(results[4].lossRate <= results[4].lossCap && results[4].lossCap >= 0.07);
});

test('the forecast respects species timers, one active species, and attack type', () => {
  const run = setup();
  const result = run(`arrivalAnimals({ animals: [{ id: 32, count: 2 }, { id: 35, count: 2 }] }, 13, 1)`);
  assert.deepEqual(JSON.parse(JSON.stringify(result.animals)), [{ id: 32, count: 5 }, { id: 35, count: 2 }]);
  assert.equal(result.reserve, 3);
  assert.equal(run(`arrivalAnimals({ animals: [{ id: 34, count: 1 }] }, 17, 1).reserve`), 3);
  assert.equal(run(`arrivalAnimals({ animals: [{ id: 40, count: 1 }] }, 17, 1).reserve`), 2);
});

test('the loss-free search stops at 50 and the next integer loss threshold is used', () => {
  const run = setup();
  const result = run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 40, count: 1 }] },
    ${TT}, 0, 0, 0, 0, null, 1)`);
  assert.ok(result.count < 150);
  assert.equal(result.lostCount, 1);
});

test('the hero HP cap raises the troop count instead of dropping the target', () => {
  const run = setup();
  const hero = '{ off: 500, dmgRed: 0, speed: 19, mounted: true }';
  const unit = `{ ...${TT}, cost: [1, 1, 1, 1] }`;
  const oasis = '{ x: 3, y: 0, animals: [{ id: 40, count: 2 }] }';
  const free = run(`calculateOptimalTroopCount(${oasis}, ${unit}, 0, 0, 0, 0, ${hero}, 5).count`);
  const capped = run(`calculateOptimalTroopCount(${oasis}, ${unit}, 0, 0, 0, 0, ${hero}, 5, 2)`);
  assert.ok(capped.count > free, `${capped.count} > ${free}`);
  const r = run(`calculateTroopMetrics(${oasis}, [{ unit: ${unit}, count: ${capped.count}, smithyLvl: 0 }], 0, 0, 0, ${hero})`);
  assert.ok(r.heroHpLoss <= 2);
});

test('team scale reports how many copies of 1 TT + 1 Haeduan clear an oasis', () => {
  const run = setup();
  const team = `[{ unit: ${TT}, count: 1, smithyLvl: 0 }, { unit: ${HD}, count: 1, smithyLvl: 0 }]`;
  assert.equal(run(`minimumScale({ x: 0, y: 0, animals: [{ id: 37, count: 1 }] }, ${team}, null, getRiskThresholds(5), 0, 0).scale`), 1);
  assert.ok(run(`minimumScale({ x: 2, y: 0, animals: [{ id: 40, count: 3 }] }, ${team}, null, getRiskThresholds(5), 2, 0).scale`) > 1);
});

test('empty oases and units without attack return no count', () => {
  const run = setup();
  assert.equal(run(`calculateOptimalTroopCount({ x: 1, y: 1, animals: [] }, ${TT}, 0, 0, 0, 0, null, 5).count`), null);
  assert.equal(run(`calculateOptimalTroopCount({ x: 1, y: 1, animals: [{ id: 31, count: 1 }] },
    { id: "u23", name: "Scout", cav: true, atk: 0, spd: 17, cost: [1, 1, 1, 1] }, 0, 0, 0, 0, null, 3).count`), null);
});

test('profit search respects the troop budget and never recommends a non-clearing budget', () => {
  const run = setup();
  const oasis = '{ x: 0, y: 0, animals: [{ id: 31, count: 3 }] }';
  const count = (cap) => run(`calculateOptimalTroopCount(${oasis}, ${TT}, 0, 0, 0, 0, null, 5, null, ${cap}).count`);
  assert.equal(count(2), null);
  assert.equal(count(10), 3);
});

test('profit search improves on the minimum clear without crediting unobserved spawn rewards', () => {
  const run = setup();
  const oasis = '{ x: 4, y: 0, animals: [{ id: 40, count: 3 }, { id: 39, count: 4 }] }';
  const best = run(`calculateOptimalTroopCount(${oasis}, ${TT}, 0, 0, 0, 0, null, 5)`);
  const min = run(`minimumScale(${oasis}, [{ unit: ${TT}, count: 1, smithyLvl: 0 }], null, getRiskThresholds(5), 4, 0).scale`);
  const metrics = (count) => run(`calculateTroopMetrics(${oasis}, [{ unit: ${TT}, count: ${count}, smithyLvl: 0 }], 0, 0, 0, null)`);
  assert.ok(best.count > min);
  assert.equal(metrics(best.count).oasisRes, 3 * 800 + 4 * 480);
  assert.equal(metrics(best.count).troopLossCount, best.lostCount);
  assert.ok(metrics(best.count).netRes / best.count > metrics(min).netRes / min);
});

test('one-way travel, tournament square, and scan age change the defence forecast', () => {
  const run = setup();
  const plans = run(`(() => {
    const o = { x: 30, y: 0, animals: [{ id: 31, count: 3 }] };
    const team = [{ unit: ${TT}, count: 100, smithyLvl: 0 }];
    return [calculateTroopMetrics(o, team, 0, 0, 0, null),
      calculateTroopMetrics(o, team, 0, 0, 20, null),
      calculateTroopMetrics({ ...o, scannedAt: Date.now() - 600000 }, team, 0, 0, 0, null)];
  })()`);
  assert.ok(plans[0].defense > plans[1].defense);
  assert.equal(plans[2].forecast.reserve, plans[0].forecast.reserve + 2);
});
