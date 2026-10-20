const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'automerchant');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const isolated = manifest.content_scripts.find(c => !c.world).js;
const origin = 'https://ts1.x1.europe.travian.com';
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
  return { w, doc: w.document, navigations, close: () => w.close() };
}

function marketplace(stored) {
  return harness(stockBar, `${origin}/build.php?gid=17&t=5`, w =>
    w.localStorage.setItem('_t4na', JSON.stringify({ timestamp: Date.now(), ...stored })));
}

test('the needed-resources indicator shows a stored village name and remain as text', () => {
  const h = marketplace({ amounts: [500, 0, 0, 0], village: { name: '<img id="inj1">' }, remain: '<b id="inj2">' });
  try {
    h.w.NPC.HeroPageObserver._showNeededIndicator();
    assert.equal(h.doc.querySelector('#inj1'), null);
    assert.equal(h.doc.querySelector('#inj2'), null);
    assert.match(h.doc.body.textContent, /for <img id="inj1"> \(0\)/);
  } finally { h.close(); }
});

test('indicator pulls ask the native dialog for stock plus the needed amounts', () => {
  const h = marketplace({ amounts: [500, 0, 50, 0], village: null, remain: -800 });
  try {
    const calls = [];
    h.w.NPC.HeroPuller.requestPull = (...args) => calls.push(args);
    h.w.NPC.HeroPageObserver._showNeededIndicator();
    const button = text => [...h.doc.querySelectorAll('button')].find(b => b.textContent.includes(text));
    button('Pull exact').click();
    button('Pull ÷4').click();
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
      [[500, 0, 50, 0], 'exact', null, { targetThreshold: [600, 200, 350, 400] }],
      [[200, 200, 200, 200], 'divided', null, { targetThreshold: [300, 400, 500, 600] }],
    ]);
  } finally { h.close(); }
});

async function runTransfer(returnUrl) {
  const h = harness('<form><input name="lumber"><input name="clay"><input name="iron"><input name="crop"><button>Transfer</button></form>',
    `${origin}/hero/inventory`);
  const P = h.w.NPC.HeroPuller;
  const form = h.doc.querySelector('form');
  Object.assign(P, {
    _waitFor: async fn => fn() || h.doc.body, _findResourceTile: () => h.doc.body,
    _readHeroStock: () => [null, null, null, null], _findTransferButton: () => form.querySelector('button'),
    _waitForReset: async () => true,
  });
  h.w.NPC.Utils.sleep = async () => {};
  h.w.NPC.Utils.setMultipleInputsAsync = async () => {};
  const timers = [];
  h.w.setTimeout = fn => timers.push(fn);
  await P._execute({ amounts: [10, 0, 0, 0], mode: 'exact', returnUrl, status: 'running' });
  timers.forEach(fn => fn());
  h.close();
  return h.navigations.length;
}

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
