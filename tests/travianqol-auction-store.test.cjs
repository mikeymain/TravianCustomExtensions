const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const T0 = new Date(2026, 11, 7, 18, 0, 0).getTime();

const AUCTION_FILES = ['core.js', 'store-mine.js', 'store.js'];

function loadStore(files = AUCTION_FILES) {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const file of files) {
    const full = path.join(dir, 'features/auction-house', file);
    vm.runInContext(fs.readFileSync(full, 'utf8'), ctx, { filename: file });
  }
  return ctx.TravianQoLAuctionStore;
}

// Results come from a vm realm, so compare plain host-realm copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const KEY = (type, qty, endsAt) => `${type}|${qty}|${Math.round(endsAt / MIN)}`;
const viewKey = (at) => {
  const when = new Date(at);
  return `${when.getDay()}-${when.getHours()}`;
};

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

function listRow(o) {
  const qty = o.qty ?? 1;
  return {
    type: o.type ?? 'item106',
    name: o.name ?? 'Iron Sword',
    qty,
    price: o.price,
    unit: Math.round(o.price / qty),
    bids: o.bids ?? 0,
    bidder: o.bidder ?? null,
    finished: o.finished ?? false,
    endsAt: o.endsAt ?? null,
    nextBid: null,
    tier: 'tier1',
    slot: 'rightHand',
  };
}

function groupRow(o) {
  return {
    type: o.type ?? 'item200',
    name: o.name ?? 'Healing Potion',
    meta: '',
    count: o.count,
    nextEndsAt: null,
    nextPrice: o.nextPrice ?? 500,
    tier: null,
    slot: null,
  };
}

function soldRow(o) {
  return {
    type: o.type ?? 'item106',
    name: o.name ?? 'Iron Sword',
    qty: o.qty ?? 1,
    bids: o.bids ?? 0,
    payout: o.payout,
    at: o.at,
  };
}

function page(o = {}) {
  return {
    view: o.view === undefined ? 'buy-list' : o.view,
    list: o.list ?? [],
    groups: o.groups ?? [],
    mine: o.mine ?? [],
    sold: o.sold ?? [],
  };
}

test('empty() returns the documented empty state', () => {
  const S = loadStore();
  assert.deepEqual(plain(S.empty()), {
    v: 1,
    lastViewAt: 0,
    names: {},
    live: {},
    sales: [],
    supply: [],
    views: {},
    mine: {},
    sold: {},
    settled: [],
  });
});

test('names are recorded per type from every table', () => {
  const S = loadStore();
  const s = S.ingest(
    undefined,
    page({
      list: [listRow({ type: 'item106', name: 'Iron Sword', price: 100 })],
      groups: [groupRow({ type: 'item200', name: 'Healing Potion', count: 10 })],
      mine: [listRow({ type: 'item300', name: 'Gold Bar', price: 5, endsAt: T0 + 10 * MIN, bidder: 'other' })],
      sold: [soldRow({ type: 'item400', name: 'Wood', payout: 30, at: T0 - MIN })],
    }),
    T0,
  );
  assert.deepEqual(plain(s).names, {
    item106: 'Iron Sword',
    item200: 'Healing Potion',
    item300: 'Gold Bar',
    item400: 'Wood',
  });
});

test('views count once per minute and not on pages without a view', () => {
  const S = loadStore();
  const key = viewKey(T0);
  let s = S.ingest(undefined, page({ view: 'buy-list' }), T0);
  assert.equal(s.views[key], 1);
  s = S.ingest(s, page({ view: 'buy-list' }), T0 + 30 * 1000);
  assert.equal(s.views[key], 1);
  s = S.ingest(s, page({ view: null }), T0 + 2 * MIN);
  assert.equal(s.views[key], 1);
  s = S.ingest(s, page({ view: 'buy-list' }), T0 + 2 * MIN);
  assert.equal(s.views[key], 2);
});

test('live list rows upsert by auction key and reuse it within one minute', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 100, bids: 1, endsAt: END, bidder: 'other' })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 120, bids: 2, endsAt: END + MIN, bidder: 'self' })] }), T0 + MIN);
  let live = plain(s).live;
  assert.deepEqual(Object.keys(live), [KEY('item106', 1, END)]);
  assert.deepEqual(live[KEY('item106', 1, END)], {
    type: 'item106',
    qty: 1,
    price: 120,
    unit: 120,
    bids: 2,
    endsAt: END,
    firstAt: T0,
    lastAt: T0 + MIN,
    self: true,
  });
  s = S.ingest(s, page({ list: [listRow({ price: 130, bids: 3, endsAt: END - MIN })] }), T0 + 2 * MIN);
  live = plain(s).live;
  assert.deepEqual(Object.keys(live), [KEY('item106', 1, END)]);
  assert.equal(live[KEY('item106', 1, END)].price, 130);
  assert.equal(live[KEY('item106', 1, END)].firstAt, T0);
});

