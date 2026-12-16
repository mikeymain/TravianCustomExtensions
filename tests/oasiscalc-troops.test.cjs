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
  const [safe, balanced, reckless] = run(`[1, 2, 4].map(riskLevel => calculateMetrics(
    { x: 2, y: 0, animals: [{ id: 31, count: 10 }] },
    { cx: 0, cy: 0, heroOff: 740, dmgRed: 0, speed: 14, tsLvl: 0, riskLevel }))`);
  assert.ok(safe.rawScore < balanced.rawScore && balanced.rawScore < reckless.rawScore);
  assert.equal(safe.hp, reckless.hp);
});

test('Hero Best score ranks every target up to the band maximum by score', () => {
  const run = setup();
  const ordered = run(`[1, 2, 3, 4].map(level => [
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

test('a lone TT beats 3 rats, leaves one rat, and a fractional loss costs the TT', () => {
  const run = setup();
  const r = run(`raidOutcome([{ id: 31, count: 3 }], [{ unit: ${TT}, count: 1, smithyLvl: 0 }], null)`);
  assert.equal(r.won, true);
  assert.equal(r.remaining, 1);
  assert.deepEqual([...r.losses], [1]);
});

test('1 TT + 1 Haeduan clear a bear; any fractional loss costs one of each', () => {
  const run = setup();
  const r = run(`raidOutcome([{ id: 37, count: 1 }],
    [{ unit: ${TT}, count: 1, smithyLvl: 0 }, { unit: ${HD}, count: 1, smithyLvl: 0 }], null)`);
  assert.equal(r.remaining, 0);
  assert.deepEqual([...r.losses], [1, 1]);
});

test('the forecast respects species timers, one active species, and attack type', () => {
  const run = setup();
  const result = run(`arrivalAnimals({ animals: [{ id: 32, count: 2 }, { id: 35, count: 2 }] }, 13, 1)`);
  assert.deepEqual(JSON.parse(JSON.stringify(result.animals)), [{ id: 32, count: 5 }, { id: 35, count: 2 }]);
  assert.equal(result.reserve, 3);
  assert.equal(run(`arrivalAnimals({ animals: [{ id: 34, count: 1 }] }, 17, 1).reserve`), 3);
  assert.equal(run(`arrivalAnimals({ animals: [{ id: 40, count: 1 }] }, 17, 1).reserve`), 2);
});

test('a target worth less than one lost unit gets no plan', () => {
  const run = setup();
  assert.equal(run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 40, count: 1 }] }, ${TT}, 0, 0, 0, 0, null, 1).count`), null);
  assert.equal(run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 31, count: 3 }] }, ${TT}, 0, 0, 0, 0, null, 4).count`), null);
});
test('team scale reports the fewest copies of 1 TT + 1 Haeduan that win with a survivor', () => {
  const run = setup();
  const team = `[{ unit: ${TT}, count: 1, smithyLvl: 0 }, { unit: ${HD}, count: 1, smithyLvl: 0 }]`;
  const small = run(`minimumScale({ x: 0, y: 0, animals: [{ id: 37, count: 1 }] }, ${team}, null, getRiskThresholds(4), 0, 0)`);
  // Sized by loss percentage alone: one unit's worth of the team stays alive.
  assert.ok(small.scale >= 1 && small.lossRate <= 1 - 1 / (small.scale * 2));
  assert.ok(run(`minimumScale({ x: 2, y: 0, animals: [{ id: 40, count: 3 }] }, ${team}, null, getRiskThresholds(4), 2, 0).scale`) > 1);
});

test('empty oases and units without attack return no count', () => {
  const run = setup();
  assert.equal(run(`calculateOptimalTroopCount({ x: 1, y: 1, animals: [] }, ${TT}, 0, 0, 0, 0, null, 5).count`), null);
  assert.equal(run(`calculateOptimalTroopCount({ x: 1, y: 1, animals: [{ id: 31, count: 1 }] },
    { id: "u23", name: "Scout", cav: true, atk: 0, spd: 17, cost: [1, 1, 1, 1] }, 0, 0, 0, 0, null, 3).count`), null);
});

test('including the hero lowers the troop count', () => {
  const run = setup();
  const oasis = '{ x: 4, y: -1, animals: [{ id: 31, count: 29 }, { id: 32, count: 30 }, { id: 34, count: 15 }, { id: 39, count: 9 }] }';
  const hero = '{ off: 1500, dmgRed: 0, speed: 14, mounted: true }';
  const without = run(`calculateOptimalTroopCount(${oasis}, ${TT}, 1, 0, 0, 0, null, 2).count`);
  const withHero = run(`calculateOptimalTroopCount(${oasis}, ${TT}, 1, 0, 0, 0, ${hero}, 2, 91).count`);
  assert.ok(withHero < without, `${withHero} < ${without}`);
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
  assert.equal(run('rangeText(9, 4)'), '4 to 9');
  const still = run(`calculateMetrics({ x: 0, y: 0, animals: [{ id: 31, count: 10 }] }, ${s})`);
  assert.equal(still.now.hp, still.hp);
});

test('troop results give the current and worst-case values when animals spawn', () => {
  const run = setup();
  const oasis = '{ x: 20, y: 0, animals: [{ id: 31, count: 20 }] }';
  const m = run(`calculateTroopMetrics(${oasis}, [{ unit: ${TT}, count: 40, smithyLvl: 0 }], 0, 0, 0, null)`);
  assert.ok(m.forecast.reserve > 0);
  assert.ok(m.now.netRes >= m.netRes);
  assert.ok(m.now.troopLossCount <= m.troopLossCount);
  assert.match(run(`troopRangeValue(${JSON.stringify({ now: { netRes: 900 }, netRes: 700 })})`), /^\+700 to \+900$/);
});

test('units lost round normally but never below one when any loss is expected', () => {
  const run = setup();
  assert.equal(run('unitsLost(100, 0)'), 0);
  assert.equal(run('unitsLost(100, 0.002)'), 1);
  assert.equal(run('unitsLost(100, 0.014)'), 1);
  assert.equal(run('unitsLost(100, 0.026)'), 3);
});

test('one lost unit is always accepted, so small raids are not inflated to meet the share', () => {
  const run = setup();
  const cheap = `{ ...${TT}, cost: [1, 1, 1, 1] }`;
  const plan = run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 31, count: 3 }] }, ${cheap}, 0, 0, 0, 0, null, 1)`);
  assert.equal(plan.lostCount, 1);
  assert.ok(plan.count < 40, `${plan.count} TT`);
});
test('ranges are split with "to"', () => {
  const run = setup();
  assert.equal(run(`troopRangeValue({ now: { netRes: -1235 }, netRes: -8095 })`), '-8,095 to -1,235');
  assert.equal(run(`rangeText(-1, 0)`), '-1 to 0');
  assert.equal(run(`rangeText(23, 25)`), '23 to 25');
});

