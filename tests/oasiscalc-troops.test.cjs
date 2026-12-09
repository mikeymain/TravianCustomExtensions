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

test('Hero Best score ranks every target up to the band maximum by score', () => {
  const run = setup();
  const ordered = run(`[1, 3, 4, 5].map(level => [
      { hp: '2', rawScore: 50 }, { hp: '25', rawScore: 40 }, { hp: '15', rawScore: 45 },
      { hp: '6', rawScore: 5 }, { hp: '40', rawScore: 99 },
    ]
    .sort((a, b) => compareHeroScore(a, b, getRiskThresholds(level).hpBand))
    .map(target => Number(target.hp)))`);
  assert.deepEqual(JSON.parse(JSON.stringify(ordered)), [
    [2, 6, 40, 15, 25],
    [2, 15, 6, 40, 25],
    [2, 15, 25, 6, 40],
    [40, 2, 15, 25, 6],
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

const STEPPE = '{ id: "u64", name: "Steppe", cav: true, atk: 120, spd: 16, cost: [290, 370, 190, 45] }';
const MERC = '{ id: "u61", name: "Mercenary", atk: 35, spd: 6, cost: [130, 80, 40, 40] }';
const asHuns = run => run(`document.body.innerHTML = '<script>var d = {"village": {"tribeId": 7}};</scr' + 'ipt>'; _ownTribeId = null;`);

test('Huns get +3 speed for a mounted hero with an all-cavalry army', () => {
  const run = setup();
  asHuns(run);
  const hero = '{ speed: 14, mounted: true }';
  assert.equal(run(`teamMarchHours([{ unit: ${STEPPE}, count: 1 }], ${hero}, 17, 0)`), 1);
  assert.equal(run(`teamMarchHours([{ unit: ${MERC}, count: 1 }], ${hero}, 6, 0)`), 1);
  assert.equal(run(`teamMarchHours([{ unit: ${STEPPE}, count: 1 }], { speed: 14, mounted: false }, 14, 0)`), 1);
  assert.equal(run(`teamMarchHours([], ${hero}, 14, 0)`), 1);
});

test('non-Huns get no mounted army speed bonus', () => {
  const run = setup();
  assert.equal(run(`teamMarchHours([{ unit: ${TT}, count: 1 }], { speed: 14, mounted: true }, 14, 0)`), 1);
});

test('the hero escort adds its attack and slows the march to its speed', () => {
  const run = setup();
  const oasis = '{ x: 14, y: 0, animals: [{ id: 31, count: 10 }] }';
  const s = (escort) => `{ cx: 0, cy: 0, heroOff: 500, dmgRed: 0, speed: 20, tsLvl: 0, riskLevel: 3, escort: ${escort} }`;
  const alone = run(`calculateMetrics(${oasis}, ${s('[]')})`);
  const escorted = run(`calculateMetrics(${oasis}, ${s(`[{ unit: ${TT}, count: 1, smithyLvl: 0 }]`)})`);
  assert.ok(Number(escorted.hp) < Number(alone.hp));
  const slow = run(`calculateMetrics(${oasis}, ${s(`[{ unit: ${MERC}, count: 1, smithyLvl: 0 }]`)})`);
  assert.ok(JSON.stringify(slow) !== JSON.stringify(escorted));
});

test('hero estimate fights the animals that spawn before it arrives', () => {
  const run = setup();
  const s = '{ cx: 0, cy: 0, heroOff: 400, dmgRed: 0, speed: 7, tsLvl: 0, riskLevel: 3 }';
  const fresh = run(`calculateMetrics({ x: 14, y: 0, animals: [{ id: 31, count: 10 }] }, ${s})`);
  assert.equal(fresh.spawnReserve, 24);
  const now = run(`calculateMetrics({ x: 1, y: 0, animals: [{ id: 31, count: 10 }] }, ${s})`);
  assert.ok(Number(fresh.hp) > Number(now.hp));
  assert.ok(fresh.res <= now.res);
});

test('hero results give the current and worst-case values when animals spawn', () => {
  const run = setup();
  const s = '{ cx: 0, cy: 0, heroOff: 400, dmgRed: 0, speed: 7, tsLvl: 0, riskLevel: 3 }';
  const m = run(`calculateMetrics({ x: 14, y: 0, animals: [{ id: 31, count: 10 }] }, ${s})`);
  assert.ok(m.now.res >= m.res && m.now.xp >= m.xp);
  assert.ok(Number(m.now.hp) < Number(m.hp));
  assert.equal(run('rangeText(5, 5)'), '5');
  assert.equal(run('rangeText(9, 4)'), '4–9');
  const still = run(`calculateMetrics({ x: 0, y: 0, animals: [{ id: 31, count: 10 }] }, ${s})`);
  assert.equal(still.now.hp, still.hp);
});