test('finished buy row matches the open live entry: final sale at its end, live entry removed', () => {
  const S = loadStore();
  const END = T0 + 5 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 90, endsAt: END })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 100, bids: 3, finished: true })] }), END + 30 * 1000);
  const out = plain(s);
  assert.deepEqual(out.live, {});
  assert.deepEqual(out.sales, [{ type: 'item106', qty: 1, unit: 100, price: 100, bids: 3, at: END, src: 'final' }]);
});

test('unmatched finished row becomes a row sale once; not duplicated within 30 minutes', () => {
  const S = loadStore();
  const row = listRow({ price: 200, bids: 4, finished: true });
  let s = S.ingest(undefined, page({ list: [row] }), T0);
  assert.deepEqual(plain(s).sales, [{ type: 'item106', qty: 1, unit: 200, price: 200, bids: 4, at: T0, src: 'row' }]);
  s = S.ingest(s, page({ list: [row] }), T0 + 5 * MIN);
  assert.equal(plain(s).sales.length, 1);
  s = S.ingest(s, page({ list: [row] }), T0 + 31 * MIN);
  assert.equal(plain(s).sales.length, 1, 'settled guard holds for 6 hours');
  s = S.ingest(s, page({ list: [row] }), T0 + 7 * 60 * MIN);
  assert.equal(plain(s).sales.length, 2);
});

test('live rows without an end time never settle or enter live', () => {
  const S = loadStore();
  const s = S.ingest(undefined, page({ list: [listRow({ price: 100, bids: 1, endsAt: null })] }), T0);
  assert.deepEqual(plain(s).live, {});
  assert.deepEqual(plain(s).sales, []);
});

test('a finished row replaces a recent late sale of different price instead of adding one', () => {
  const S = loadStore();
  const END = T0 + 5 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 50, endsAt: END })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 50, endsAt: END })] }), END - 30 * 1000);
  s = S.ingest(s, page({ view: null }), END + 5 * MIN);
  assert.equal(plain(s).sales[0].src, 'late');
  s = S.ingest(s, page({ list: [listRow({ price: 60, bids: 2, finished: true })] }), END + 6 * MIN);
  assert.deepEqual(plain(s).sales, [{ type: 'item106', qty: 1, unit: 60, price: 60, bids: 2, at: END, src: 'final' }]);
});

test('closest live entry within one minute is reused; ordinal keys separate same-call rows', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  let s = S.ingest(
    undefined,
    page({ list: [listRow({ price: 100, endsAt: END }), listRow({ price: 200, endsAt: END })] }),
    T0,
  );
  const first = KEY('item106', 1, END);
  assert.deepEqual(Object.keys(plain(s).live).sort(), [first, `${first}|2`].sort());
  s = S.ingest(s, page({ list: [listRow({ price: 210, endsAt: END + MIN })] }), T0 + MIN);
  const live = plain(s).live;
  assert.equal(live[`${first}|2`].price, 210, 'closest price (200) reused');
  assert.equal(live[first].price, 100);
});

test('expiry writes a late sale only when the entry was seen in its last 2 minutes', () => {
  const S = loadStore();
  const END = T0 + 5 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 50, endsAt: END })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 60, endsAt: END })] }), END - 30 * 1000);
  s = S.ingest(s, page({ view: null }), END + 5 * MIN);
  const out = plain(s);
  assert.deepEqual(out.live, {});
  assert.deepEqual(out.sales, [{ type: 'item106', qty: 1, unit: 60, price: 60, bids: 0, at: END, src: 'late' }]);
});

test('expiry without a recent sighting removes the entry and writes no sale', () => {
  const S = loadStore();
  const END = T0 + 5 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 50, endsAt: END })] }), T0);
  s = S.ingest(s, page({ view: null }), END + 5 * MIN);
  const out = plain(s);
  assert.deepEqual(out.live, {});
  assert.deepEqual(out.sales, []);
});

test('group snapshots are deduplicated within 10 minutes', () => {
  const S = loadStore();
  const row = groupRow({ count: 169, nextPrice: 500 });
  let s = S.ingest(undefined, page({ groups: [row] }), T0);
  assert.deepEqual(plain(s).supply, [{ type: 'item200', count: 169, nextPrice: 500, at: T0 }]);
  s = S.ingest(s, page({ groups: [row] }), T0 + 5 * MIN);
  assert.equal(plain(s).supply.length, 1);
  s = S.ingest(s, page({ groups: [row] }), T0 + 11 * MIN);
  assert.equal(plain(s).supply.length, 2);
});

