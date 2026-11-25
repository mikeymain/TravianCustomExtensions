const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const src = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'TravianRankTracker', 'raid-income-display.js'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3_600_000;

const page = `
<div id="stockBar">
  <div class="warehouse"><div class="capacity"><div class="value">&#x202d;1,200&#x202c;</div></div>
    <a class="stockBarButton resource1"><div id="l1" class="value">&#x202d;800&#x202c;</div></a></div>
  <div class="granary"><div class="capacity"><div class="value">&#x202d;1,000&#x202c;</div></div>
    <a class="stockBarButton resource4"><div id="l4" class="value">&#x202d;400&#x202c;</div></a></div>
</div>
<table id="production"><tbody>
  <tr><td class="res">Lumber:</td><td class="num">&#x202d;174&#x202c;</td></tr>
  <tr><td class="res">Clay:</td><td class="num">&#x202d;156&#x202c;</td></tr>
  <tr><td class="res">Iron:</td><td class="num">&#x202d;144&#x202c;</td></tr>
  <tr><td class="res">Crop:</td><td class="num">&#x202d;176&#x202c;</td></tr>
</tbody></table>`;

function load(urlPath) {
  const dom = new JSDOM(`<html><body>${page}</body></html>`, { url: `https://ts30.x3.europe.travian.com${urlPath}`, runScripts: 'outside-only' });
  const ctx = dom.getInternalVMContext();
  vm.runInContext(`${src};globalThis.RTD = RankTrackerRaidDisplay;`, ctx);
  return { w: dom.window, doc: dom.window.document, RTD: dom.window.RTD };
}

function openTooltip(h, buttonClass, html) {
  h.doc.body.insertAdjacentHTML('beforeend', `<div id="tippy-9"><div class="tippy-content">${html}</div></div>`);
  h.doc.querySelector(`.stockBarButton.${buttonClass}`).setAttribute('aria-describedby', 'tippy-9');
}

const fresh = { perHour: 200, updatedAt: Date.now() - HOUR };

test('stale, missing or zero raid income changes nothing', () => {
  const h = load('/resources');
  assert.equal(h.RTD.shareFor(null), 0);
  assert.equal(h.RTD.shareFor({ perHour: 0, updatedAt: Date.now() }), 0);
  assert.equal(h.RTD.shareFor({ perHour: 200, updatedAt: Date.now() - 25 * HOUR }), 0);
  h.RTD.start({ perHour: 200, updatedAt: Date.now() - 25 * HOUR }, h.doc);
  assert.equal(h.doc.querySelector('#production td.num').textContent.replace(/\D/g, ''), '174');
  h.w.close();
});

test('production table adds a quarter of raid income to each resource', () => {
  const h = load('/resources');
  h.RTD.start(fresh, h.doc);
  const values = [...h.doc.querySelectorAll('#production td.num')].map((td) => td.textContent);
  assert.deepEqual(values, ['224', '206', '194', '226']);
  assert.equal(h.doc.querySelectorAll('#production [title], [data-rt-field-prod], [data-rt-raid-net]').length, 0, 'no extension markers on game nodes');
  h.RTD.applyToProductionTable(h.doc, 50);
  assert.equal(h.doc.querySelector('#production td.num').textContent, '224', 'not added twice');
  h.w.close();
});

test('production table is left alone on other pages', () => {
  const h = load('/village');
  h.RTD.start(fresh, h.doc);
  assert.equal(h.doc.querySelector('#production td.num').textContent.replace(/\D/g, ''), '174');
  h.w.close();
});

test('stock-bar tooltip shows raid-adjusted production and a shorter full-in time', async () => {
  const h = load('/village');
  h.RTD.start(fresh, h.doc);
  // 174/h fills 400 space in 2:17:56 (8276 s); with 224/h it takes 6429 s.
  openTooltip(h, 'resource1', '<div class="title">Lumber</div><div class="text">Production: &#x202d;174&#x202c;<br>Full in: 2:17:56<br>Click for more information</div>');
  await wait(10);
  const text = h.doc.querySelector('#tippy-9 .text').textContent;
  assert.match(text, /Production: 224/);
  assert.match(text, /Full in: 1:47:09/);
  h.doc.querySelector('#tippy-9 .text').insertAdjacentHTML('beforeend', '<span class="tqol-full-at"> (at 18:00)</span>');
  await wait(10);
  assert.match(h.doc.querySelector('#tippy-9 .text').textContent, /Production: 224/, 'not added twice');
  h.w.close();
});

test('a crop deficit that raids cover turns into a full-in time', async () => {
  const h = load('/village');
  h.RTD.start(fresh, h.doc);
  openTooltip(h, 'resource4', '<div class="title">Crop</div><div class="text">Production: &#x2212;20<br>Empty in: 20:00:00</div>');
  await wait(10);
  const text = h.doc.querySelector('#tippy-9 .text').textContent;
  assert.match(text, /Production: 30/);
  // (1000 - 400) / 30 per hour = 20 h
  assert.match(text, /Full in: 20:00:00/);
  assert.doesNotMatch(text, /Empty in/);
  h.w.close();
});

test('a crop deficit raids only shrink empties more slowly', async () => {
  const h = load('/village');
  h.RTD.start({ perHour: 40, updatedAt: Date.now() }, h.doc);
  openTooltip(h, 'resource4', '<div class="title">Crop</div><div class="text">Production: &#x2212;20<br>Empty in: 20:00:00</div>');
  await wait(10);
  const text = h.doc.querySelector('#tippy-9 .text').textContent;
  assert.match(text, /Production: -10/);
  assert.match(text, /Empty in: 40:00:00/);
  h.w.close();
});
