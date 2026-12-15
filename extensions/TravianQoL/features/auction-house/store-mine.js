(function () {
  'use strict';

  const SECOND_MS = 1000;
  const MINUTE_MS = 60 * SECOND_MS;
  const HOUR_MS = 60 * MINUTE_MS;
  const DAY_MS = 24 * HOUR_MS;
  const KEY_WINDOW_MS = MINUTE_MS;
  const FINAL_MATCH_AHEAD_MS = 5 * SECOND_MS;
  const OPEN_EXPIRY_MS = HOUR_MS;
  const OPEN_LOOKBACK_MS = DAY_MS;
  const DONE_DEDUPE_MS = 30 * MINUTE_MS;
  const MINE_DONE_MAX_AGE_MS = 30 * DAY_MS;
  const MINE_DONE_MAX = 300;
  const HISTORY_CAP = 20;
  const OPEN_STATES = ['leading', 'outbid'];
  const CLOSABLE_STATES = ['leading', 'outbid', 'unknown'];
  const DONE_STATES = ['won', 'lost', 'unknown'];

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function filterEntries(obj, keep) {
    const out = {};
    for (const key of Object.keys(obj)) {
      if (keep(key, obj[key])) out[key] = obj[key];
    }
    return out;
  }

  // Base key comes from core.js only. Without it no live key can be formed.
  function keyOf(row) {
    const core = globalThis.TravianQoLAuction;
    return core && typeof core.auctionKey === 'function' ? core.auctionKey(row) : null;
  }

  // Live entry of the same type and qty whose end is within one minute, not yet claimed in this call,
  // and whose price is at most the row price. The closest price wins.
  function findExisting(map, row, used) {
    let best = null;
    let bestGap = Infinity;
    for (const key of Object.keys(map)) {
      const entry = map[key];
      if (used.has(key) || entry.type !== row.type || entry.qty !== row.qty || entry.endsAt == null) continue;
      if (Math.abs(entry.endsAt - row.endsAt) > KEY_WINDOW_MS || entry.price > row.price) continue;
      const gap = row.price - entry.price;
      if (gap < bestGap) {
        best = key;
        bestGap = gap;
      }
    }
    return best;
  }

  // Returns the key to use for a live row. A key already claimed in this call gets an ordinal suffix.
  function resolveKey(map, row, used) {
    const found = findExisting(map, row, used);
    if (found !== null) return found;
    const base = keyOf(row);
    if (base == null) return null;
    let key = base;
    let ordinal = 2;
    while (used.has(key) || hasOwn(map, key)) {
      key = `${base}|${ordinal}`;
      ordinal += 1;
    }
    return key;
  }

  function appendHistory(history, state, price, now) {
    return [...history, [now, state, price]].slice(-HISTORY_CAP);
  }

  function upsertMine(state, key, fields, now) {
    const prev = state.mine[key];
    const changed = !prev || prev.state !== fields.state || prev.price !== fields.price;
    const entry = {
      type: fields.type,
      name: fields.name,
      qty: fields.qty,
      state: fields.state,
      price: fields.price,
      endsAt: prev ? prev.endsAt : fields.endsAt,
      firstAt: prev ? prev.firstAt : now,
      lastAt: now,
      history: changed ? appendHistory(prev ? prev.history : [], fields.state, fields.price, now) : prev.history,
    };
    return { ...state, mine: { ...state.mine, [key]: entry } };
  }

  function mineFromLive(state, row, now, used) {
    if (row.endsAt == null) return state;
    const key = resolveKey(state.mine, row, used);
    if (key == null) return state;
    used.add(key);
    const fields = {
      type: row.type,
      name: row.name,
      qty: row.qty,
      state: row.bidder === 'self' ? 'leading' : 'outbid',
      price: row.price,
      endsAt: row.endsAt,
    };
    return upsertMine(state, key, fields, now);
  }

  // Your open bid on a buy list row that someone else now leads: leading -> outbid.
  function applyBuyListRow(state, row, now, used) {
    if (row.finished || row.endsAt == null) return state;
    if (row.bidder === 'self') return mineFromLive(state, row, now, used);
    const key = findExisting(state.mine, row, used);
    if (key === null || state.mine[key].state !== 'leading') return state;
    used.add(key);
    const entry = state.mine[key];
    const fields = { type: entry.type, name: entry.name, qty: entry.qty, state: 'outbid', price: row.price, endsAt: entry.endsAt };
    return upsertMine(state, key, fields, now);
  }

  // Open entries past their end by an hour: outbid -> lost, leading -> unknown.
  function expireOpen(mine, now) {
    const stale = Object.keys(mine).filter((key) => {
      const entry = mine[key];
      return OPEN_STATES.includes(entry.state) && entry.endsAt != null && entry.endsAt < now - OPEN_EXPIRY_MS;
    });
    if (stale.length === 0) return mine;
    const next = { ...mine };
    for (const key of stale) {
      const entry = mine[key];
      const state = entry.state === 'outbid' ? 'lost' : 'unknown';
      next[key] = { ...entry, state, lastAt: now, history: appendHistory(entry.history, state, entry.price, now) };
    }
    return next;
  }

  function findOpenMine(mine, row, now, used = new Set()) {
    let best = null;
    let bestGap = Infinity;
    for (const key of Object.keys(mine)) {
      if (used.has(key)) continue;
      const entry = mine[key];
      if (entry.type !== row.type || entry.qty !== row.qty) continue;
      if (!CLOSABLE_STATES.includes(entry.state) || entry.endsAt == null) continue;
      if (entry.endsAt > now + FINAL_MATCH_AHEAD_MS || entry.endsAt < now - OPEN_LOOKBACK_MS) continue;
      const gap = Math.abs(entry.endsAt - now);
      if (gap < bestGap) {
        best = key;
        bestGap = gap;
      }
    }
    return best;
  }

  function findRecentDoneMine(mine, row, outcome, now, used = new Set()) {
    const key = Object.keys(mine).find((k) => {
      const entry = mine[k];
      return (
        !used.has(k) &&
        entry.type === row.type &&
        entry.qty === row.qty &&
        entry.state === outcome &&
        entry.price === row.price &&
        now - entry.lastAt <= DONE_DEDUPE_MS
      );
    });
    return key || null;
  }

  // Identical finished rows (same item, qty, price, bids) are separate auctions:
  // `used` keeps one ingest from folding them into one entry.
  function mineFromFinished(state, row, now, used) {
    const outcome = row.bidder === 'self' ? 'won' : 'lost';
    const base = `${row.type}|${row.qty}|f${row.price}|${row.bids}`;
    let fallback = base;
    for (let n = 1; used.has(fallback); n += 1) fallback = `${base}|${n}`;
    const key =
      findOpenMine(state.mine, row, now, used) ||
      findRecentDoneMine(state.mine, row, outcome, now, used) ||
      fallback;
    used.add(key);
    const fields = {
      type: row.type,
      name: row.name,
      qty: row.qty,
      state: outcome,
      price: row.price,
      endsAt: null,
    };
    return upsertMine(state, key, fields, now);
  }

  function applyMine(state, page, now, used) {
    const expired = { ...state, mine: expireOpen(state.mine, now) };
    const fromOverview = page.mine.reduce(
      (s, row) => (row.finished ? mineFromFinished(s, row, now, used) : mineFromLive(s, row, now, used)),
      expired,
    );
    return page.list.reduce((s, row) => applyBuyListRow(s, row, now, used), fromOverview);
  }

  function isDone(entry) {
    return DONE_STATES.includes(entry.state);
  }

  function pruneMine(mine, now) {
    const done = Object.keys(mine).filter((key) => isDone(mine[key]));
    const needsTrim =
      done.length > MINE_DONE_MAX || done.some((key) => now - mine[key].lastAt > MINE_DONE_MAX_AGE_MS);
    if (!needsTrim) return mine;
    const fresh = done
      .filter((key) => now - mine[key].lastAt <= MINE_DONE_MAX_AGE_MS)
      .sort((a, b) => mine[b].lastAt - mine[a].lastAt)
      .slice(0, MINE_DONE_MAX);
    const kept = new Set(fresh);
    return filterEntries(mine, (key, entry) => !isDone(entry) || kept.has(key));
  }

  globalThis.TravianQoLAuctionStoreMine = { resolveKey, applyMine, pruneMine };
})();