const BIG = '{ x: 0, y: 0, animals: [{ id: 31, count: 29 }, { id: 32, count: 30 }, { id: 34, count: 15 }, { id: 39, count: 9 }] }';
const netAt = (run, oasis, n, hero = 'null') =>
  run(`calculateTroopMetrics(${oasis}, [{ unit: ${TT}, count: ${n}, smithyLvl: 0 }], 0, 0, 0, ${hero}).netRes`);

test('Safe with a budget sends the smallest size with the highest net within it', () => {
  const run = setup();
  const plan = run(`calculateOptimalTroopCount(${BIG}, ${TT}, 0, 0, 0, 0, null, 1, null, 2000)`);
  const best = netAt(run, BIG, plan.count);
  assert.ok(plan.count <= 2000 && best > 0);
  assert.equal(best, netAt(run, BIG, 2000));
  for (const n of [plan.count - 1, Math.floor(plan.count / 2), 340]) assert.ok(netAt(run, BIG, n) < best, `${n}`);
});

// Loot minus lost troop cost times the level's weight, per troop sent.
const scorePerTroop = (run, oasis, n, level) => run(`(() => {
  const o = ${oasis}, team = [{ unit: ${TT}, count: ${n}, smithyLvl: 0 }];
  const out = raidOutcome(teamArrival(o, team, null, 0, 0).animals, team, null, o.animals);
  return (out.res - getRiskThresholds(${level}).lossWeight * out.lostRes) / ${n};
})()`);

