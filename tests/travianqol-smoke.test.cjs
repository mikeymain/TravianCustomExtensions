const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));
const sidebar = `<div class="villageList"><div class="listEntry"><span class="name">Home</span>
  <span class="coordinatesGrid"><span class="coordinateX">(12</span><span class="coordinateY">-3)</span></span></div></div>`;

function harness(urlPath, body, stored = {}) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url: `https://ts1.x1.europe.travian.com${urlPath}`, runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, gets = [], sets = [], messages = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
    gets.push(keys);
    const list = Array.isArray(keys) ? keys : [keys];
    const out = Object.fromEntries(list.filter(k => k in local).map(k => [k, local[k]]));
    return cb ? cb(out) : Promise.resolve(out);
  };
  w.chrome = {
    storage: {
      sync: { get: (k, cb) => cb({}) },
      local: { get, set: (o, cb) => { sets.push(o); Object.assign(local, o); cb?.(); return Promise.resolve(); } },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage(message) { messages.push(message); } },
  };
  w.browser = w.chrome;
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, gets, sets, messages, close: () => w.close() };
}

test('a plain page does not load loot settings', async () => {
  const h = harness('/dorf2.php', sidebar);
  try {
    await wait(50);
    assert.ok(!h.gets.some(k => Array.isArray(k) && k.some(x => String(x).startsWith('tlw_'))), 'loot settings untouched');
  } finally { h.close(); }
});

test('village snapshot is written once, and not rewritten when unchanged', async () => {
  const h1 = harness('/dorf2.php', sidebar);
  await wait(700);
  const writes = h1.sets.filter(o => o['travianQoL.villages']);
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0]['travianQoL.villages'].list)), [{ name: 'Home', x: 12, y: -3 }]);
  const stored = { 'travianQoL.villages': writes[0]['travianQoL.villages'] };
  h1.close();
  const h2 = harness('/dorf2.php', sidebar, stored);
  try {
    await wait(700);
    assert.equal(h2.sets.filter(o => o['travianQoL.villages']).length, 0);
  } finally { h2.close(); }
});

test('skip-ads mutes and minimizes the in-page ad without seeking it', async () => {
  const h = harness('/dorf2.php', '');
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', '<div id="videoFeature"><div id="videoArea"><video></video></div></div>');
    const video = h.doc.querySelector('video');
    await wait(10);
    assert.equal(video.muted, true);
    Object.defineProperty(video, 'duration', { value: 30 });
    let t = 5;
    Object.defineProperty(video, 'currentTime', { get: () => t, set: v => { t = v; } });
    await wait(400);
    assert.equal(t, 5, 'in-page fallback player is not seeked');
    assert.ok(h.doc.getElementById('travianqol-skip-ads-minimize'), 'minimize style injected');
  } finally { h.close(); }
});

test('skip-ads opens game links in the game frame while the ad plays', async () => {
  const h = harness('/dorf2.php', '');
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', '<a id="l" href="/build.php?id=1">b</a><div id="videoFeature"><div id="videoArea"><video></video></div></div>');
    await wait(10);
    const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    h.doc.getElementById('l').dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, 'top-level navigation blocked');
    const frame = h.doc.getElementById('travianqol-skip-ads-frame');
    assert.ok(frame, 'game frame opened');
    assert.match(frame.src, /\/build\.php\?id=1$/);
  } finally { h.close(); }
});

