const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'auction-house', 'stats.js');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 8, 12, 0).getTime();

function loadStats() {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: 'stats.js' });
  return ctx.TravianQoLAuctionStats;
}

// Results built inside the vm context have a different Array/Object prototype,
// so normalise them to this realm before deepStrictEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));

const closeTo = (actual, expected, eps = 1e-9) => {
  assert.ok(Math.abs(actual - expected) < eps, `expected ${actual} to be close to ${expected}`);
};

function state(over = {}) {
  return {
    v: 1,
    lastViewAt: 0,
    names: {},
    live: {},
    sales: [],
    supply: [],
    views: {},
    mine: {},
    sold: {},
    ...over,
  };
}

const sale = (type, unit, at, extra = {}) => ({ type, qty: 1, unit, price: unit, bids: 1, at, src: 'final', ...extra });
const snap = (type, count, at) => ({ type, count, nextPrice: 100, at });
const dayOfWeek = new Date(2026, 11, 8).getDay();

test('quantile: empty, single and interpolated values', () => {
  const S = loadStats();
  assert.equal(S.quantile([], 0.5), null);
  assert.equal(S.quantile([5], 0.5), 5);
  assert.equal(S.quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(S.quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(S.quantile([1, 2, 3, 4], 0), 1);
  assert.equal(S.quantile([1, 2, 3, 4], 1), 4);
});

test('summary: window filter, percentiles, last and empty result', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 40, NOW - 5 * DAY),
    sale('item106', 10, NOW - 4 * DAY),
    sale('item106', 30, NOW - 3 * DAY),
    sale('item106', 50, NOW - 2 * DAY),
    sale('item106', 20, NOW - 1 * DAY),
    sale('item106', 999, NOW - 8 * DAY), // outside 7 days
    sale('item106', 999, NOW + HOUR), // future
    sale('item107', 5, NOW - DAY), // other type
  ];
  const summ = S.summary(state({ sales }), 'item106', NOW);
  assert.equal(summ.n, 5);
  assert.equal(summ.median, 30);
  assert.equal(summ.p25, 20);
  assert.equal(summ.p75, 40);
  assert.equal(summ.mean, 30);
  assert.equal(summ.min, 10);
  assert.equal(summ.max, 50);
  assert.equal(summ.last, 20);
  assert.equal(summ.trend, null);
  assert.equal(S.summary(state(), 'item106', NOW), null);
  assert.equal(S.summary(undefined, 'item106', NOW), null);
});

test('summary: trend compares last 24h median with the rest of the window', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 100, NOW - 3 * DAY),
    sale('item106', 100, NOW - 2 * DAY),
    sale('item106', 100, NOW - 3 * HOUR - DAY),
    sale('item106', 150, NOW - 1 * HOUR),
    sale('item106', 150, NOW - 2 * HOUR),
    sale('item106', 150, NOW - 3 * HOUR),
  ];
  const summ = S.summary(state({ sales }), 'item106', NOW);
  assert.equal(summ.n, 6);
  closeTo(summ.trend, 0.5);
});

test('summary: trend is null when either side has fewer than 3 sales', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 100, NOW - 3 * DAY),
    sale('item106', 100, NOW - 2 * DAY),
    sale('item106', 100, NOW - 4 * DAY),
    sale('item106', 150, NOW - 1 * HOUR),
    sale('item106', 150, NOW - 2 * HOUR),
  ];
  assert.equal(S.summary(state({ sales }), 'item106', NOW).trend, null);
});

test('verdict: thresholds and null below 5 sales', () => {
  const S = loadStats();
  const summ = { n: 10, median: 100, p25: 80, p75: 120 };
  const low = S.verdict(80, summ);
  assert.equal(low.label, 'low');
  closeTo(low.pct, -0.2);
  const fair = S.verdict(100, summ);
  assert.equal(fair.label, 'fair');
  assert.equal(fair.pct, 0);
  const high = S.verdict(125, summ);
  assert.equal(high.label, 'high');
  closeTo(high.pct, 0.25);
  assert.equal(S.verdict(80, { ...summ, n: 4 }), null);
  assert.equal(S.verdict(80, null), null);
});

