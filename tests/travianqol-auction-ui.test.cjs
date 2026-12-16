// Auction house UI: panel, tabs, inline chips, storage merge and storage faults,
// run against the real fixture markup in jsdom. Feature files load in
// content-script order: registry, core, store, stats, persist, panel, index.
// fetch and XHR are stubbed to record any call.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const fixtures = require('./helpers/auction-fixtures.cjs');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const FILES = [
  'lib/registry.js',
  'features/auction-house/core.js',
  'features/auction-house/store-mine.js',
  'features/auction-house/store.js',
  'features/auction-house/stats.js',
  'features/auction-house/persist.js',
  'features/auction-house/panel.js',
  'features/auction-house/index.js',
];
const KEY = 'travianQoL.auctions';
const HOST = 'ts8.x1.europe.travian.com';
const BUY_URL = `https://${HOST}/auctions/buy`;
const OVERVIEW_URL = `https://${HOST}/auctions/overview`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// faults.get / faults.set: null | 'lastError' (callback runs with runtime.lastError set)
//                          | 'throw' (call throws, as after an extension reload)
function harness(url, body, { stored = {} } = {}) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  // jsdom reports a hidden document by default; a real auction tab is visible.
  Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => false });
  const local = { ...stored };
  const requests = [];
  const faults = { get: null, set: null, getCalls: 0 };
  const withError = (cb, args, fault) => {
    w.chrome.runtime.lastError = { message: `${fault} in test` };
    try {
      return cb?.(...args);
    } finally {
      w.chrome.runtime.lastError = undefined;
    }
  };
  const get = (keys, cb) => {
    faults.getCalls += 1;
    if (faults.get === 'throw') throw new Error('Extension context invalidated.');
    const list = Array.isArray(keys) ? keys : [keys];
    const out = Object.fromEntries(list.filter((k) => k in local).map((k) => [k, local[k]]));
    if (faults.get === 'lastError') return withError(cb, [out], 'get');
    return cb ? cb(out) : Promise.resolve(out);
  };
  const set = (o, cb) => {
    if (faults.set === 'throw') throw new Error('Extension context invalidated.');
    if (faults.set === 'lastError') return withError(cb, [], 'set');
    Object.assign(local, o);
    cb?.();
    return undefined;
  };
  w.chrome = {
    storage: {
      local: { get, set },
      sync: { get: (k, cb) => cb({}) },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage() {}, lastError: undefined },
  };
  w.browser = w.chrome;
  w.fetch = async (input) => { requests.push(String(input)); throw new Error('network blocked in test'); };
  w.XMLHttpRequest = class {
    constructor() { requests.push('xhr'); }
    open() {}
    send() {}
  };
  const errors = [];
  w.addEventListener('error', (event) => errors.push(event.message));
  const ctx = dom.getInternalVMContext();
  for (const file of FILES) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx, { filename: file });
  }
  const main = w.TravianQoL.features.find((f) => f.id === 'auction-house');
  const tabs = w.TravianQoL.features.filter((f) => f.id.startsWith('auction-house-'));
  // Main feature plus its per-tab toggles, as the loader would start them.
  const feature = {
    init() { main.init(); tabs.forEach((f) => f.init()); },
    destroy() { tabs.forEach((f) => f.destroy()); main.destroy(); },
  };
  return { w, doc: w.document, local, requests, faults, errors, feature, close: () => w.close() };
}

// A sale recorded by another game tab, already in storage.
const REMOTE_SALE = { type: 'item43', qty: 1, unit: 7000, price: 7000, bids: 12, at: Date.now() - 3600000, src: 'final' };

test('buy list: three tabs, Leading chip on the self row, per-unit chips, no network', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE);
  try {
    h.feature.init();
    await wait(600);
    assert.ok(h.doc.querySelector('.tqol-ah-panel'), 'panel exists');
    assert.equal(h.doc.querySelectorAll('.tqol-ah-panel .tqol-ah-tab').length, 3);

    const selfRow = Array.from(h.doc.querySelectorAll('.auctionListWrapper tbody tr'))
      .find((tr) => tr.querySelector('.highestBidderBadge.self'));
    assert.ok(selfRow, 'fixture has a self row');
    const selfChips = Array.from(selfRow.querySelectorAll('.tqol-ah-badge')).map((b) => b.textContent);
    assert.ok(selfChips.includes('Leading'), `self row chips: ${selfChips}`);

    const chips = Array.from(h.doc.querySelectorAll('.tqol-ah-badge')).map((b) => b.textContent);
    assert.ok(chips.includes('156/u'), 'Ointment 1556 for 10 shows its unit price');
    assert.ok(chips.includes('180/u'), 'Cage 900 for 5 shows its unit price');

    assert.equal(h.requests.length, 0, 'no fetch or XHR');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('destroy removes every auction-house node and saves the host entry', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE);
  try {
    h.feature.init();
    await wait(600);
    h.feature.destroy();
    assert.equal(h.doc.querySelectorAll('[class*="tqol-ah"]').length, 0, 'no own nodes left');
    assert.ok(h.local[KEY] && h.local[KEY][HOST], 'host entry written to chrome.storage.local');
  } finally {
    h.close();
  }
});