test('skip-ads announces a finished ad, and a closed one', async () => {
  const h = harness('/dorf2.php', '');
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', '<div id="videoFeature"><div id="videoArea"><video></video></div></div>');
    const video = h.doc.querySelector('video');
    Object.defineProperty(video, 'duration', { value: 30 });
    Object.defineProperty(video, 'currentTime', { value: 30, writable: true });
    Object.defineProperty(video, 'ended', { value: true });
    await wait(10);
    video.dispatchEvent(new h.w.Event('ended'));
    assert.equal(h.doc.getElementById('travianqol-skip-ads-banner'), null, 'waits for the player to settle');
    await wait(2700);
    const banner = h.doc.getElementById('travianqol-skip-ads-banner');
    assert.equal(banner?.dataset.kind, 'done');
    assert.match(h.doc.title, /Ad done/);

    await wait(400);
    assert.equal(h.doc.getElementById('travianqol-skip-ads-banner')?.dataset.kind, 'done', 'lingering finished dialog keeps the notice');
    h.doc.getElementById('videoFeature').remove();
    h.doc.body.insertAdjacentHTML('beforeend', '<div id="videoFeature"><div id="videoArea"><video></video></div></div>');
    await wait(10);
    assert.equal(h.doc.getElementById('travianqol-skip-ads-banner'), null, 'new ad clears the notice');
    h.doc.getElementById('videoFeature').remove();
    await wait(400);
    assert.equal(h.doc.getElementById('travianqol-skip-ads-banner')?.dataset.kind, 'closed');
  } finally { h.close(); }
});

test('skip-ads queues a video ad clicked while another ad plays', async () => {
  const build = '<h1 class="titleInHeader">Woodcutter</h1><button id="vb" class="videoFeatureButton">Construct 25% faster</button>';
  const h = harness('/build.php?id=1', build);
  try {
    let started = 0;
    h.doc.getElementById('vb').addEventListener('click', () => { started++; });
    await wait(300);
    assert.equal(h.doc.querySelector('.travianqol-skip-ads-queue-btn'), null, 'no + Queue on build pages');
    h.doc.body.insertAdjacentHTML('beforeend', '<div id="videoFeature"><div id="videoArea"><video></video></div></div>');
    await wait(10);
    h.doc.getElementById('vb').click();
    assert.equal(started, 0, 'second ad not started');
    const write = h.sets.reverse().find(o => o['skipAds.queue.ts1.x1.europe.travian.com']);
    const q = write['skipAds.queue.ts1.x1.europe.travian.com'];
    assert.equal(q.length, 1);
    assert.equal(q[0].path, '/build.php?id=1');
    assert.equal(q[0].kind, 'build');
    assert.match(q[0].label, /Woodcutter/);
    assert.match(h.doc.getElementById('travianqol-skip-ads-queue')?.textContent || '', /Ad queue \(1\)/);
  } finally { h.close(); }
});

test('skip-ads queues a build ad clicked while the builder is busy', async () => {
  const build = '<h1 class="titleInHeader">Woodcutter</h1><button id="vb" class="videoFeatureButton disabled">Construct 25% faster</button>';
  const h = harness('/build.php?id=1', build);
  try {
    await wait(300);
    h.doc.getElementById('vb').click();
    const write = h.sets.reverse().find(o => o['skipAds.queue.ts1.x1.europe.travian.com']);
    assert.ok(write, 'queue written');
    const q = write['skipAds.queue.ts1.x1.europe.travian.com'];
    assert.equal(q.length, 1);
    assert.equal(q[0].kind, 'build');
  } finally { h.close(); }
});

test('skip-ads runs a ready queued ad in the corner runner frame', async () => {
  const item = { id: 'a', path: '/build.php?id=1', kind: 'build', key: '', label: 'Woodcutter', fails: 0 };
  const h = harness('/dorf1.php', '', { 'skipAds.queue.ts1.x1.europe.travian.com': [item] });
  try {
    const fetched = [];
    Object.defineProperty(h.doc, 'visibilityState', { value: 'visible' });
    h.w.fetch = async (u) => { fetched.push(u); return { text: async () => '<button class="videoFeatureButton">Construct 25% faster</button>' }; };
    await wait(1300);
    assert.deepEqual(fetched, ['/build.php?id=1']);
    const runner = h.doc.getElementById('travianqol-skip-ads-runner');
    assert.ok(runner, 'runner frame opened');
    assert.match(runner.src, /\/build\.php\?id=1$/);
    assert.equal(runner.getAttribute('scrolling'), 'no', 'no scrollbars in the preview');
  } finally { h.close(); }
});

