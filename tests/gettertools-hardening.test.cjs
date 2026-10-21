const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'gettertoolssearch');
const wait = ms => new Promise(r => setTimeout(r, ms));

function content(url, body = '') {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, set(v) { this.textContent = v; } });
  const sets = [];
  w.chrome = {
    storage: { local: { get: async () => ({}), set: async items => { sets.push(items); }, remove: async () => {} } },
    runtime: { sendMessage: async () => {}, onMessage: { addListener: () => {} } },
  };
  w.alert = () => {};
  const ctx = dom.getInternalVMContext();
  vm.runInContext(fs.readFileSync(path.join(dir, 'gettertools_content.js'), 'utf8'), ctx);
  return { w, run: code => vm.runInContext(code, ctx), sets, close: () => w.close() };
}

test('the server domain must be a Travian game host', () => {
  const ok = content('https://www.gettertools.com/ts1.x1.europe.travian.com/42-Search-inactives');
  const evil = content('https://www.gettertools.com/travian.evil.example/42-Search-inactives');
  const at = content('https://www.gettertools.com/travian@evil.example/42');
  const link = content('https://www.gettertools.com/x/42', '<a href="https://evil.example/travian.com/karte.php?x=1&y=2">x</a>');
  try {
    assert.equal(ok.run('getServerDomain()'), 'ts1.x1.europe.travian.com');
    assert.equal(evil.run('getServerDomain()'), null);
    assert.equal(at.run('getServerDomain()'), null);
    assert.equal(link.run('getServerDomain()'), null);
  } finally { [ok, evil, at, link].forEach(h => h.close()); }
});

test('a typed concurrency outside 1-15 is clamped before it is saved', async () => {
  const h = content('https://www.gettertools.com/ts1.x1.europe.travian.com/42');
  try {
    const conc = h.w.document.querySelector('#gt-automator-panel input[type="number"]');
    const start = [...h.w.document.querySelectorAll('button')].find(b => b.textContent === 'Start All Pages');
    conc.value = '-5';
    start.click();
    await wait(20);
    conc.value = '500';
    start.click();
    await wait(20);
    assert.deepEqual(h.sets.filter(s => 'settingConcurrency' in s).map(s => s.settingConcurrency), [1, 15]);
  } finally { h.close(); }
});

function background() {
  let resolveRestore;
  const listeners = [];
  const created = [];
  const context = vm.createContext({
    console, setTimeout, clearTimeout, Math, Date,
    chrome: {
      storage: { local: { get: () => new Promise(r => { resolveRestore = r; }), set: async () => {} } },
      runtime: { onMessage: { addListener: fn => listeners.push(fn) } },
      tabs: {
        create: async ({ url }) => { created.push(url); return { id: created.length }; },
        remove: async () => {}, sendMessage: async () => {}, onRemoved: { addListener: () => {} },
      },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), context);
  return { context, listeners, created, restore: data => resolveRestore(data), run: code => vm.runInContext(code, context) };
}

test('a stale stored queue does not overwrite a run started while it was loading', async () => {
  const b = background();
  b.listeners[0]({ type: 'START_QUEUE', urls: ['u1', 'u2', 'u3'], concurrency: 1 }, { tab: { id: 9 } });
  b.restore({ queueState: { tabQueue: [], totalVillages: 0, processedCount: 0, concurrency: 1 } });
  await wait(10);
  assert.equal(b.run('tabQueue.length'), 2);
  assert.equal(b.run('totalVillages'), 3);
});

test('the background clamps a message concurrency', () => {
  const b = background();
  b.listeners[0]({ type: 'START_QUEUE', urls: [], concurrency: -3 }, {});
  assert.equal(b.run('concurrencyLimit'), 1);
  b.listeners[0]({ type: 'START_QUEUE', urls: [], concurrency: 99 }, {});
  assert.equal(b.run('concurrencyLimit'), 15);
});

test('result filters are applied before a page is collected', async () => {
  const h = content('https://www.gettertools.com/ts1.x1.europe.travian.com/42', '<input id="gt-ext-alliance-mode"><table class="orangeTable"><tr><td>(1|2)</td></tr></table>');
  try {
    const order = [];
    h.run('filtersRestored = new Promise(r => { globalThis.__release = r; })');
    h.w.chrome.storage.local.get = async () => ({ collectionState: { isCollecting: true, collectedUrls: [], settings: {}, pageNum: 1 } });
    h.w.__order = order;
    h.run('applyResultFilters = () => __order.push("filter"); const __scrape = scrapeVillagesGlobal; scrapeVillagesGlobal = d => { __order.push("scrape"); return __scrape(d); };');
    const done = h.run('processCurrentPage()');
    await wait(10);
    assert.deepEqual(order, [], 'waits for saved filters');
    h.run('__release()');
    await done;
    assert.deepEqual(order.slice(0, 2), ['filter', 'scrape']);
  } finally { h.close(); }
});
