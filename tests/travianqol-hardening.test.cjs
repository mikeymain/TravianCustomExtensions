const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));

function harness(urlPath, body, stored = {}, { failGet = false } = {}) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url: `https://ts1.x1.europe.travian.com${urlPath}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, local = structuredClone(stored), sets = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
    if (failGet && [].concat(keys).includes('travianTasks')) return Promise.reject(new Error('storage unavailable'));
    const list = Array.isArray(keys) ? keys : [keys];
    const out = structuredClone(Object.fromEntries(list.filter(k => k in local).map(k => [k, local[k]])));
    return cb ? cb(out) : Promise.resolve(out);
  };
  w.chrome = {
    storage: {
      sync: { get: (k, cb) => cb({}) },
      local: { get, set: (o, cb) => { sets.push(structuredClone(o)); Object.assign(local, structuredClone(o)); cb?.(); return Promise.resolve(); } },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage() {} },
  };
  w.browser = w.chrome;
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, local, sets, close: () => w.close() };
}

async function addTask(h, text) {
  const shadow = h.w.document.getElementById('travian-todo-root').shadowRoot;
  shadow.getElementById('task-input').value = text;
  shadow.getElementById('add-btn').click();
  await wait(450); // past the 300 ms save debounce
}

test('to-do saves keep edits another tab made to other villages', async () => {
  const h = harness('/dorf1.php?newdid=1', '', { travianTasks: { 1: ['a'], 2: ['b'] } });
  try {
    await wait(100);
    h.local.travianTasks = { ...h.local.travianTasks, 2: ['b', 'from other tab'] };
    await addTask(h, 'new');
    assert.deepEqual(h.local.travianTasks[1], ['a', 'new']);
    assert.deepEqual(h.local.travianTasks[2], ['b', 'from other tab']);
  } finally { h.close(); }
});

test('a failed to-do load never overwrites the stored tasks', async () => {
  const h = harness('/dorf1.php?newdid=1', '', { travianTasks: { 1: ['keep'], 2: ['me'] } }, { failGet: true });
  try {
    await wait(100);
    await addTask(h, 'new');
    assert.ok(!h.sets.some(o => 'travianTasks' in o));
    assert.deepEqual(h.local.travianTasks, { 1: ['keep'], 2: ['me'] });
  } finally { h.close(); }
});

test('village coordinates keep a curly minus without the coordinate grid', async () => {
  const h = harness('/dorf2.php', '<div class="villageList"><div class="listEntry"><span class="name">Home</span> (−‭5‬|3)</div></div>');
  try {
    await wait(700);
    const write = h.sets.find(o => o['travianQoL.villages']);
    assert.deepEqual(JSON.parse(JSON.stringify(write['travianQoL.villages'].list)), [{ name: 'Home', x: -5, y: 3 }]);
  } finally { h.close(); }
});

test('village production totals subtract negative crop', async () => {
  const h = harness('/village/statistics/resources/production',
    '<table><tbody><tr><td>Home</td><td>100</td><td>100</td><td>100</td><td>−‭50‬</td></tr></tbody></table>');
  try {
    await wait(700);
    assert.equal(h.w.document.querySelector('._ov-t')?.textContent, (250).toLocaleString());
  } finally { h.close(); }
});

test('resource field production shows one signed hourly change and removes it when disabled', async () => {
  const h = harness('/slot?id=5', `
    <div id="build" class="gid2 level6">
      <table id="build_value">
        <tr class="currentLevel"><th>Current production:</th><td><span class="number">70</span> per hour</td></tr>
        <tr class="nextPossible"><th>Production at level 7:</th><td><span class="number">98</span> per hour</td></tr>
      </table>
    </div>`);
  try {
    const doc = h.w.document;
    const selector = '[data-tlw-production-change]';
    assert.equal(doc.querySelector(selector)?.cells[1].textContent, '+28 per hour');
    doc.querySelector('.nextPossible .number').firstChild.data = '1,098';
    await wait(225);
    assert.equal(doc.querySelectorAll(selector).length, 1);
    assert.equal(doc.querySelector(selector).cells[1].textContent, '+1,028 per hour');

    h.w.TravianQoL.features.find(feature => feature.id === 'upgrade-values').destroy();
    assert.equal(doc.querySelector(selector), null);
    assert.equal(doc.querySelector('.nextPossible .number').textContent, '1,098');
  } finally { h.close(); }
});

test('the background opens only Travian tabs requested by the extension', () => {
  const created = [], listeners = [], timers = [];
  const chrome = {
    runtime: { id: 'qol', onMessage: { addListener: fn => listeners.push(fn) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
    tabs: { create: o => created.push(o.url), sendMessage: async () => {} },
    contextMenus: { removeAll() {}, create() {}, onClicked: { addListener() {} } },
    storage: { sync: { get: (k, cb) => cb({}) } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), { chrome, URL, console, setTimeout: (fn, ms) => timers.push({ fn, ms }) });
  const urls = ['https://ts1.x1.europe.travian.com/karte.php?x=1&y=2', 'https://evil.example/', 'javascript:alert(1)', '/karte.php'];
  listeners.forEach(fn => fn({ action: 'qol_open_tabs', urls }, { id: 'someone-else' }));
  assert.deepEqual(created, []);
  listeners.forEach(fn => fn({ action: 'qol_open_tabs', urls }, { id: 'qol' }));
  assert.deepEqual(created, ['https://ts1.x1.europe.travian.com/karte.php?x=1&y=2']);
  created.length = 0;
  const targets = [1, 2, 3].map(x => 'https://ts1.x1.europe.travian.com/karte.php?x=' + x);
  listeners[0]({ action: 'qol_open_tabs', farmTargets: true, urls: targets }, { id: 'qol' });
  assert.deepEqual(created, targets.slice(0, 1));
  assert.deepEqual(timers.map(timer => timer.ms), [180, 360]);
  timers.forEach(timer => timer.fn());
  assert.deepEqual(created, targets);
});

test('the background forwards only its own valid farm starts to travAlarm', () => {
  const sent = [], listeners = [];
  const chrome = {
    runtime: { id: 'qol', onMessage: { addListener: fn => listeners.push(fn) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} },
      sendMessage: (id, msg) => { sent.push({ id, msg }); return Promise.resolve(); } },
    tabs: { create() {}, sendMessage: async () => {} },
    contextMenus: { removeAll() {}, create() {}, onClicked: { addListener() {} } },
    storage: { sync: { get: (k, cb) => cb({}) } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), { chrome, URL, console, setTimeout });
  const msg = { action: 'qol_farm_started', intervals: [600000, -1, 'x', 1e12], at: 123 };
  listeners.forEach(fn => fn(msg, { id: 'someone-else' }));
  assert.equal(sent.length, 0);
  listeners.forEach(fn => fn({ ...msg, at: 'now' }, { id: 'qol' }));
  assert.equal(sent.length, 0);
  listeners.forEach(fn => fn(msg, { id: 'qol' }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 'ebkjalailcfpfhddfnlapiadnllnncch');
  assert.equal(JSON.stringify(sent[0].msg), JSON.stringify({ type: 'FARM_LISTS_STARTED', intervals: [600000], at: 123 }));
});