test('overview: My bids tab shows the totals and bid rows after selecting it', async () => {
  const h = harness(OVERVIEW_URL, fixtures.OVERVIEW_PAGE);
  try {
    h.feature.init();
    await wait(600);
    h.doc.querySelector('.tqol-ah-tab[data-tab="mine"]').click();
    const body = h.doc.querySelector('.tqol-ah-body');
    assert.ok(body, 'body exists');
    assert.match(body.textContent, /Won 1 · Lost 1/, 'totals line');
    assert.ok(body.querySelector('table'), 'bid table rendered');
    assert.ok(body.textContent.includes('Ointment'), 'bid rows listed');
    assert.ok(body.textContent.includes('Cage'), 'live bid rows listed');
    assert.equal(h.requests.length, 0, 'no fetch or XHR');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('save merges with a sale another tab wrote after this tab loaded', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE);
  try {
    h.feature.init();
    await wait(600); // first save: this tab's sales
    // Another tab writes its own sale and a view count for the host.
    h.local[KEY] = {
      ...h.local[KEY],
      [HOST]: {
        ...h.local[KEY][HOST],
        sales: [...h.local[KEY][HOST].sales, REMOTE_SALE],
        views: { '6-23': 4 },
        settled: [{ sig: 'remote-sig', at: Date.now() - 1000 }],
      },
    };
    // This tab gets a new finished row, which makes its state dirty.
    const finished = h.doc.querySelector('tr.finished').cloneNode(true);
    finished.querySelector('.valueWrapper > span').textContent = '3333';
    h.doc.querySelector('.auctionListWrapper tbody').appendChild(finished);
    await wait(600);
    h.feature.destroy(); // flushes the merge

    const saved = h.local[KEY][HOST];
    assert.ok(saved.sales.some((s) => s.type === 'item43' && s.price === 7000), 'other tab sale kept');
    assert.ok(saved.sales.some((s) => s.price === 3333), 'this tab sale kept');
    assert.ok(saved.views['6-23'] >= 4, 'other tab view count kept');
    assert.ok(saved.settled.some((e) => e.sig === 'remote-sig'), 'other tab settled entry kept');
  } finally {
    h.close();
  }
});

test('pagehide writes synchronously and keeps the stored host entry', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE, { stored: { [KEY]: { [HOST]: { v: 1, sales: [REMOTE_SALE] }, 'other.host': { v: 1 } } } });
  try {
    h.feature.init();
    await wait(600);
    h.w.dispatchEvent(new h.w.Event('pagehide'));
    assert.ok(h.local[KEY]['other.host'], 'other host entry untouched');
    assert.ok(h.local[KEY][HOST].sales.some((s) => s.price === 7000), 'stored sale kept on pagehide');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('storage read error: nothing is thrown, nothing is saved, the next run retries', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE);
  try {
    h.faults.get = 'lastError';
    h.feature.init();
    await wait(600);
    assert.equal(h.errors.length, 0, 'no uncaught error');
    assert.equal(h.local[KEY], undefined, 'nothing saved after the failed read');

    h.faults.get = null;
    h.doc.body.appendChild(h.doc.createElement('p')); // a mutation starts the next run
    await wait(600);
    assert.ok(h.local[KEY] && h.local[KEY][HOST], 'retry loaded and saved');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('extension context gone: observer stops quietly without an error', async () => {
  const h = harness(BUY_URL, fixtures.BUY_LIST_PAGE);
  try {
    h.faults.get = 'throw';
    h.feature.init();
    await wait(600);
    assert.equal(h.errors.length, 0, 'no uncaught error');
    const calls = h.faults.getCalls;
    h.doc.body.appendChild(h.doc.createElement('p'));
    await wait(600);
    assert.equal(h.faults.getCalls, calls, 'observer disconnected, no more storage reads');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('panel moves after the last game table when React keeps it at the top of #auctions', async () => {
  const h = harness(OVERVIEW_URL, fixtures.OVERVIEW_PAGE);
  try {
    h.feature.init();
    await wait(600);
    const root = h.doc.querySelector('#auctions');
    const panel = h.doc.querySelector('.tqol-ah-panel');
    root.prepend(panel);
    await wait(600);
    assert.equal(panel.previousElementSibling.className, 'soldListWrapper');
  } finally {
    h.feature.destroy();
    h.close();
  }
});

test('tab toggles: a switched-off tab is hidden, all off hides the panel', async () => {
  const h = harness(OVERVIEW_URL, fixtures.OVERVIEW_PAGE);
  try {
    h.feature.init();
    await wait(600);
    const tab = (id) => h.doc.querySelector(`.tqol-ah-tab[data-tab="${id}"]`);
    const mine = h.w.TravianQoL.features.find((f) => f.id === 'auction-house-mine');
    mine.destroy();
    assert.equal(tab('mine').style.display, 'none');
    assert.equal(tab('prices').style.display, '');
    for (const id of ['prices', 'activity']) h.w.TravianQoL.features.find((f) => f.id === `auction-house-${id}`).destroy();
    assert.equal(h.doc.querySelector('.tqol-ah-panel').style.display, 'none');
  } finally {
    h.close();
  }
});