test('hourGrid: bucket placement, priceIndex, bids, views and window', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 100, new Date(2026, 11, 8, 9, 0).getTime(), { bids: 4 }),
    sale('item106', 200, new Date(2026, 11, 8, 9, 30).getTime(), { bids: 6 }),
    sale('item106', 100, new Date(2026, 11, 1, 15, 0).getTime(), { bids: 2 }),
    sale('item107', 1000, new Date(2026, 11, 8, 9, 10).getTime(), { bids: 3 }),
    sale('item106', 500, new Date(2026, 10, 1, 3, 0).getTime(), { bids: 1 }), // outside 28 days
  ];
  const supply = [
    snap('item106', 10, new Date(2026, 11, 8, 9, 5).getTime()),
    snap('item106', 20, new Date(2026, 11, 8, 9, 40).getTime()),
    snap('item107', 5, new Date(2026, 11, 8, 9, 5).getTime()),
  ];
  const views = { [`${dayOfWeek}-9`]: 42 };
  const st = state({ sales, supply, views });

  const grid = S.hourGrid(st, 'item106', NOW);
  assert.equal(grid.length, 7);
  assert.equal(grid[0].length, 24);
  const hot = grid[dayOfWeek][9];
  assert.equal(hot.sales, 2);
  assert.equal(hot.priceIndex, 1.5); // ratios 1 and 2 vs median 100
  assert.equal(hot.bids, 5);
  assert.equal(hot.supply, 15); // item106 snapshots 10 and 20
  assert.equal(hot.views, 42);

  const later = grid[dayOfWeek][15];
  assert.equal(later.sales, 1);
  assert.equal(later.priceIndex, 1);
  assert.equal(later.bids, 2);
  assert.equal(later.supply, null);

  const empty = grid[(dayOfWeek + 1) % 7][0];
  assert.deepEqual(plain(empty), { sales: 0, priceIndex: null, bids: null, supply: null, views: 0 });
  assert.equal(grid[new Date(2026, 10, 1).getDay()][3].sales, 0);
});

test('hourGrid: null type uses all types, supply summed per minute', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 100, new Date(2026, 11, 8, 9, 0).getTime(), { bids: 4 }),
    sale('item106', 200, new Date(2026, 11, 8, 9, 30).getTime(), { bids: 6 }),
    sale('item107', 1000, new Date(2026, 11, 8, 9, 10).getTime(), { bids: 3 }),
  ];
  const supply = [
    snap('item106', 10, new Date(2026, 11, 8, 9, 5).getTime()),
    snap('item107', 5, new Date(2026, 11, 8, 9, 5).getTime()),
    snap('item106', 20, new Date(2026, 11, 8, 9, 40).getTime()),
  ];
  const grid = S.hourGrid(state({ sales, supply }), null, NOW);
  const cell = grid[dayOfWeek][9];
  assert.equal(cell.sales, 3);
  assert.equal(cell.priceIndex, 1); // ratios 1, 2, 1 -> median 1
  closeTo(cell.bids, 13 / 3);
  assert.equal(cell.supply, 17.5); // minute 09:05 sums to 15, minute 09:40 is 20
});