test('skip-ads keeps a queued bonus box missing from the fetched HTML and checks it in the runner', async () => {
  const item = { id: 'a', path: '/hero/adventures', kind: 'bonus', key: 'adventureDuration', label: 'Reduce adventure duration', fails: 0 };
  const h = harness('/dorf1.php', '', { 'skipAds.queue.ts1.x1.europe.travian.com': [item] });
  try {
    Object.defineProperty(h.doc, 'visibilityState', { value: 'visible' });
    h.w.fetch = async () => ({ text: async () => '<div id="reactRoot"></div>' });
    await wait(1300);
    const runner = h.doc.getElementById('travianqol-skip-ads-runner');
    assert.ok(runner, 'runner frame opened instead of dropping the item');
    assert.match(runner.src, /\/hero\/adventures$/);
    assert.match(h.doc.getElementById('travianqol-skip-ads-queue')?.textContent || '', /Ad queue \(1\)/);
  } finally { h.close(); }
});

test('skip-ads keeps waiting on a queued ad that is not ready', async () => {
  const item = { id: 'a', path: '/build.php?id=1', kind: 'build', key: '', label: 'Woodcutter', fails: 0 };
  const h = harness('/dorf1.php', '', { 'skipAds.queue.ts1.x1.europe.travian.com': [item] });
  try {
    Object.defineProperty(h.doc, 'visibilityState', { value: 'visible' });
    const fetched = [];
    h.w.fetch = async (u) => (fetched.push(u), { text: async () => '<button class="videoFeatureButton disabled" disabled>Construct 25% faster</button>' });
    await wait(1300);
    assert.equal(fetched.length, 1, 'checked once');
    assert.equal(h.doc.getElementById('travianqol-skip-ads-runner'), null);
    assert.match(h.doc.getElementById('travianqol-skip-ads-queue')?.textContent || '', /Ad queue \(1\)/);
  } finally { h.close(); }
});

test('loot tooltip loads settings on demand and badges the unit count', async () => {
  const h = harness('/build.php?id=39&tt=99', '', { 'tlw_tribe_ts1.x1.europe.travian.com': 'Teutons', 'tlw_auto_unit_ts1.x1.europe.travian.com': 'Clubswinger' });
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', '<div data-tippy-root style="visibility: hidden"><div class="tippy-content"><img class="carry">600/1000</div></div>');
    const root = h.doc.querySelector('[data-tippy-root]');
    await wait(30);
    assert.equal(root.querySelector('.tlw-tip-line'), null, 'hidden tooltip untouched');
    root.style.visibility = 'visible';
    await wait(30);
    assert.match(root.querySelector('.tlw-tip-line')?.textContent || '', /10 Clubswinger/);
  } finally { h.close(); }
});

test('right-clicking a checked farm-list row opens only checked target links', async () => {
  const farmList = `<div class="buildRallyPointFarmList"><table class="slots"><tbody>
    <tr class="slot"><td><input type="checkbox" checked></td><td class="target"><a href="/karte.php?x=4&amp;y=5">A</a></td></tr>
    <tr class="slot"><td><input type="checkbox"></td><td class="target"><a href="/karte.php?x=6&amp;y=7">B</a></td></tr>
    <tr class="slot"><td><input type="checkbox" checked></td><td class="target"><a href="/karte.php?x=8&amp;y=9">C</a></td></tr>
  </tbody></table></div>`;
  const h = harness('/build.php?gid=16&tt=99', farmList);
  try {
    await wait(30);
    const firstRow = h.doc.querySelector('tr.slot');
    firstRow.dispatchEvent(new h.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 120 }));
    const action = h.doc.querySelector('[role="menuitem"]');
    assert.match(action?.textContent || '', /Open 2 selected targets in tabs/);
    action.click();
    assert.equal(h.messages.at(-1)?.action, 'qol_open_tabs');
    assert.deepEqual(Array.from(h.messages.at(-1)?.urls || []), [
      'https://ts1.x1.europe.travian.com/karte.php?x=4&y=5',
      'https://ts1.x1.europe.travian.com/karte.php?x=8&y=9',
    ]);
    const unselected = h.doc.querySelectorAll('tr.slot')[1];
    const contextMenuEvent = new h.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    unselected.dispatchEvent(contextMenuEvent);
    assert.equal(contextMenuEvent.defaultPrevented, false);
    assert.equal(h.doc.querySelector('[role="menu"]').hidden, true);
  } finally { h.close(); }
});
