const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'inactiveOpenerV3', 'inactivesearch_content.js'), 'utf8');
const server = 'ts50.x5.europe.travian.com';

const row = (x, y, vid, done = false) => `<tr class="tribe-1${done ? ' hide-farm' : ''}"><td class="coords"><small>(${x}|${y})</small></td>
  <td class="actions"><button type="button" class="add-to-farmlist${done ? ' hidden' : ''}" data-vid="${vid}">Add to farmlist</button></td></tr>`;
const page = (rows, next) => `<html><head><meta name="csrf-token" content="tok123"></head><body><div id="inactive-search">
  <table class="table-inactives" data-sid="848"><tbody>${rows}</tbody></table>
  ${next ? `<a class="btn btn-pagination" href="${next}"><svg data-lucide="chevron-right"></svg></a>` : ''}</div></body></html>`;

function harness({ page1, pages = {}, farmlist = () => ({ status: 200, body: { status: 'ok' } }) }) {
  const dom = new JSDOM(page1, { url: `https://www.inactivesearch.com/inactives/${server}`, runScripts: 'outside-only' });
  const w = dom.window, sent = [], posts = [], store = {};
  w.setTimeout = (fn, ms) => setTimeout(fn, (ms || 0) / 50);
  w.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (opts.method === 'POST') {
      posts.push({ url: u, sid: opts.body.get('sid'), token: opts.headers['X-CSRF-TOKEN'] });
      const r = farmlist(u);
      return { ok: r.status < 400, status: r.status, json: async () => r.body };
    }
    const key = Object.keys(pages).find(k => u.endsWith(k));
    return { ok: true, status: 200, text: async () => pages[key] };
  };
  w.chrome = {
    storage: { local: { get: async () => ({}), set: async o => Object.assign(store, o) } },
    runtime: { sendMessage: m => { sent.push(JSON.parse(JSON.stringify(m))); }, onMessage: { addListener() {} } },
  };
  vm.runInContext(script, dom.getInternalVMContext());
  const status = () => w.document.getElementById('is-automator-status').textContent;
  const start = () => [...w.document.querySelectorAll('#is-automator-panel button')].find(b => b.textContent === 'Start All Pages').click();
  return { w, sent, posts, status, start, close: () => w.close() };
}
const settle = () => new Promise(r => setTimeout(r, 300));

test('adds every unlisted village from all pages to the farmlist, then opens the tabs', async () => {
  const h = harness({
    page1: page(row(1, 2, '101') + row(3, 4, '102', true), '?c=0|0&page=2'),
    pages: { 'page=2': page(row(5, 6, '103')) },
  });
  try {
    h.start();
    await settle();
    assert.deepEqual(h.posts.map(p => p.url), [
      'https://www.inactivesearch.com/user/farmlists/add-village/101',
      'https://www.inactivesearch.com/user/farmlists/add-village/103',
    ]);
    assert.ok(h.posts.every(p => p.sid === '848' && p.token === 'tok123'));
    const btn = h.w.document.querySelector('[data-vid="101"]');
    assert.ok(btn.classList.contains('hidden') && btn.closest('tr').classList.contains('hide-farm'));
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].type, 'START_QUEUE');
    assert.equal(h.sent[0].urls.length, 3);
  } finally { h.close(); }
});

test('stops and shows the site message when a village is rejected', async () => {
  const h = harness({
    page1: page(row(1, 2, '101') + row(3, 4, '102')),
    farmlist: () => ({ status: 200, body: { status: 'error', message: '<b>Farmlist is full</b>' } }),
  });
  try {
    h.start();
    await settle();
    assert.equal(h.sent.length, 0);
    assert.match(h.status(), /Farmlist is full/);
  } finally { h.close(); }
});

test('asks to sign in when the page has no Add to farmlist buttons', async () => {
  const h = harness({ page1: page('<tr><td class="coords">(1|2)</td></tr>') });
  try {
    h.start();
    await settle();
    assert.equal(h.posts.length, 0);
    assert.equal(h.sent.length, 0);
    assert.match(h.status(), /signed in/);
  } finally { h.close(); }
});

test('opens the tabs without posting when every village is already on the farmlist', async () => {
  const h = harness({ page1: page(row(1, 2, '101', true)) });
  try {
    h.start();
    await settle();
    assert.equal(h.posts.length, 0);
    assert.equal(h.sent[0].type, 'START_QUEUE');
  } finally { h.close(); }
});

test('finds the list-plus button by its icon when it lacks the add-to-farmlist class', async () => {
  const iconRow = (x, y, vid) => `<tr data-vid="${vid}"><td class="coords">(${x}|${y})</td>
    <td class="actions"><div class="has-tooltip"><svg data-lucide="list-plus" class="lucide lucide-list-plus"></svg></div></td></tr>`;
  const h = harness({ page1: page(iconRow(1, 2, '201') + iconRow(3, 4, '202')) });
  try {
    h.start();
    await settle();
    assert.deepEqual(h.posts.map(p => p.url.split('/').pop()), ['201', '202']);
    assert.ok(h.w.document.querySelector('tr[data-vid="201"]').classList.contains('hide-farm'));
    assert.equal(h.sent[0].type, 'START_QUEUE');
  } finally { h.close(); }
});

test('retries a village when the site answers 503, then carries on', async () => {
  let calls = 0;
  const h = harness({
    page1: page(row(1, 2, '101') + row(3, 4, '102')),
    farmlist: () => (++calls === 1 ? { status: 503, body: {} } : { status: 200, body: { status: 'ok' } }),
  });
  try {
    h.start();
    await new Promise(r => setTimeout(r, 600));
    // Both go out in one batch; the busy one is retried after a pause.
    assert.deepEqual(h.posts.map(p => p.url.split('/').pop()), ['101', '102', '101']);
    assert.equal(h.sent[0].type, 'START_QUEUE');
  } finally { h.close(); }
});

test('sends villages in parallel batches and shrinks the batch when the site is busy', async () => {
  const vids = Array.from({ length: 12 }, (_, i) => String(300 + i));
  let busyOnce = true;
  const h = harness({
    page1: page(vids.map((v, i) => row(i, i, v)).join('')),
    farmlist: (u) => (busyOnce && u.endsWith('/306') ? ((busyOnce = false), { status: 503, body: {} }) : { status: 200, body: { status: 'ok' } }),
  });
  try {
    h.start();
    await new Promise(r => setTimeout(r, 600));
    const sent = h.posts.map(p => p.url.split('/').pop());
    // Batches of 4 then 5 (growing); 306 is busy, so it leads the next, halved batch.
    assert.deepEqual(sent.slice(0, 9), vids.slice(0, 9));
    assert.equal(sent[9], '306');
    assert.deepEqual([...new Set(sent)].sort(), vids);
    assert.equal(h.sent[0].type, 'START_QUEUE');
    assert.equal(h.sent[0].urls.length, 12);
  } finally { h.close(); }
});
