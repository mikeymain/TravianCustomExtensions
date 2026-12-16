const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

// The NPC calculator is the TravianQoL "npc-calculator" feature.
const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const isolated = ['lib/registry.js', ...manifest.content_scripts[0].js.filter(f => f.startsWith('features/npc-calculator/'))];
const origin = 'https://ts1.x1.europe.travian.com';
const wait = ms => new Promise(r => setTimeout(r, ms));
const stockBar = [1, 2, 3, 4].map(i => `<span id="l${i}">${i * 100}</span>`).join('');

function harness(body, url, before = () => {}) {
  const navigations = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => { if (/navigation/i.test(e.message)) navigations.push(e); });
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url, runScripts: 'outside-only', virtualConsole });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  before(w);
  const ctx = dom.getInternalVMContext();
  for (const f of isolated) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  w.TravianQoL.features.find(f => f.id === 'npc-calculator').init();
  return { w, doc: w.document, navigations, close: () => w.close() };
}

test('the marketplace shows no Resources Needed panel', async () => {
  const h = harness(stockBar + '<div class="gid17"></div>', `${origin}/build.php?gid=17&t=5`, w => {
    w.chrome = { storage: { local: { get: async () => ({ _t4na: { timestamp: Date.now(), amounts: [500, 0, 0, 0], remain: -300 } }), remove: async () => {}, set: async () => {} } }, runtime: {} };
  });
  try {
    await wait(50);
    assert.equal(h.doc.body.textContent.includes('Resources Needed'), false);
    assert.equal(h.w.NPC.HeroPageObserver, undefined);
  } finally { h.close(); }
});

test('after a transfer the helper returns only to a page on the same game server', async () => {
  assert.equal(await runTransfer('https://evil.example/phish'), 0);
  assert.equal(await runTransfer(undefined), 0);
  assert.equal(await runTransfer(`${origin}/build.php?gid=17&t=5`), 1);
});

test('tribe detection ignores SVG elements instead of throwing', () => {
  const h = harness('<svg class="icon upgrade"></svg><i class="unit u21"></i>', `${origin}/dorf1.php`);
  try {
    assert.equal(h.w.NPC.TribeDetector.detect(), 'gauls');
  } finally { h.close(); }
});

test('a pull intent older than 30 seconds is not executed', () => {
  const h = harness('', `${origin}/hero/inventory`, w => {
    w.localStorage.setItem('_t4ap', JSON.stringify({ timestamp: Date.now() - 60_000, amounts: [5, 0, 0, 0], mode: 'exact', status: 'pending' }));
  });
  try {
    assert.equal(h.w.NPC.HeroPuller._load(), null);
    h.w.localStorage.setItem('_t4ap', JSON.stringify({ timestamp: Date.now() - 5_000, amounts: [5, 0, 0, 0], status: 'pending' }));
    assert.ok(h.w.NPC.HeroPuller._load());
  } finally { h.close(); }
});

