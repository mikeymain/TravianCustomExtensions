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

test('Pull ÷4 is offered only when the saved remain is a shortfall', () => {
  const surplus = marketplace({ amounts: [500, 0, 0, 0], village: null, remain: 300 });
  const short = marketplace({ amounts: [500, 0, 0, 0], village: null, remain: -300 });
  try {
    surplus.w.NPC.HeroPageObserver._showNeededIndicator();
    short.w.NPC.HeroPageObserver._showNeededIndicator();
    const has = h => [...h.doc.querySelectorAll('button')].some(b => b.textContent.includes('Pull ÷4'));
    assert.equal(has(surplus), false);
    assert.equal(has(short), true);
  } finally { surplus.close(); short.close(); }
});

const npcDialog = `<div id="npcWrap"><table id="npc"><tr>
  ${[0, 1, 2, 3].map(i => `<td class="all" id="org${i}">1000</td><td><input name="desired${i}" value="0"></td><td id="diff${i}">${i === 0 ? '+200' : '0'}</td>`).join('')}
  </tr></table><span id="remain">-200</span></div>`;
const stored = h => JSON.parse(h.w.localStorage.getItem('_t4na'));

test('opening an NPC dialog does not replace saved needed amounts', async () => {
  const h = harness(stockBar, `${origin}/build.php?id=30`, w =>
    w.localStorage.setItem('_t4na', JSON.stringify({ timestamp: Date.now(), amounts: [7, 7, 7, 7], remain: -28, source: 'troop' })));
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', npcDialog);
    await wait(100);
    assert.deepEqual(stored(h).amounts, [7, 7, 7, 7]);
    // Script-dispatched edits keep amounts sent with "Send to Indicator".
    h.doc.querySelector('input[name="desired0"]').dispatchEvent(new h.w.Event('keyup'));
    assert.deepEqual(stored(h).amounts, [7, 7, 7, 7]);
  } finally { h.close(); }
});

test('an all-zero NPC dialog reading never overwrites saved amounts', () => {
  const h = harness(npcDialog.replace('+200', '0'), `${origin}/build.php?id=30`, w =>
    w.localStorage.setItem('_t4na', JSON.stringify({ timestamp: Date.now(), amounts: [7, 0, 0, 0], remain: -7, source: 'npc' })));
  try {
    h.w.NPC.PullDialogObserver.updateNeededAmounts();
    assert.deepEqual(stored(h).amounts, [7, 0, 0, 0]);
  } finally { h.close(); }
});

test('Send to Indicator saves the troop shortfall as the NPC remain', async () => {
  const viewData = `<script>window.x = { viewData: {"bootstrapData":{"buildings":[{"validTribes":[]},{"validTribes":[1,2,3]}]}} };</script>`;
  const h = harness(`${viewData}${stockBar}<div class="action troop troopt1"><i class="unit u21"></i><button class="exchange">NPC</button></div>`, `${origin}/build.php?id=30`);
  try {
    await wait(20);
    h.doc.querySelector('.troop button.exchange').click();
    h.doc.body.insertAdjacentHTML('beforeend', npcDialog);
    await wait(400);
    const count = h.doc.querySelector('#_r-build-count');
    count.value = '10';
    count.dispatchEvent(new h.w.Event('input', { bubbles: true }));
    await wait(50);
    h.doc.querySelector('#_r-send-indicator').click();
    const saved = stored(h);
    const cost = h.w.NPC.UIManager._troop.cost;
    assert.equal(saved.source, 'troop');
    // Stock bar is 100/200/300/400.
    assert.equal(saved.remain, 1000 - cost.reduce((s, c) => s + c * 10, 0));
    assert.ok(saved.remain < 0);
  } finally { h.close(); }
});
