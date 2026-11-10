const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { root } = require('./helpers/travalarm-worker.cjs');

function page(html, url = 'https://ts1.x1.europe.travian.com/dorf1.php') {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const w = dom.window, messages = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  w.chrome = { runtime: { sendMessage: async m => { messages.push(m); } } };
  for (const file of ['state.js', 'helpers.js', 'scanners.js'])
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), dom.getInternalVMContext());
  const tag = w.eval('serverTag');
  return { w, messages, tag, close: () => w.close() };
}

function reconcile(p) {
  const result = p.w.scanBuildings('Home');
  if (result && result.matchedIds) p.w.handleQueueCleanup(result.matchedIds, 'Home');
  return result;
}

const deleted = p => p.messages.filter(m => m.type === 'DELETE_ALARM').map(m => m.id).sort();

function seed(p) {
  p.w.eval(`currentAlarms = [
    { id: 'main', name: 'Main Building lvl 5 (Home) ${p.tag}', scheduledTime: Date.now() + 3600000 },
    { id: 'wall', name: 'City Wall lvl 2 (Home) ${p.tag}', scheduledTime: Date.now() + 7200000 },
    { id: 'due', name: 'Granary lvl 3 (Home) ${p.tag}', scheduledTime: Date.now() + 3000 },
    { id: 'other', name: 'Barracks lvl 1 (Other) ${p.tag}', scheduledTime: Date.now() + 3600000 },
    { id: 'manual', name: '⭐ Queue Smithy | Home ${p.tag}', customType: 'manual', scheduledTime: Date.now() + 3600000 },
  ]`);
}

test('gold finish-now on dorf1 empties the queue and clears this village build alarms', () => {
  const p = page('<div id="resourceFieldContainer"></div>');
  try {
    seed(p);
    const result = reconcile(p);
    assert.equal(result.newBuildings.length, 0);
    assert.deepEqual(deleted(p), ['main', 'wall']);
  } finally { p.close(); }
});

test('empty queue on dorf2 clears build alarms too', () => {
  const p = page('<div id="villageContent"></div>', 'https://ts1.x1.europe.travian.com/dorf2.php');
  try { seed(p); reconcile(p); assert.deepEqual(deleted(p), ['main', 'wall']); }
  finally { p.close(); }
});

test('finishing one of two builds clears only the finished build alarm', () => {
  const p = page('<div id="resourceFieldContainer"></div><div class="buildingList"><ul>' +
    '<li>City Wall Level 2<span class="timer" value="7200"></span></li></ul></div>');
  try { seed(p); reconcile(p); assert.deepEqual(deleted(p), ['main']); }
  finally { p.close(); }
});

test('pages that never show the queue leave build alarms alone', () => {
  for (const [html, url] of [
    ['', 'https://ts1.x1.europe.travian.com/build.php?id=26'],
    ['', 'https://ts1.x1.europe.travian.com/dorf1.php'],
    ['<div id="villageContent"></div>', 'https://ts1.x1.europe.travian.com/karte.php'],
  ]) {
    const p = page(html, url);
    try { seed(p); assert.equal(reconcile(p), null); assert.deepEqual(deleted(p), []); }
    finally { p.close(); }
  }
});
