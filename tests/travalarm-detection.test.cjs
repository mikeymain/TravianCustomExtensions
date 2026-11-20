const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const vm = require('node:vm');
const { root } = require('./helpers/travalarm-worker.cjs');
function harness(html = '') {
  const dom = new JSDOM(html, { url: 'https://s1.travian.com/dorf1.php', runScripts: 'outside-only' });
  const w = dom.window, messages = [], fetched = [];
  let now = Date.parse('2026-09-26T23:59:00Z');
  const OriginalDate = w.Date;
  w.Date = class extends OriginalDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  w.chrome = { runtime: { sendMessage: async m => { messages.push(m); } } };
  vm.runInContext(fs.readFileSync(path.join(root, 'state.js'), 'utf8'), dom.getInternalVMContext());
  vm.runInContext(fs.readFileSync(path.join(root, 'fetchers.js'), 'utf8'), dom.getInternalVMContext());
  w.eval('var __active = true; isPlayerActive = () => __active;');
  return { w, messages, fetched, now: () => now, advance(ms) { now += ms; },
    sidebarFetch() { w.__fetch = async id => { fetched.push(id); return []; }; w.eval('fetchAndParseRallyPoint = __fetch'); },
    async parse(html, ok = true) { w.fetch = async () => ({ ok, text: async () => html }); return w.fetchAndParseRallyPoint('42'); },
    close() { w.close(); } };
}
const row = (headline, seconds) => `<table><thead><tr><th class="troopHeadline">${headline}</th></tr></thead><tbody class="infos"><tr><td><span class="timer" value="${seconds}"></span></td></tr></tbody></table>`;
test('parser emits absolute impact and due time with scoped phases across midnight', async () => {
  const h = harness();
  try {
    const alarms = await h.parse(row('Enemy attacks Home', 120));
    assert.equal(alarms.length, 2);
    assert.ok(alarms.every(a => a.impactAt === h.now() + 120000 && a.attackScope.includes('42')));
    assert.equal(alarms.find(a => a.attackPhase === 'imminent').dueAt, h.now() + 100000);
  } finally { h.close(); }
});
test('detection inside 20 seconds emits a single detection cue', async () => {
  const h = harness();
  try { const alarms = await h.parse(row('Enemy attacks Home', 10)); assert.equal(alarms.length, 1); assert.equal(alarms[0].attackPhase, 'detected'); }
  finally { h.close(); }
});
test('failed HTTP response cannot produce alarms from an error page', async () => {
  const h = harness();
  try { assert.equal((await h.parse(row('Enemy attacks Home', 120), false)).length, 0); }
  finally { h.close(); }
});
test('incoming marker is not suppressed by unrelated hero or tooltip', () => {
  const h = harness('<div class="villageList"><li class="listEntry active" data-did="42"><span class="incomingTroops"><svg class="attack"></svg></span><span class="hero-icon"></span></li></div><div class="tippy-content">Adventure to oasis</div>');
  try { h.sidebarFetch(); h.w.scanForSidebarAttacksAndFetch(); assert.deepEqual(h.fetched, ['42']); }
  finally { h.close(); }
});
test('no rally fetch while the player is inactive', () => {
  const h = harness('<div class="villageList"><li class="listEntry active" data-did="42"><span class="incomingTroops"><svg class="attack"></svg></span></li></div>');
  try { h.sidebarFetch(); h.w.eval('__active = false'); h.w.scanForSidebarAttacksAndFetch(); assert.equal(h.fetched.length, 0); }
  finally { h.close(); }
});
test('outbound hero icon alone does not count as incoming', () => {
  const h = harness('<div class="villageList"><li class="listEntry" data-did="42"><span class="outgoingTroops"><svg class="attack"></svg></span><span class="hero-icon"></span></li></div>');
  try { h.sidebarFetch(); h.w.scanForSidebarAttacksAndFetch(); assert.equal(h.fetched.length, 0); }
  finally { h.close(); }
});
test('interleaved attackers still form bounded five-second waves', async () => {
  const h = harness();
  try {
    const alarms = await h.parse(row('A attacks Home', 120) + row('B attacks Home', 122) + row('A attacks Home', 124) + row('A attacks Home', 128));
    assert.equal(alarms.filter(a => a.attackPhase === 'detected').length, 3);
    assert.ok(alarms.some(a => a.name.includes('(wave ×2)')));
  } finally { h.close(); }
});
test('an attacked non-active village is never fetched (no village switch)', () => {
  const h = harness('<div class="villageList"><li class="listEntry active" data-did="1"></li><li class="listEntry" data-did="42"><span class="incomingTroops"><svg class="attack"></svg></span></li></div>');
  try { h.sidebarFetch(); h.w.scanForSidebarAttacksAndFetch(); assert.equal(h.fetched.length, 0); }
  finally { h.close(); }
});
test('rally point request never carries newdid', async () => {
  const h = harness();
  try {
    const urls = [];
    h.w.fetch = async u => { urls.push(String(u)); return { ok: true, text: async () => '' }; };
    await h.w.fetchAndParseRallyPoint('42');
    assert.equal(urls.length, 1);
    assert.ok(!/newdid/.test(urls[0]));
  } finally { h.close(); }
});
test('fetchers source sends no newdid request', () => {
  const src = fs.readFileSync(path.join(root, 'fetchers.js'), 'utf8');
  assert.ok(!/fetch\([^)]*newdid|sendBeacon|newdid=\$\{/.test(src));
});