test('bestTimes: lowest buy and highest sell cells with enough sales', () => {
  const S = loadStats();
  const grid = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => ({ sales: 0, priceIndex: null, bids: null, supply: null, views: 0 })),
  );
  grid[1][3] = { ...grid[1][3], sales: 5, priceIndex: 0.7 };
  grid[1][4] = { ...grid[1][4], sales: 5, priceIndex: 0.8 };
  grid[2][10] = { ...grid[2][10], sales: 4, priceIndex: 0.9 };
  grid[5][20] = { ...grid[5][20], sales: 5, priceIndex: 0.6 };
  grid[6][0] = { ...grid[6][0], sales: 2, priceIndex: 0.1 }; // below minSales
  grid[0][0] = { ...grid[0][0], sales: 3, priceIndex: 1.5 };
  grid[0][1] = { ...grid[0][1], sales: 3, priceIndex: 1.3 };
  grid[0][2] = { ...grid[0][2], sales: 3, priceIndex: 1.2 };
  grid[0][3] = { ...grid[0][3], sales: 3, priceIndex: 1.1 };

  const times = S.bestTimes(grid);
  assert.deepEqual(plain(times.buy), [
    { d: 5, h: 20, priceIndex: 0.6 },
    { d: 1, h: 3, priceIndex: 0.7 },
    { d: 1, h: 4, priceIndex: 0.8 },
  ]);
  assert.deepEqual(plain(times.sell), [
    { d: 0, h: 0, priceIndex: 1.5 },
    { d: 0, h: 1, priceIndex: 1.3 },
    { d: 0, h: 2, priceIndex: 1.2 },
  ]);
});

test('myBids: active and done sorting, counts, spent and vsMarket', () => {
  const S = loadStats();
  const sales = [
    sale('item106', 100, NOW - 2 * DAY),
    sale('item106', 100, NOW - 2 * DAY + HOUR),
    sale('item106', 100, NOW - 2 * DAY + 2 * HOUR),
    sale('item107', 40, NOW - DAY),
    sale('item107', 40, NOW - DAY - HOUR),
  ];
  const mine = {
    a: { type: 'item106', name: 'Gold', qty: 1, state: 'leading', price: 100, endsAt: NOW + 3600e3, firstAt: NOW - 9e5, lastAt: NOW - 1000, history: [] },
    b: { type: 'item107', name: 'Silver', qty: 2, state: 'outbid', price: 50, endsAt: NOW + 600e3, firstAt: NOW - 9e5, lastAt: NOW - 2000, history: [] },
    c: { type: 'item106', name: 'Gold', qty: 3, state: 'won', price: 300, endsAt: NOW - 1000, firstAt: NOW - 9e5, lastAt: NOW - 5000, history: [] },
    d: { type: 'item107', name: 'Silver', qty: 1, state: 'lost', price: 80, endsAt: NOW - 2000, firstAt: NOW - 9e5, lastAt: NOW - 100000, history: [] },
    e: { type: 'item107', name: 'Silver', qty: 1, state: 'won', price: 60, endsAt: NOW - 300, firstAt: NOW - 9e5, lastAt: NOW - 200, history: [] },
  };
  const st = state({ sales, mine });
  const before = JSON.stringify(st);

  const result = S.myBids(st, NOW);
  assert.deepEqual(
    plain(result.active).map((m) => m.key),
    ['b', 'a'],
  );
  assert.deepEqual(
    plain(result.done).map((m) => m.key),
    ['e', 'c', 'd'],
  );
  assert.equal(result.won, 2);
  assert.equal(result.lost, 1);
  assert.equal(result.spent, 360);
  closeTo(result.vsMarket, 0.25); // c: 100 vs 100 -> 0; e: 60 vs 40 -> 0.5
  assert.equal(JSON.stringify(st), before, 'input state is not mutated');
});

test('myBids: empty state gives zero totals and null vsMarket', () => {
  const S = loadStats();
  const result = S.myBids(undefined, NOW);
  assert.deepEqual(plain(result), { active: [], done: [], won: 0, lost: 0, spent: 0, vsMarket: null });
});

test('itemsSeen: sorted by name, includes supply-only types, drops old-only types', () => {
  const S = loadStats();
  const st = state({
    names: { item106: 'Gold Bar', item107: 'Silver', item300: 'Anvil' },
    sales: [sale('item106', 100, NOW - 2 * DAY), sale('item107', 7, NOW - 31 * DAY)],
    supply: [snap('item300', 5, NOW - DAY)],
  });
  assert.deepEqual(plain(S.itemsSeen(st, NOW)), [
    { type: 'item300', name: 'Anvil', n: 0, median: null },
    { type: 'item106', name: 'Gold Bar', n: 1, median: 100 },
  ]);
  assert.deepEqual(plain(S.itemsSeen({}, NOW)), []);
});

