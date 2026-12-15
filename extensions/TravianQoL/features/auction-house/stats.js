(function () {
  'use strict';

  const MINUTE_MS = 60 * 1000;
  const DAY_MS = 24 * 60 * MINUTE_MS;
  const TREND_RECENT_MS = DAY_MS;
  const GRID_DAYS = 7;
  const GRID_HOURS = 24;
  const DEFAULT_SUMMARY_DAYS = 7;
  const DEFAULT_GRID_DAYS = 28;
  const ITEMS_SEEN_DAYS = 30;
  const MEDIAN_Q = 0.5;
  const LOW_Q = 0.25;
  const HIGH_Q = 0.75;
  const MIN_TREND_SALES = 3;
  const MIN_VERDICT_SALES = 5;
  const DEFAULT_MIN_GRID_SALES = 3;
  const BEST_TIMES_COUNT = 3;
  const QTY_DEFAULT = 1;
  const ACTIVE_STATES = ['leading', 'outbid'];
  const WON_STATE = 'won';
  const LOST_STATE = 'lost';
  const UNKNOWN_STATE = 'unknown';

  const compare = (x, y) => {
    if (x < y) return -1;
    if (x > y) return 1;
    return 0;
  };
  const ascending = (a, b) => a - b;
  const sortedCopy = (nums) => [...nums].sort(ascending);
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const meanOf = (nums) => (nums.length ? nums.reduce((sum, n) => sum + n, 0) / nums.length : null);

  function quantile(sortedNums, q) {
    if (!Array.isArray(sortedNums) || sortedNums.length === 0) return null;
    const clamped = Math.min(1, Math.max(0, q));
    const pos = clamped * (sortedNums.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sortedNums[lo] + (sortedNums[hi] - sortedNums[lo]) * (pos - lo);
  }

  const medianOf = (nums) => quantile(sortedCopy(nums), MEDIAN_Q);

  const isSale = (s) => !!s && typeof s.type === 'string' && typeof s.at === 'number' && typeof s.unit === 'number';
  const isSupply = (s) => !!s && typeof s.type === 'string' && typeof s.at === 'number' && typeof s.count === 'number';
  const salesOf = (state) => listOf(state && state.sales).filter(isSale);
  const supplyOf = (state) => listOf(state && state.supply).filter(isSupply);

  const inWindow = (items, now, days) => {
    const start = now - days * DAY_MS;
    return items.filter((item) => item.at > start && item.at <= now);
  };

  const byAt = (a, b) => compare(a.at, b.at);

  function bucketOf(at) {
    const date = new Date(at);
    return { d: date.getDay(), h: date.getHours() };
  }

  function trendOf(recentUnits, restUnits) {
    if (recentUnits.length < MIN_TREND_SALES || restUnits.length < MIN_TREND_SALES) return null;
    const restMedian = medianOf(restUnits);
    if (!restMedian) return null;
    return medianOf(recentUnits) / restMedian - 1;
  }

  // sales: window-filtered, sorted ascending by at. field: 'unit' (per unit) or 'price' (whole stack).
  function summaryFrom(sales, now, field = 'unit') {
    if (sales.length === 0) return null;
    const units = sortedCopy(sales.map((s) => s[field]));
    const recentStart = now - TREND_RECENT_MS;
    const recentUnits = sales.filter((s) => s.at > recentStart).map((s) => s[field]);
    const restUnits = sales.filter((s) => s.at <= recentStart).map((s) => s[field]);
    return {
      n: sales.length,
      median: quantile(units, MEDIAN_Q),
      p25: quantile(units, LOW_Q),
      p75: quantile(units, HIGH_Q),
      mean: meanOf(units),
      min: units[0],
      max: units[units.length - 1],
      last: sales[sales.length - 1][field],
      trend: trendOf(recentUnits, restUnits),
    };
  }

  function summary(state, type, now, days = DEFAULT_SUMMARY_DAYS) {
    const sales = inWindow(salesOf(state).filter((s) => s.type === type), now, days).sort(byAt);
    return summaryFrom(sales, now);
  }

  // Final prices of stacks of exactly `qty` (x5 and x10 sell at different unit prices, so
  // they are never derived from each other). Values are whole-stack prices; perUnit = mean / qty.
  function stackSummary(state, type, qty, now, days = DEFAULT_SUMMARY_DAYS) {
    const sales = inWindow(
      salesOf(state).filter((s) => s.type === type && (s.qty || QTY_DEFAULT) === qty && typeof s.price === 'number'),
      now, days,
    ).sort(byAt);
    const summ = summaryFrom(sales, now, 'price');
    return summ && { ...summ, qty, perUnit: summ.mean / qty };
  }

  // Every item + amount seen in the last 30 days: sold, listed now, or in the grouped view.
  // Grouped-view items with no known amount get qty null (no stack stats yet).
  // Sorted by name then amount.
  function stacksSeen(state, now) {
    const names = (state && state.names) || {};
    const seen = new Map();
    const add = (type, qty) => {
      if (type) seen.set(`${type}|${qty}`, { type, qty, name: names[type] || type });
    };
    for (const s of inWindow(salesOf(state), now, ITEMS_SEEN_DAYS)) add(s.type, s.qty || QTY_DEFAULT);
    for (const entry of Object.values((state && state.live) || {})) add(entry.type, entry.qty || QTY_DEFAULT);
    const typesWithStacks = new Set([...seen.values()].map((st) => st.type));
    for (const snap of inWindow(supplyOf(state), now, ITEMS_SEEN_DAYS)) {
      if (!typesWithStacks.has(snap.type)) add(snap.type, null);
    }
    return [...seen.values()].sort((a, b) => compare(a.name, b.name) || (a.qty || 0) - (b.qty || 0));
  }

  // Bids climb toward the close, so a current bid is only judged against final prices
  // when the auction ends within VERDICT_WINDOW_MS; earlier it is always "fair".
  const VERDICT_WINDOW_MS = 30 * 60 * 1000;

  function verdict(unit, summ, msLeft = null) {
    if (!summ || summ.n < MIN_VERDICT_SALES) return null;
    let label = 'fair';
    const closing = msLeft === null || msLeft <= VERDICT_WINDOW_MS;
    // A flat market (p25 === p75) has no spread to judge against.
    if (closing && summ.p25 < summ.p75) {
      if (unit <= summ.p25) label = 'low';
      else if (unit >= summ.p75) label = 'high';
    }
    return { label, pct: unit / summ.median - 1 };
  }

  // Median unit price per type over the given sales.
  function medianMap(sales) {
    const unitsByType = new Map();
    for (const sale of sales) {
      if (!unitsByType.has(sale.type)) unitsByType.set(sale.type, []);
      unitsByType.get(sale.type).push(sale.unit);
    }
    const medians = new Map();
    for (const [type, units] of unitsByType) medians.set(type, medianOf(units));
    return medians;
  }

  // Supply points for hourGrid. type null: one point per minute, counts summed across types.
  function supplyPoints(state, type, now, days) {
    const snapshots = inWindow(supplyOf(state), now, days);
    if (type !== null) {
      return snapshots.filter((s) => s.type === type).map((s) => ({ at: s.at, count: s.count }));
    }
    const perMinute = new Map();
    for (const snap of snapshots) {
      const key = Math.floor(snap.at / MINUTE_MS);
      const prev = perMinute.get(key);
      perMinute.set(key, { at: prev ? prev.at : snap.at, count: (prev ? prev.count : 0) + snap.count });
    }
    return [...perMinute.values()];
  }

  function emptyBuckets() {
    return Array.from({ length: GRID_DAYS }, () =>
      Array.from({ length: GRID_HOURS }, () => ({ sales: 0, ratios: [], bids: [], supply: [] })),
    );
  }

  function hourGrid(state, type, now, days = DEFAULT_GRID_DAYS) {
    const wantedType = type == null ? null : type;
    const allSales = inWindow(salesOf(state), now, days);
    const medians = medianMap(allSales);
    const picked = wantedType === null ? allSales : allSales.filter((s) => s.type === wantedType);
    const buckets = emptyBuckets();

    for (const sale of picked) {
      const { d, h } = bucketOf(sale.at);
      const cell = buckets[d][h];
      cell.sales += 1;
      if (typeof sale.bids === 'number') cell.bids.push(sale.bids);
      const median = medians.get(sale.type);
      if (median) cell.ratios.push(sale.unit / median);
    }

    for (const point of supplyPoints(state, wantedType, now, days)) {
      const { d, h } = bucketOf(point.at);
      buckets[d][h].supply.push(point.count);
    }

    const views = (state && state.views) || {};
    return buckets.map((row, d) =>
      row.map((cell, h) => ({
        sales: cell.sales,
        priceIndex: medianOf(cell.ratios),
        bids: meanOf(cell.bids),
        supply: meanOf(cell.supply),
        views: views[`${d}-${h}`] || 0,
      })),
    );
  }

  function bestTimes(grid, minSales = DEFAULT_MIN_GRID_SALES) {
    const cells = [];
    grid.forEach((row, d) =>
      row.forEach((cell, h) => {
        if (cell.sales >= minSales && cell.priceIndex !== null) {
          cells.push({ d, h, priceIndex: cell.priceIndex });
        }
      }),
    );
    const tieBreak = (a, b) => a.d - b.d || a.h - b.h;
    const buy = [...cells]
      .sort((a, b) => a.priceIndex - b.priceIndex || tieBreak(a, b))
      .slice(0, BEST_TIMES_COUNT);
    const sell = [...cells]
      .sort((a, b) => b.priceIndex - a.priceIndex || tieBreak(a, b))
      .slice(0, BEST_TIMES_COUNT);
    return { buy, sell };
  }

  const endsOrInfinity = (m) => (typeof m.endsAt === 'number' ? m.endsAt : Infinity);

  function vsMarketOf(wonBids, state, now) {
    const ratios = [];
    for (const bid of wonBids) {
      const summ = summary(state, bid.type, now, DEFAULT_SUMMARY_DAYS);
      if (!summ || !summ.median) continue;
      const wonUnit = bid.price / (bid.qty || QTY_DEFAULT);
      ratios.push(wonUnit / summ.median - 1);
    }
    return meanOf(ratios);
  }

  function myBids(state, now) {
    const mine = Object.entries((state && state.mine) || {}).map(([key, m]) => ({ key, ...m }));
    const active = mine
      .filter((m) => ACTIVE_STATES.includes(m.state))
      .sort((a, b) => compare(endsOrInfinity(a), endsOrInfinity(b)));
    const done = mine
      .filter((m) => m.state === WON_STATE || m.state === LOST_STATE || m.state === UNKNOWN_STATE)
      .sort((a, b) => compare(b.lastAt || 0, a.lastAt || 0));
    const won = done.filter((m) => m.state === WON_STATE);
    const lost = done.filter((m) => m.state === LOST_STATE);
    const spent = won.reduce((sum, m) => sum + (m.price || 0), 0);
    return {
      active,
      done,
      won: won.length,
      lost: lost.length,
      spent,
      vsMarket: vsMarketOf(won, state, now),
    };
  }

  function itemsSeen(state, now) {
    const types = new Set();
    for (const sale of inWindow(salesOf(state), now, ITEMS_SEEN_DAYS)) types.add(sale.type);
    for (const snap of inWindow(supplyOf(state), now, ITEMS_SEEN_DAYS)) types.add(snap.type);
    const names = (state && state.names) || {};
    return [...types]
      .map((type) => {
        const summ = summary(state, type, now, ITEMS_SEEN_DAYS);
        return {
          type,
          name: names[type] || type,
          n: summ ? summ.n : 0,
          median: summ ? summ.median : null,
        };
      })
      .sort((a, b) => compare(a.name, b.name) || compare(a.type, b.type));
  }

  globalThis.TravianQoLAuctionStats = {
    quantile,
    summary,
    stackSummary,
    stacksSeen,
    verdict,
    hourGrid,
    bestTimes,
    myBids,
    itemsSeen,
  };
})();