test('your bid moves leading -> outbid -> lost, with history only on change', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  const K = KEY('item106', 1, END);
  let s = S.ingest(undefined, page({ view: 'overview', mine: [listRow({ price: 100, bids: 1, bidder: 'self', endsAt: END })] }), T0);
  assert.equal(plain(s).mine[K].state, 'leading');
  assert.equal(plain(s).mine[K].history.length, 1);

  s = S.ingest(s, page({ view: 'overview', mine: [listRow({ price: 100, bids: 1, bidder: 'self', endsAt: END })] }), T0 + MIN);
  assert.equal(plain(s).mine[K].history.length, 1, 'unchanged state and price adds no history');

  s = S.ingest(s, page({ view: 'overview', mine: [listRow({ price: 120, bids: 2, bidder: 'other', endsAt: END })] }), T0 + 2 * MIN);
  assert.equal(plain(s).mine[K].state, 'outbid');
  assert.equal(plain(s).mine[K].history.length, 2);

  s = S.ingest(s, page({ view: 'overview', mine: [listRow({ price: 120, bids: 2, bidder: 'other', finished: true })] }), END + 30 * 1000);
  const out = plain(s);
  assert.deepEqual(Object.keys(out.mine), [K]);
  assert.equal(out.mine[K].state, 'lost');
  assert.deepEqual(
    out.mine[K].history.map((h) => [h[1], h[2]]),
    [['leading', 100], ['outbid', 120], ['lost', 120]],
  );
});

test('finished self row matches the existing mine entry as won, stable across re-renders', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  const K = KEY('item106', 1, END);
  const won = listRow({ price: 100, bids: 1, bidder: 'self', finished: true });
  let s = S.ingest(undefined, page({ view: 'overview', mine: [listRow({ price: 100, bids: 1, bidder: 'self', endsAt: END })] }), T0);
  s = S.ingest(s, page({ view: 'overview', mine: [won] }), END + 30 * 1000);
  assert.deepEqual(Object.keys(plain(s).mine), [K]);
  assert.equal(plain(s).mine[K].state, 'won');
  s = S.ingest(s, page({ view: 'overview', mine: [won] }), END + MIN);
  assert.deepEqual(Object.keys(plain(s).mine), [K]);
});

test('your leading row on the buy list creates a mine entry; other bidders do not', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ name: 'Iron Sword', price: 100, bids: 1, bidder: 'self', endsAt: END })] }), T0);
  const mine = plain(s).mine;
  assert.deepEqual(Object.keys(mine), [KEY('item106', 1, END)]);
  assert.equal(mine[KEY('item106', 1, END)].state, 'leading');
  assert.equal(mine[KEY('item106', 1, END)].name, 'Iron Sword');

  s = S.ingest(undefined, page({ list: [listRow({ type: 'item200', price: 50, bidder: 'other', endsAt: END })] }), T0);
  assert.deepEqual(plain(s).mine, {});
});

test('sold rows upsert by their key', () => {
  const S = loadStore();
  const at = T0 - 5 * MIN;
  let s = S.ingest(undefined, page({ sold: [soldRow({ bids: 4, payout: 500, at })] }), T0);
  s = S.ingest(s, page({ sold: [soldRow({ bids: 4, payout: 520, at })] }), T0 + MIN);
  const sold = plain(s).sold;
  assert.deepEqual(Object.keys(sold), [KEY_SOLD('item106', 1, at)]);
  assert.deepEqual(sold[KEY_SOLD('item106', 1, at)], { type: 'item106', name: 'Iron Sword', qty: 1, bids: 4, payout: 520, at });
});

function KEY_SOLD(type, qty, at) {
  return `${type}|${qty}|${at}`;
}

test('prune drops sales older than 60 days and keeps the newest 300 per type', () => {
  const S = loadStore();
  const sales = [{ type: 'item2', qty: 1, unit: 1, price: 1, bids: 0, at: T0 - 61 * DAY, src: 'row' }];
  sales.push({ type: 'item2', qty: 1, unit: 1, price: 1, bids: 0, at: T0 - DAY, src: 'row' });
  for (let i = 0; i < 305; i++) {
    sales.push({ type: 'item106', qty: 1, unit: 1, price: 1, bids: 0, at: T0 - i * MIN, src: 'row' });
  }
  const out = plain(S.prune({ ...S.empty(), sales }, T0));
  const item2 = out.sales.filter((x) => x.type === 'item2');
  const item106 = out.sales.filter((x) => x.type === 'item106');
  assert.equal(item2.length, 1);
  assert.equal(item2[0].at, T0 - DAY);
  assert.equal(item106.length, 300);
  assert.ok(item106.some((x) => x.at === T0));
  assert.ok(!item106.some((x) => x.at === T0 - 304 * MIN));
});