test('verdict: a flat market (p25 === p75) is always fair', () => {
  const S = loadStats();
  const summ = { n: 10, median: 100, p25: 100, p75: 100 };
  assert.equal(S.verdict(100, summ).label, 'fair');
  assert.equal(S.verdict(90, summ).label, 'fair');
  assert.equal(S.verdict(120, summ).label, 'fair');
});

test('verdict: an auction with more than 30 minutes left is fair, near the close it is judged', () => {
  const S = loadStats();
  const summ = { n: 10, median: 100, p25: 90, p75: 110 };
  assert.equal(S.verdict(50, summ, 2 * 60 * 60 * 1000).label, 'fair');
  assert.equal(S.verdict(50, summ, 10 * 60 * 1000).label, 'low');
  assert.equal(S.verdict(150, summ, null).label, 'high');
});

test('stackSummary: uses only sales of the same amount, from their whole-stack prices', () => {
  const stats = loadStats();
  const sale = (qty, price, hoursAgo) => ({ type: 'item112', qty, unit: Math.round(price / qty), price, bids: 1, at: NOW - hoursAgo * HOUR, src: 'final' });
  const s = state({
    sales: [
      sale(10, 1000, 30), sale(10, 1200, 20), sale(10, 1400, 10),
      sale(5, 300, 15), sale(5, 350, 5),
      sale(1, 40, 2),
    ],
  });
  const ten = plain(stats.stackSummary(s, 'item112', 10, NOW));
  assert.equal(ten.n, 3);
  assert.equal(ten.qty, 10);
  assert.equal(ten.mean, 1200);
  assert.equal(ten.median, 1200);
  assert.equal(ten.last, 1400);
  assert.equal(ten.perUnit, 120);
  const five = plain(stats.stackSummary(s, 'item112', 5, NOW));
  assert.equal(five.n, 2);
  assert.equal(five.mean, 325);
  assert.equal(five.perUnit, 65);
  assert.notEqual(five.perUnit, ten.perUnit);
  assert.equal(stats.stackSummary(s, 'item112', 20, NOW), null);
});

test('stacksSeen: one entry per item and amount, sorted by name then amount', () => {
  const stats = loadStats();
  const sale = (type, qty, daysAgo) => ({ type, qty, unit: 10, price: 10 * qty, bids: 1, at: NOW - daysAgo * DAY, src: 'final' });
  const s = state({
    names: { item112: 'Ointment', item113: 'Bandage' },
    sales: [sale('item112', 10, 1), sale('item112', 5, 1), sale('item112', 10, 2), sale('item113', 1, 1), sale('item113', 3, 40)],
  });
  assert.deepEqual(plain(stats.stacksSeen(s, NOW)), [
    { type: 'item113', qty: 1, name: 'Bandage' },
    { type: 'item112', qty: 5, name: 'Ointment' },
    { type: 'item112', qty: 10, name: 'Ointment' },
  ]);
});

test('stacksSeen: includes listed and grouped items without sales', () => {
  const stats = loadStats();
  const s = state({
    names: { item112: 'Ointment', item113: 'Bandage', item114: 'Cage' },
    live: { a: { type: 'item112', qty: 10, endsAt: NOW + HOUR, lastAt: NOW } },
    supply: [{ type: 'item114', count: 3, at: NOW - HOUR }, { type: 'item112', count: 2, at: NOW - HOUR }],
  });
  const seen = plain(stats.stacksSeen(s, NOW));
  assert.deepEqual(seen, [
    { type: 'item114', qty: null, name: 'Cage' },
    { type: 'item112', qty: 10, name: 'Ointment' },
  ]);
  assert.equal(stats.stackSummary(s, 'item112', 10, NOW), null);
});
