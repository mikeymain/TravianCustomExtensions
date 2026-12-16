const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../extensions/TravianRankTracker');
const FILES = ['utils.js', 'popup/format.js', 'popup/metrics.js', 'popup/now-view.js'];
const HOUR = 3_600_000;

test('history separates fields, raid income and raid income excluding animals', () => {
  const run = load();
  const values = run(`withHourlyIncome(prepareHistory([
    {timestamp: 0, valProd: 1000, valBounty: 8000, valRob: 9000, valPve: 10},
    {timestamp: 3600000, valProd: 1200, valBounty: 8500, valRob: 9600, valPve: 12}
  ])).map(p => [p.fieldsAndRaids, p.raidIncome, p.raidIncomeNoAnimals])`);
  assert.deepEqual(JSON.parse(JSON.stringify(values)), [[1000, null, null], [1700, 500, 280]]);
});

function load() {
  const context = vm.createContext({ console, URL, chrome: { storage: { local: {} } } });
  for (const file of FILES) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  return code => vm.runInContext(code, context);
}

test('average rank uses all General ranks plus PvE and Robbers', () => {
  const run = load();
  const avg = run('calcAvgRank({ rankPop: 10, rankProd: 20, rankProdSoFar: 30, rankCp: 40, rankCpSoFar: 50, rankOff: 60, rankDef: 70, rankPve: 80, rankRob: 90, rankPvp: 1, rankDefTop: 1 })');
  assert.equal(avg, 50); // weekly Attack (rankPvp) and Defense (rankDefTop) do not count
  // PvE and Robbers fall back to the Top 10 entries when the flat keys are missing.
  assert.equal(run(`calcAvgRank({ rankPop: 10, top10: [{ label: 'PvE of the week', rank: 30 }, { label: 'Robbers of the week', rank: 50 }] })`), 30);
});

test('average rank change compares only ranks both snapshots hold', () => {
  const run = load();
  // The reference lacks weekly ranks (background snapshot); only Population counts.
  assert.equal(run('avgRankChange({ rankPop: 10, rankPve: 500 }, { rankPop: 15 })'), -5);
  assert.equal(run('avgRankChange({ rankPop: 10 }, {})'), null);
});

test('average rank uses the remaining ranks when one is missing', () => {
  const run = load();
  assert.equal(run('calcAvgRank({ rankPop: 10, rankCp: 30, rankOff: 50 })'), 30);
  assert.equal(run('calcAvgRank({ rankPvp: 1, rankDefTop: 1 })'), null);
});

test('rolling 3h gain sums the trailing window with interpolation', () => {
  const run = load();
  // 1000 resources per hour, sampled hourly from t=0 to t=6h.
  const samples = JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ timestamp: i * HOUR, value: i * 1000 })));
  const out = run(`rollingWindowGain(${samples}, [0, 2 * ${HOUR}, 3 * ${HOUR}, 4.5 * ${HOUR}, 6 * ${HOUR}])`);
  assert.deepEqual([...out], [null, null, 3000, 3000, 3000]);
});

test('rolling 3h gain is flat across sparse samples, not spiky', () => {
  const run = load();
  // Two samples 6h apart: the gain is spread evenly, never a single spike.
  const samples = JSON.stringify([{ timestamp: 0, value: 0 }, { timestamp: 6 * HOUR, value: 6000 }]);
  const out = run(`rollingWindowGain(${samples}, [3 * ${HOUR}, 4 * ${HOUR}, 6 * ${HOUR}, 7 * ${HOUR}, 9 * ${HOUR}])`);
  assert.deepEqual([...out], [3000, 3000, 3000, 2000, 0]);
});

test('rolling 3h uses unwrapped totals across a weekly reset', () => {
  const run = load();
  const hist = JSON.stringify([
    { timestamp: 0, valBounty: 9000 },
    { timestamp: 1 * HOUR, valBounty: 10000 },
    { timestamp: 2 * HOUR, valBounty: 500 },
    { timestamp: 3 * HOUR, valBounty: 1500 },
  ]);
  const out = run(`(() => {
    const prepared = prepareHistory(${hist});
    return withRolling3h(toVelocity(prepared), prepared).map((p) => p.valBounty);
  })()`);
  // 0h→3h: +1000, +500 (reset counts from 0), +1000 = 2500, plotted as 2500 / 3 per hour.
  assert.deepEqual([...out], [null, null, null, 833]);
});