test('without a budget every level gets a profitable plan with the best weighted net per troop', () => {
  const run = setup();
  const plans = run(`[1, 2, 3, 4].map(r => calculateOptimalTroopCount(${BIG}, ${TT}, 0, 0, 0, 0, null, r))`);
  plans.forEach((p, i) => {
    assert.ok(netAt(run, BIG, p.count) > 0, `${p.count}`);
    const best = scorePerTroop(run, BIG, p.count, i + 1);
    for (const k of [0.8, 1.25]) {
      const n = Math.round(p.count * k);
      assert.ok(scorePerTroop(run, BIG, n, i + 1) <= best + 1e-9, `${p.count} vs ${n}`);
    }
  });
  // A heavier loss weight sends more troops to lose fewer.
  for (let i = 1; i < plans.length; i++) assert.ok(plans[i].count <= plans[i - 1].count, `level ${i + 1}`);
});
test('80 TT against boars, wolves and bears never yields a negative plan', () => {
  const run = setup();
  const oasis = '{ x: 9, y: 9, animals: [{ id: 35, count: 5 }, { id: 36, count: 3 }, { id: 37, count: 3 }] }';
  const best = run(`bestEnteredTeam(${oasis}, [{ unit: ${TT}, count: 80, smithyLvl: 1 }], null, getRiskThresholds(4), 12.7, 0)`);
  assert.ok(best === null || best.net > 0);
});
test('the hero HP cap holds at the chosen size', () => {
  const run = setup();
  const hero = '{ off: 500, dmgRed: 0, speed: 19, mounted: true }';
  const unit = `{ ...${TT}, cost: [1, 1, 1, 1] }`;
  const oasis = '{ x: 3, y: 0, animals: [{ id: 40, count: 2 }] }';
  const capped = run(`calculateOptimalTroopCount(${oasis}, ${unit}, 0, 0, 0, 0, ${hero}, 4, 2)`);
  const r = run(`calculateTroopMetrics(${oasis}, [{ unit: ${unit}, count: ${capped.count}, smithyLvl: 0 }], 0, 0, 0, ${hero})`);
  assert.ok(r.heroHpLoss <= 2);
});

test('entered counts are a budget: Safe sends the most profitable share', () => {
  const run = setup();
  const best = run(`bestEnteredTeam(${BIG}, [{ unit: ${TT}, count: 5000, smithyLvl: 0 }], null, getRiskThresholds(1), 0, 0)`);
  const sent = best.team[0].count;
  assert.ok(sent < 5000 && best.net > 0);
  assert.ok(netAt(run, BIG, sent) >= netAt(run, BIG, 5000));
  assert.equal(run(`bestEnteredTeam(${BIG}, [{ unit: ${TT}, count: 3, smithyLvl: 0 }], null, getRiskThresholds(1), 0, 0)`), null);
});

test('with entered troops, lighter loss weights send fewer troops, never above the budget', () => {
  const run = setup();
  const sent = run(`[1, 2, 3, 4].map(r => bestEnteredTeam(${BIG}, [{ unit: ${TT}, count: 5000, smithyLvl: 0 }], null, getRiskThresholds(r), 0, 0).team[0].count)`);
  for (let i = 1; i < sent.length; i++) assert.ok(sent[i] <= sent[i - 1], `${sent}`);
  assert.ok(sent[3] < sent[0] && sent[0] <= 5000, `${sent}`);
  const capped = run(`calculateOptimalTroopCount(${BIG}, ${TT}, 0, 0, 0, 0, null, 4, null, 500)`);
  assert.ok(capped.count == null || capped.count <= 500);
});
