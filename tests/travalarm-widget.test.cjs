const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'travAlarm');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));

function harness(alarms) {
  const dom = new JSDOM('<html><body><div id="content"></div></body></html>', { url: 'https://ts1.x1.europe.travian.com/dorf2.php', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, changeListeners = [], sent = [];
  let requests = 0;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, set(v) { this.textContent = v; } });
  w.fetch = async () => ({ ok: false, status: 500, text: async () => '' });
  w.chrome = {
    runtime: {
      id: 'test-extension',
      sendMessage: async (m) => {
        sent.push(m);
        if (m.type === 'GET_ACTIVE_ALARMS') { requests++; return { alarms: alarms.map(a => ({ ...a })), soundCategories: {}, volume: 50 }; }
        return { ok: true };
      },
      onMessage: { addListener() {} },
      getURL: p => p,
    },
    storage: {
      local: { get: async d => (typeof d === 'object' && !Array.isArray(d) ? { ...d } : {}), set: async () => {} },
      onChanged: { addListener: fn => changeListeners.push(fn) },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return {
    w, doc: w.document, requests: () => requests, sent,
    tickAt: now => { w.Date.now = () => now; vm.runInContext('tick()', ctx); },
    change: keys => changeListeners.forEach(fn => fn(Object.fromEntries(keys.map(k => [k, { newValue: 1 }])), 'local')),
    close: () => w.close(),
  };
}

test('widget renders alarms, counts down each second and resyncs only on storage changes', async () => {
  const now = Date.now();
  const alarms = [
    { id: 'a', name: '🏗️ Main Building | Home [s1]', scheduledTime: now + 65_000, createdAt: now - 1000 },
    { id: 'b', name: '⭐ Custom | Home [s1]', scheduledTime: now - 1000, createdAt: now - 60_000 },
  ];
  const h = harness(alarms);
  try {
    await wait(100);
    const cards = h.doc.querySelectorAll('.tw-alarm');
    assert.equal(cards.length, 2);
    const timeA = h.doc.querySelector('.tw-alarm[data-uid="a"] .t');
    const doneB = h.doc.querySelector('.tw-alarm[data-uid="b"] .t');
    assert.match(timeA.textContent, /^1:0\d$/, 'countdown filled in on first render');
    assert.equal(doneB.textContent, 'DONE');
    await wait(1100);
    assert.match(timeA.textContent, /^1:0\d$|^0?1:0\d$/);
    assert.equal(doneB.textContent, 'DONE');
    assert.ok(h.doc.querySelector('.tw-alarm[data-uid="b"]').classList.contains('is-done'));
    assert.match(h.doc.querySelector('.tw-alarm[data-uid="a"] .tw-alarm-finish').textContent, /^\d\d:\d\d:\d\d$/);

    const before = h.requests();
    await wait(1000);
    assert.equal(h.requests(), before, 'no polling between changes');
    h.change(['_w4a']);
    h.change(['_w4a']);
    await wait(120);
    assert.equal(h.requests(), before + 1, 'one coalesced sync per change burst');
    h.change(['_tw_sections']);
    await wait(120);
    assert.equal(h.requests(), before + 1, 'unrelated keys do not sync');
  } finally { h.close(); }
});

test('a Farm List countdown shows the last second until its deadline', async () => {
  const due = Date.now() + 60_000;
  const h = harness([{ id: 'farm', name: 'Farm List | Home [s1]', customType: 'farmlist', scheduledTime: due }]);
  try {
    await wait(100);
    const card = h.doc.querySelector('.tw-alarm[data-uid="farm"]');
    h.tickAt(due - 1);
    assert.equal(card.querySelector('.t').textContent, '0:01');
    assert.equal(card.classList.contains('is-done'), false);
    h.tickAt(due);
    assert.equal(card.querySelector('.t').textContent, 'DONE');
  } finally { h.close(); }
});

test('training card updates its remaining units as the timer ticks', async () => {
  const due = Date.now() + 30_000;
  const h = harness([{
    id: 'training', name: '🎓 Stable (Home) [s1]', customType: 'training', scheduledTime: due,
    unitBatches: [{ count: 3, endOffset: 0, interval: 10_000 }],
  }]);
  try {
    await wait(100);
    const card = h.doc.querySelector('.tw-alarm[data-uid="training"]');
    const name = card.querySelector('.n');
    assert.equal(name.textContent.trim(), 'Stable 3 units remain');
    assert.match(card.querySelector('.tw-alarm-next').textContent, /^next unit 0:(09|10)$/);
    h.tickAt(due - 15_000);
    assert.equal(name.textContent.trim(), 'Stable 2 units remain');
    assert.equal(card.querySelector('.tw-alarm-next').textContent, 'next unit 0:05');
    h.tickAt(due - 10_000);
    assert.equal(card.querySelector('.t').textContent, '0:10');
    assert.equal(name.textContent.trim(), 'Stable 1 unit remains');
    h.tickAt(due);
    assert.equal(card.querySelector('.t').textContent, 'DONE');
    assert.equal(name.textContent.trim(), 'Stable 0 units remain');
  } finally { h.close(); }
});

test('a script-generated click or key on a Farm List card does not restart it', async () => {
  const due = Date.now() + 30_000;
  const h = harness([{
    id: 'farm', name: '30m | Home [s1]', customType: 'farmlist',
    scheduledTime: due, recurring: 30 * 60_000, createdAt: due - 30 * 60_000,
  }]);
  try {
    await wait(100);
    const content = h.doc.querySelector('.tw-alarm[data-uid="farm"] .tw-alarm-content');
    content.click();
    content.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true }));
    content.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(20);
    assert.deepEqual(h.sent.filter(m => m.type === 'EDIT_ALARM'), []);
  } finally { h.close(); }
});