test('prune applies supply, live, mine and sold limits', () => {
  const S = loadStore();
  const supply = [
    { type: 'item200', count: 1, nextPrice: 1, at: T0 - 31 * DAY },
    { type: 'item200', count: 2, nextPrice: 1, at: T0 - DAY },
  ];
  const live = {};
  for (let i = 0; i < 1501; i++) {
    live[`item1|1|${i}`] = { type: 'item1', qty: 1, price: 1, unit: 1, bids: 0, endsAt: T0, firstAt: T0, lastAt: i, self: false };
  }
  const mine = {
    oldDone: { type: 'item106', name: 'a', qty: 1, state: 'won', price: 1, endsAt: null, firstAt: T0, lastAt: T0 - 31 * DAY, history: [] },
    recentDone: { type: 'item106', name: 'a', qty: 1, state: 'lost', price: 1, endsAt: null, firstAt: T0, lastAt: T0 - DAY, history: [] },
    openOld: { type: 'item106', name: 'a', qty: 1, state: 'leading', price: 1, endsAt: T0 + MIN, firstAt: T0, lastAt: T0 - 40 * DAY, history: [] },
  };
  const sold = {
    [`item106|1|${T0 - 91 * DAY}`]: { type: 'item106', name: 'a', qty: 1, bids: 0, payout: 1, at: T0 - 91 * DAY },
    [`item106|1|${T0 - DAY}`]: { type: 'item106', name: 'a', qty: 1, bids: 0, payout: 1, at: T0 - DAY },
  };
  const out = plain(S.prune({ ...S.empty(), supply, live, mine, sold }, T0));
  assert.deepEqual(out.supply.map((x) => x.count), [2]);
  assert.equal(Object.keys(out.live).length, 1500);
  assert.ok(!('item1|1|0' in out.live), 'oldest lastAt dropped');
  assert.deepEqual(Object.keys(out.mine).sort(), ['openOld', 'recentDone']);
  assert.deepEqual(Object.keys(out.sold), [`item106|1|${T0 - DAY}`]);
});

test('ingest never mutates its inputs (deep-frozen state and page, strict mode)', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  const seeded = S.ingest(
    undefined,
    page({
      view: 'overview',
      list: [listRow({ price: 90, endsAt: END })],
      groups: [groupRow({ count: 3 })],
      mine: [listRow({ price: 90, bids: 1, bidder: 'self', endsAt: END })],
    }),
    T0,
  );
  const state = deepFreeze(plain(seeded));
  const before = JSON.stringify(state);
  const input = deepFreeze(
    plain(
      page({
        view: 'overview',
        list: [listRow({ price: 100, bids: 2, bidder: 'other', finished: true }), listRow({ price: 110, bids: 3, endsAt: END + 5 * MIN })],
        groups: [groupRow({ count: 4 })],
        mine: [listRow({ price: 100, bids: 1, bidder: 'other', finished: true })],
        sold: [soldRow({ bids: 2, payout: 300, at: T0 - MIN })],
      }),
    ),
  );
  const pageBefore = JSON.stringify(input);
  assert.doesNotThrow(() => S.ingest(state, input, T0 + 20 * MIN));
  assert.equal(JSON.stringify(state), before);
  assert.equal(JSON.stringify(input), pageBefore);
});

test('null state is treated as empty', () => {
  const S = loadStore();
  const a = plain(S.ingest(null, page({ view: null }), T0));
  const b = plain(S.ingest(undefined, page({ view: null }), T0));
  assert.deepEqual(a, b);
  assert.deepEqual(a.sales, []);
});

test('hidden pages do not count as views', () => {
  const S = loadStore();
  const s = S.ingest(undefined, { ...page({ view: 'buy-list' }), hidden: true }, T0);
  assert.deepEqual(plain(s).views, {});
});

test('without core.js no live key can be formed, so no live row is stored', () => {
  const S = loadStore(['store-mine.js', 'store.js']);
  const s = S.ingest(undefined, page({ list: [listRow({ price: 100, endsAt: T0 + 10 * MIN })] }), T0);
  assert.deepEqual(plain(s).live, {});
});