test('drag compare finds the nearest values inside the selection', () => {
  const run = load();
  assert.deepEqual({ ...run('compareEdgeValues([null, 5, null, 8, null], 0, 4)') }, { start: 5, end: 8 });
  assert.deepEqual({ ...run('compareEdgeValues([3, 3, 3], 0, 2)') }, { start: 3, end: 3 });
  assert.equal(run('compareEdgeValues([null, 4, null], 0, 2)'), null);
});

test('prod per hour Fields + raiding adds trailing 1h raid income per hour to production', () => {
  const run = load();
  // Bounty grows 3000 every hour: raid income 3000/h over the trailing hour.
  const hist = JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ timestamp: i * HOUR, valProd: 1000, valBounty: i * 3000 })));
  const out = run(`(() => {
    const hist = ${hist};
    const data = hist[hist.length - 1];
    const rate = raidRateReader(hist.slice(0, -1), data);
    const parts = incomeParts(rate, raidRateReader(hist.slice(0, -1), data, "valRobExcludingPveTotal")).map((p) => [p.name, p.read(data)]);
    return { now: incomeOf(data, rate), early: incomeOf(hist[0], rate), parts };
  })()`);
  assert.equal(out.now, 4000);
  assert.equal(out.early, 1000); // window starts before the first sample: production only
  assert.deepEqual(JSON.parse(JSON.stringify(out.parts)), [['Fields + raiding', 4000], ['Raids', 3000], ['Raids (no animals)', null]]);
});

test('raid income per hour averages the past hour only', () => {
  const run = load();
  // No raids for 2h, then 2000 per hour: the latest hour earns 2000.
  const hist = JSON.stringify([0, 0, 0, 2000, 4000].map((bounty, i) => ({ timestamp: i * HOUR, valProd: 1000, valBounty: bounty })));
  const out = run(`(() => {
    const hist = ${hist};
    const data = hist[hist.length - 1];
    return raidRateReader(hist.slice(0, -1), data)(data);
  })()`);
  assert.equal(out, 2000);
});

test('prod per hour uses gross production per day / 24, as the rank does', () => {
  const run = load();
  // Older popup snapshots stored the net production page total (1285) in valProd.
  assert.equal(run('grossProdOf({ pointsProd: 36912, valProd: 1285 })'), 1538);
  assert.equal(run('grossProdOf({ valProd: 1285 })'), 1285);
  assert.equal(run('grossProdOf({})'), null);
  assert.equal(run('prepareHistory([{ timestamp: 0, pointsProd: 36912, valProd: 1285 }])[0].valProd'), 1538);
});

 test('hourly raiding without animals bridges weekly resets and requires PvE data', () => {
  const run = load();
  const hist = JSON.stringify([
    { timestamp: 0, valRob: 9000, valPve: 10 },
    { timestamp: HOUR, valRob: 10000, valPve: 12 },
    { timestamp: 2 * HOUR, valRob: 500, valPve: 1 },
    { timestamp: 3 * HOUR, valRob: 1500, valPve: 3 },
  ]);
  assert.equal(run(`(() => { const h = ${hist}; return raidRateReader(h, h[3], "valRobExcludingPveTotal")(h[3]); })()`), 680);
  assert.equal(run(`raidRateReader([{timestamp: 0, valRob: 0}], {timestamp: ${3 * HOUR}, valRob: 3000}, "valRobExcludingPveTotal")({timestamp: ${3 * HOUR}})`), null);
});

test('interval graph averages values per bucket and keeps the last counter total', () => {
  const run = load();
  const out = run(`(() => {
    const t0 = bucketStart(Date.UTC(2026, 10, 10, 12), GRAPH_INTERVALS['3h']);
    const hist = [0, 1, 2, 3, 4, 5].map((i) => ({ timestamp: t0 + i * ${HOUR}, valPop: 100 + i * 10, rankPop: 10 - i, valBounty: i * 600 }));
    return aggregateInterval(prepareHistory(hist), GRAPH_INTERVALS['3h']);
  })()`);
  const points = JSON.parse(JSON.stringify(out));
  assert.equal(points.length, 2);
  assert.deepEqual(points.map((p) => p.valPop), [110, 140]);
  assert.deepEqual(points.map((p) => p.rankPop), [9, 6]);
  assert.deepEqual(points.map((p) => p.valBountyTotal), [1200, 3000]);
  assert.equal(points[1].timestamp - points[0].timestamp, 3 * HOUR);
});

