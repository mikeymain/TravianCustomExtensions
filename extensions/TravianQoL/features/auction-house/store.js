(function () {
  'use strict';

  const SECOND_MS = 1000;
  const MINUTE_MS = 60 * SECOND_MS;
  const DAY_MS = 24 * 60 * MINUTE_MS;
  const STATE_VERSION = 1;
  const VIEW_DEBOUNCE_MS = MINUTE_MS;
  const FINAL_MATCH_BACK_MS = 15 * MINUTE_MS;
  const FINAL_MATCH_AHEAD_MS = 5 * SECOND_MS;
  const ROW_DEDUPE_MS = 30 * MINUTE_MS;
  const LATE_REPLACE_MS = 15 * MINUTE_MS;
  const EXPIRY_GRACE_MS = 2 * MINUTE_MS;
  const SUPPLY_DEDUPE_MS = 10 * MINUTE_MS;
  const SETTLED_WINDOW_MS = 6 * 60 * MINUTE_MS;
  const SETTLED_MAX = 500;
  const SALES_MAX_AGE_MS = 60 * DAY_MS;
  const SALES_PER_TYPE = 300;
  const SUPPLY_MAX_AGE_MS = 30 * DAY_MS;
  const SUPPLY_MAX = 4000;
  const LIVE_MAX = 1500;
  const SOLD_MAX_AGE_MS = 90 * DAY_MS;
  const SOLD_MAX = 500;
  const EMPTY_PAGE = Object.freeze({ view: null, hidden: false, list: [], groups: [], mine: [], sold: [] });
  const storeMine = () => globalThis.TravianQoLAuctionStoreMine;

  function empty() {
    return {
      v: STATE_VERSION,
      lastViewAt: 0,
      names: {},
      live: {},
      sales: [],
      supply: [],
      views: {},
      mine: {},
      sold: {},
      settled: [],
    };
  }

  function normalize(state) {
    return state && typeof state === 'object' ? { ...empty(), ...state } : empty();
  }

  function normalizePage(page) {
    if (!page) return EMPTY_PAGE;
    return {
      view: page.view || null,
      hidden: page.hidden === true,
      list: page.list || [],
      groups: page.groups || [],
      mine: page.mine || [],
      sold: page.sold || [],
    };
  }

  function filterEntries(obj, keep) {
    const out = {};
    for (const key of Object.keys(obj)) {
      if (keep(key, obj[key])) out[key] = obj[key];
    }
    return out;
  }

  function withoutKey(obj, key) {
    return filterEntries(obj, (k) => k !== key);
  }

  function unitOf(row) {
    return row.unit != null ? row.unit : Math.round(row.price / row.qty);
  }

  function saleOf(row, at, src) {
    return { type: row.type, qty: row.qty, unit: unitOf(row), price: row.price, bids: row.bids, at, src };
  }

  function keepNewest(items, limit, field) {
    const kept = new Set([...items].sort((a, b) => b[field] - a[field]).slice(0, limit));
    return items.filter((item) => kept.has(item));
  }

  function withNames(state, page) {
    const rows = [...page.list, ...page.groups, ...page.mine, ...page.sold];
    return rows.reduce((s, row) => {
      if (!row.name || s.names[row.type] === row.name) return s;
      return { ...s, names: { ...s.names, [row.type]: row.name } };
    }, state);
  }

  function withView(state, page, now) {
    if (!page.view || page.hidden || now - state.lastViewAt < VIEW_DEBOUNCE_MS) return state;
    const when = new Date(now);
    const key = `${when.getDay()}-${when.getHours()}`;
    return {
      ...state,
      views: { ...state.views, [key]: (state.views[key] || 0) + 1 },
      lastViewAt: now,
    };
  }

  function upsertLive(state, row, now, used) {
    if (row.endsAt == null) return state;
    const key = storeMine().resolveKey(state.live, row, used);
    if (key == null) return state;
    used.add(key);
    const prev = state.live[key];
    const entry = {
      type: row.type,
      qty: row.qty,
      price: row.price,
      unit: unitOf(row),
      bids: row.bids,
      endsAt: prev ? prev.endsAt : row.endsAt,
      firstAt: prev ? prev.firstAt : now,
      lastAt: now,
      self: row.bidder === 'self',
    };
    return { ...state, live: { ...state.live, [key]: entry } };
  }

  function findFinalMatch(live, row, now) {
    let best = null;
    let bestGap = Infinity;
    for (const key of Object.keys(live)) {
      const entry = live[key];
      if (entry.type !== row.type || entry.qty !== row.qty) continue;
      if (entry.endsAt < now - FINAL_MATCH_BACK_MS || entry.endsAt > now + FINAL_MATCH_AHEAD_MS) continue;
      if (entry.price > row.price) continue;
      const gap = Math.abs(entry.endsAt - now);
      if (gap < bestGap) {
        best = key;
        bestGap = gap;
      }
    }
    return best;
  }

  // Index of the newest "late" sale for this type and qty, seen within 15 minutes, at a different price.
  function findRecentLate(sales, row, now) {
    let found = -1;
    sales.forEach((s, i) => {
      const matches =
        s.src === 'late' &&
        s.type === row.type &&
        s.qty === row.qty &&
        s.price !== row.price &&
        now - s.at <= LATE_REPLACE_MS;
      if (matches && (found === -1 || s.at > sales[found].at)) found = i;
    });
    return found;
  }

  function replaceLate(sales, index, row) {
    return sales.map((s, i) =>
      i === index ? { ...s, price: row.price, unit: unitOf(row), bids: row.bids, src: 'final' } : s,
    );
  }

  function hasRecentSale(sales, row, now) {
    return sales.some(
      (s) =>
        s.type === row.type &&
        s.qty === row.qty &&
        s.price === row.price &&
        s.bids === row.bids &&
        now - s.at <= ROW_DEDUPE_MS,
    );
  }

  function settleFinished(state, row, now) {
    const sig = `${row.type}|${row.qty}|${row.price}|${row.bids}`;
    if (state.settled.some((e) => e.sig === sig && now - e.at <= SETTLED_WINDOW_MS)) return state;
    const seen = { ...state, settled: [...state.settled, { sig, at: now }] };
    const match = findFinalMatch(seen.live, row, now);
    if (match) {
      // The game can flip a row to Finished before our computed end time; never date a sale in the future.
      const sale = saleOf(row, Math.min(seen.live[match].endsAt, now), 'final');
      return { ...seen, live: withoutKey(seen.live, match), sales: [...seen.sales, sale] };
    }
    const late = findRecentLate(seen.sales, row, now);
    if (late !== -1) return { ...seen, sales: replaceLate(seen.sales, late, row) };
    if (hasRecentSale(seen.sales, row, now)) return seen;
    return { ...seen, sales: [...seen.sales, saleOf(row, now, 'row')] };
  }

  function applyListRows(state, rows, now, used) {
    return rows.reduce(
      (s, row) => (row.finished ? settleFinished(s, row, now) : upsertLive(s, row, now, used)),
      state,
    );
  }

  function expireLive(state, now) {
    const expired = Object.keys(state.live).filter(
      (key) => state.live[key].endsAt < now - EXPIRY_GRACE_MS,
    );
    if (expired.length === 0) return state;
    const gone = new Set(expired);
    const late = [];
    for (const key of expired) {
      const entry = state.live[key];
      if (entry.lastAt >= entry.endsAt - EXPIRY_GRACE_MS) late.push(saleOf(entry, entry.endsAt, 'late'));
    }
    return {
      ...state,
      live: filterEntries(state.live, (key) => !gone.has(key)),
      sales: [...state.sales, ...late],
    };
  }

  function applySupply(state, groups, now) {
    return groups.reduce((s, group) => {
      const recent = s.supply.some((x) => x.type === group.type && now - x.at < SUPPLY_DEDUPE_MS);
      if (recent) return s;
      const snapshot = { type: group.type, count: group.count, nextPrice: group.nextPrice, at: now };
      return { ...s, supply: [...s.supply, snapshot] };
    }, state);
  }

  function applySold(state, rows) {
    return rows.reduce((s, row) => {
      if (row.at == null) return s;
      const key = `${row.type}|${row.qty}|${row.at}`;
      const entry = { type: row.type, name: row.name, qty: row.qty, bids: row.bids, payout: row.payout, at: row.at };
      return { ...s, sold: { ...s.sold, [key]: entry } };
    }, state);
  }

  function pruneSales(sales, now) {
    const counts = new Map();
    let aged = false;
    for (const sale of sales) {
      if (now - sale.at > SALES_MAX_AGE_MS) aged = true;
      counts.set(sale.type, (counts.get(sale.type) || 0) + 1);
    }
    const overCap = [...counts.values()].some((n) => n > SALES_PER_TYPE);
    if (!aged && !overCap) return sales;
    const fresh = sales.filter((s) => now - s.at <= SALES_MAX_AGE_MS);
    const byType = new Map();
    for (const sale of fresh) {
      if (!byType.has(sale.type)) byType.set(sale.type, []);
      byType.get(sale.type).push(sale);
    }
    const kept = new Set();
    for (const group of byType.values()) {
      const within = group.length > SALES_PER_TYPE ? keepNewest(group, SALES_PER_TYPE, 'at') : group;
      for (const sale of within) kept.add(sale);
    }
    return fresh.filter((s) => kept.has(s));
  }

  function pruneSupply(supply, now) {
    const aged = supply.some((x) => now - x.at > SUPPLY_MAX_AGE_MS);
    if (!aged && supply.length <= SUPPLY_MAX) return supply;
    return keepNewest(supply.filter((x) => now - x.at <= SUPPLY_MAX_AGE_MS), SUPPLY_MAX, 'at');
  }

  function pruneLive(live) {
    const keys = Object.keys(live);
    if (keys.length <= LIVE_MAX) return live;
    const kept = new Set(keys.sort((a, b) => live[b].lastAt - live[a].lastAt).slice(0, LIVE_MAX));
    return filterEntries(live, (key) => kept.has(key));
  }

  function pruneSold(sold, now) {
    const keys = Object.keys(sold);
    const aged = keys.some((key) => now - sold[key].at > SOLD_MAX_AGE_MS);
    if (!aged && keys.length <= SOLD_MAX) return sold;
    const fresh = keys
      .filter((key) => now - sold[key].at <= SOLD_MAX_AGE_MS)
      .sort((a, b) => sold[b].at - sold[a].at)
      .slice(0, SOLD_MAX);
    const kept = new Set(fresh);
    return filterEntries(sold, (key) => kept.has(key));
  }

  function pruneSettled(settled, now) {
    const aged = settled.some((e) => now - e.at > SETTLED_WINDOW_MS);
    if (!aged && settled.length <= SETTLED_MAX) return settled;
    return keepNewest(settled.filter((e) => now - e.at <= SETTLED_WINDOW_MS), SETTLED_MAX, 'at');
  }

  function prune(state, now) {
    return {
      ...state,
      sales: pruneSales(state.sales, now),
      supply: pruneSupply(state.supply, now),
      live: pruneLive(state.live),
      mine: storeMine().pruneMine(state.mine, now),
      sold: pruneSold(state.sold, now),
      settled: pruneSettled(state.settled, now),
    };
  }

  function ingest(state, page, now) {
    const p = normalizePage(page);
    const used = { live: new Set(), mine: new Set() };
    const steps = [
      (s) => withNames(s, p),
      (s) => withView(s, p, now),
      (s) => applyListRows(s, p.list, now, used.live),
      (s) => expireLive(s, now),
      (s) => applySupply(s, p.groups, now),
      (s) => storeMine().applyMine(s, p, now, used.mine),
      (s) => applySold(s, p.sold),
    ];
    return prune(steps.reduce((s, step) => step(s), normalize(state)), now);
  }

  globalThis.TravianQoLAuctionStore = { empty, ingest, prune };
})();