test('leading mine entry expires to unknown after its end plus an hour; outbid expires to lost', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  let s = S.ingest(undefined, page({ view: 'overview', mine: [listRow({ price: 100, bidder: 'self', endsAt: END })] }), T0);
  s = S.ingest(s, page({ view: 'overview', mine: [listRow({ type: 'item200', price: 50, bidder: 'other', endsAt: END })] }), T0);
  s = S.ingest(s, page({ view: null }), END + 2 * 60 * MIN);
  const mine = plain(s).mine;
  assert.equal(mine[KEY('item106', 1, END)].state, 'unknown');
  assert.equal(mine[KEY('item106', 1, END)].history.length, 2);
  assert.equal(mine[KEY('item200', 1, END)].state, 'lost', 'an outbid entry past its end expires to lost');
});

test('a finished self row after expiry settles the unknown entry as won when within a day', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  const K = KEY('item106', 1, END);
  let s = S.ingest(undefined, page({ view: 'overview', mine: [listRow({ price: 100, bidder: 'self', endsAt: END })] }), T0);
  s = S.ingest(s, page({ view: null }), END + 2 * 60 * MIN);
  s = S.ingest(s, page({ view: 'overview', mine: [listRow({ price: 100, bidder: 'self', finished: true })] }), END + 3 * 60 * MIN);
  assert.deepEqual(Object.keys(plain(s).mine), [K]);
  assert.equal(plain(s).mine[K].state, 'won');
});

test('a buy-list row bid by someone else downgrades your leading entry to outbid', () => {
  const S = loadStore();
  const END = T0 + 10 * MIN;
  const K = KEY('item106', 1, END);
  let s = S.ingest(undefined, page({ list: [listRow({ price: 100, bidder: 'self', endsAt: END })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 150, bids: 2, bidder: 'other', endsAt: END })] }), T0 + MIN);
  const mine = plain(s).mine;
  assert.equal(mine[K].state, 'outbid');
  assert.deepEqual(mine[K].history.map((h) => h[1]), ['leading', 'outbid']);
});

test('sold is capped at the newest 500', () => {
  const S = loadStore();
  const sold = {};
  for (let i = 0; i < 501; i++) {
    const at = T0 - i * MIN;
    sold[`item106|1|${at}`] = { type: 'item106', name: 'a', qty: 1, bids: 0, payout: 1, at };
  }
  const out = plain(S.prune({ ...S.empty(), sold }, T0));
  assert.equal(Object.keys(out.sold).length, 500);
  assert.ok(!(`item106|1|${T0 - 500 * MIN}` in out.sold), 'oldest dropped');
});

test('prune returns the same arrays when nothing is over a cap or past its age', () => {
  const S = loadStore();
  const sales = [{ type: 'item106', qty: 1, unit: 1, price: 1, bids: 0, at: T0, src: 'row' }];
  const out = S.prune({ ...S.empty(), sales }, T0);
  assert.equal(out.sales, sales);
});

test('settled entries older than 6 hours are dropped', () => {
  const S = loadStore();
  const settled = [
    { sig: 'old', at: T0 - 7 * 60 * MIN },
    { sig: 'recent', at: T0 - 60 * MIN },
  ];
  const out = plain(S.prune({ ...S.empty(), settled }, T0));
  assert.deepEqual(out.settled, [{ sig: 'recent', at: T0 - 60 * MIN }]);
});

test('identical finished "Your bids" rows stay separate entries across re-renders', () => {
  const S = loadStore();
  const lostRow = () => listRow({ type: 'item106', qty: 10, price: 4001, bids: 7, bidder: 'other', finished: true, endsAt: null });
  const p = page({ view: 'overview', mine: [lostRow(), lostRow(), lostRow(), lostRow()] });
  const now = Date.UTC(2026, 11, 8, 20, 0);
  const once = S.ingest(S.empty(), p, now);
  const twice = S.ingest(once, p, now + 60000);
  const lost = (st) => Object.values(st.mine).filter((m) => m.state === 'lost').length;
  assert.equal(lost(once), 4);
  assert.equal(lost(twice), 4);
});

test('a row the game marks Finished before our computed end is dated now, not in the future', () => {
  const S = loadStore();
  const END = T0 + 5 * MIN;
  let s = S.ingest(undefined, page({ list: [listRow({ price: 90, endsAt: END })] }), T0);
  s = S.ingest(s, page({ list: [listRow({ price: 100, bids: 3, finished: true })] }), END - 2000);
  assert.equal(plain(s).sales[0].at, END - 2000);
});