test('interval rate is the average gain per hour inside each bucket', () => {
  const run = load();
  const out = run(`(() => {
    const t0 = bucketStart(Date.UTC(2026, 10, 10, 12), GRAPH_INTERVALS['3h']);
    const hist = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ timestamp: t0 + i * ${HOUR}, valBounty: i < 3 ? 0 : (i - 3) * 900 }));
    const prepared = prepareHistory(hist);
    return intervalVelocity(aggregateInterval(prepared, GRAPH_INTERVALS['3h']), prepared).map((p) => p.valBounty);
  })()`);
  // Bucket 1 (0-3h): no raids. Bucket 2 (3-6h): 2700 over 3h. Bucket 3 has one sample: no rate.
  assert.deepEqual(JSON.parse(JSON.stringify(out)), [0, 900, null]);
});

test('retired daily graph filter maps to 24h; unknown values fall back to raw', () => {
  const run = load();
  assert.equal(run('normalizeGraphFilter("daily")'), '24h');
  assert.equal(run('normalizeGraphFilter("72h")'), '72h');
  assert.equal(run('normalizeGraphFilter("bogus")'), 'all');
});

test('weekly buckets start on Monday 00:00 local time', () => {
  const run = load();
  const day = run('new Date(bucketStart(Date.UTC(2026, 10, 19, 15), GRAPH_INTERVALS["1w"])).getDay()');
  const hours = run('new Date(bucketStart(Date.UTC(2026, 10, 19, 15), GRAPH_INTERVALS["1w"])).getHours()');
  assert.equal(day, 1);
  assert.equal(hours, 0);
});


test('the default graph group matches the nine ranks used in the overview', () => {
  const run = load();
  assert.deepEqual([...run('DEFAULT_GRAPH_RANKS')].sort(), [...run(`DATASETS_CONFIG
    .filter(cfg => NOW_GEN_RANK_KEYS.includes(cfg.key))
    .map(cfg => cfg.label)`)].sort());
});

test('graph average rank matches Now for historical snapshots and is opt-in', () => {
  const run = load();
  assert.deepEqual([...run(`prepareHistory([
    {timestamp: 0, rankPop: 20, rankPvp: 1, rankDefTop: 1, top10: [{label: 'PvE of the week', rank: 30}]},
    {timestamp: 3600000, rankPop: 14, rankPve: 26},
    {timestamp: 7200000, rankPvp: 1}
  ]).map(point => point.rankAvg)`)], [25, 20, null]);
  assert.equal(run('METRIC_GROUPS[0].keys.includes("rankAvg")'), true);
  assert.equal(run('DEFAULT_GRAPH_RANKS.includes("Average rank")'), false);
});

test('renamed raiding metrics keep the storage labels used by existing saved groups', () => {
  const run = load();
  assert.deepEqual(JSON.parse(JSON.stringify(run(`DATASETS_CONFIG
    .filter(cfg => cfg.key === "raidIncome" || cfg.key === "raidIncomeNoAnimals")
    .map(cfg => [cfg.label, cfg.storageLabel])`))), [
    ['Raiding', 'Raids'], ['Raiding (no animals)', 'Raids (no animals)']
  ]);
});

test('Prod so Far bounty columns show the raiding average per hour over the trailing 1h, 3h, 1d and 7d, across daily resets', () => {
  const run = load();
  const rates = run(`bountyRatesPerHour(
    [{ timestamp: 0, valBounty: 1000 }, { timestamp: ${HOUR}, valBounty: 3000 }],
    { timestamp: ${3 * HOUR}, valBounty: 500 }
  )`);
  // Totals 1000 → 3000 → 3500 (reset to 500). Last 1h: 250; last 3h: 2500/3;
  // 1d and 7d reach past the history, so they average its 3h.
  assert.deepEqual(JSON.parse(JSON.stringify(rates)), [250, 833, 833, 833]);
  const dense = run(`bountyRatesPerHour(
    [{ timestamp: 0, valBounty: 0 }, { timestamp: ${2 * HOUR}, valBounty: 0 }, { timestamp: ${3 * HOUR}, valBounty: 6000 }],
    { timestamp: ${4 * HOUR}, valBounty: 7000 }
  )`);
  // Last 1h gained 1000; last 3h gained 7000; 1d and 7d average the 4h of history.
  assert.deepEqual(JSON.parse(JSON.stringify(dense)), [1000, 2333, 1750, 1750]);
  const cell = run('describeRate(1234)');
  assert.equal(cell.text, '1,234/h');
  assert.equal(run('describeRate(null).text'), '—');
});
