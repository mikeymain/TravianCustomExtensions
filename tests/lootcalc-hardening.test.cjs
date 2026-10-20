const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'LootCalc');
const wait = ms => new Promise(r => setTimeout(r, ms));

function content(url = 'https://ts1.x1.europe.travian.com/report?id=1') {
  const dom = new JSDOM('<html><body></body></html>', { url, runScripts: 'outside-only' });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, set(v) { this.textContent = v; } });
  const sets = [];
  w.chrome = {
    storage: { local: { get: async () => ({}), set: async items => { sets.push(items); } } },
    runtime: { onMessage: { addListener: () => {} } },
  };
  const ctx = dom.getInternalVMContext();
  vm.runInContext(fs.readFileSync(path.join(dir, 'content.js'), 'utf8'), ctx);
  return { w, doc: w.document, sets, run: code => vm.runInContext(code, ctx), close: () => w.close() };
}

test('an immediate settings save is not overwritten by an older pending one', async () => {
  const h = content();
  try {
    await wait(20);
    h.run('createOverlay("1000")');
    const offX = h.doc.getElementById('tlw-off-x');
    offX.value = '7';
    offX.dispatchEvent(new h.w.Event('input'));
    const auto = h.doc.getElementById('tlw-auto-chk');
    auto.checked = false;
    auto.dispatchEvent(new h.w.Event('change'));
    await wait(400);
    const key = h.run('StorageKeys.autoEnabled()');
    const last = h.sets.filter(s => key in s).at(-1);
    assert.equal(last[key], false);
    assert.equal(last[h.run('StorageKeys.offsetX()')], 7);
  } finally { h.close(); }
});

test('report tooltips get no unit count while "Show on Reports" is off', async () => {
  const h = content();
  try {
    await wait(20);
    h.run('isAutoEnabled = false; autoUnitName = "Legionnaire"; autoUnitCap = 50;');
    h.doc.body.innerHTML = '<div id="tip" style="visibility: visible"><div class="tippy-content"><img class="carry"> 1200</div></div>';
    h.run('injectTippyUnitCount(document.getElementById("tip"))');
    assert.equal(h.doc.querySelector('.tlw-tip-line'), null);
    h.run('isAutoEnabled = true; injectTippyUnitCount(document.getElementById("tip"))');
    assert.ok(h.doc.querySelector('.tlw-tip-line'), 'shown when enabled');
  } finally { h.close(); }
});

test('switching to a unit with the same capacity redraws the badges', async () => {
  const h = content();
  try {
    await wait(20);
    h.run('createOverlay("1000"); autoUnitName = "Legionnaire"; autoUnitCap = 50; var __refreshes = 0; refreshAllBadges = () => { __refreshes++; };');
    const select = h.doc.getElementById('tlw-auto-unit');
    select.innerHTML = '<option>Legionnaire</option><option>Imperian</option>';
    select.value = 'Imperian';
    select.dispatchEvent(new h.w.Event('change'));
    assert.equal(h.run('autoUnitName'), 'Imperian');
    assert.ok(h.run('__refreshes') > 0);
  } finally { h.close(); }
});

test('the context menu handles tabs without the calculator', async () => {
  const listeners = {};
  const rejections = [];
  const onRejection = e => rejections.push(e);
  process.on('unhandledRejection', onRejection);
  const context = vm.createContext({ console: { log: () => {} },
    chrome: {
      runtime: { onInstalled: { addListener: () => {} } },
      contextMenus: { create: () => {}, onClicked: { addListener: fn => { listeners.menu = fn; } } },
      action: { onClicked: { addListener: () => {} } },
      tabs: { sendMessage: () => Promise.reject(new Error('Receiving end does not exist')) },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), context);
  try {
    assert.doesNotThrow(() => listeners.menu({ menuItemId: 'calc-troops', selectionText: '1' }, undefined));
    listeners.menu({ menuItemId: 'calc-troops', selectionText: '1' }, { id: 3 });
    await wait(20);
    assert.equal(rejections.length, 0);
  } finally { process.off('unhandledRejection', onRejection); }
});

test('net resources use the lost-resources row on a non-English report', async () => {
  const h = content();
  try {
    await wait(20);
    const cell = v => `<td><div class="inlineIcon"><i class="resources_medium"></i><span class="value">${v}</span></div></td>`;
    h.doc.body.innerHTML = `<table class="combatStatistic"><tbody>
      <tr><th>Verluste</th><td>12</td><td>3</td></tr>
      <tr><th>Rohstoffe verloren</th>${cell('300')}${cell('50')}</tr></tbody></table>`;
    const lost = JSON.parse(JSON.stringify(h.run('extractLostResources(document.querySelector("tbody"))')));
    assert.deepEqual(lost, { attackerLost: 300, defenderLost: 50 });
  } finally { h.close(); }
});
