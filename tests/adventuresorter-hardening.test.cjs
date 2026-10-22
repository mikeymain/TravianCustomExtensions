const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

// The standalone Adventure Sorter was folded into TravianQoL's adventure-sort feature.
const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'adventure-sort', 'index.js'), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
const row = d => `<tr><td class="distance">${d}</td></tr>`;

function load(body) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/hero/adventures', runScripts: 'outside-only' });
  const features = [];
  dom.window.TravianQoL = { register: feature => features.push(feature) };
  vm.runInContext(script, dom.getInternalVMContext());
  features[0].init();
  const order = () => [...dom.window.document.querySelectorAll('tbody tr')].map(r => r.textContent);
  return { doc: dom.window.document, order, close: () => dom.window.close() };
}

test('rows rendered after the table appears are still sorted', async () => {
  const h = load('<table class="adventureList"><tbody></tbody></table>');
  try {
    h.doc.querySelector('tbody').insertAdjacentHTML('beforeend', row('9') + row('3') + row('5'));
    await wait(20);
    assert.deepEqual(h.order(), ['3', '5', '9']);
  } finally { h.close(); }
});

test('comma decimal distances sort by value', () => {
  const h = load(`<table class="adventureList"><tbody>${row('9,8') + row('9,2') + row('12,5')}</tbody></table>`);
  try {
    assert.deepEqual(h.order(), ['9,2', '9,8', '12,5']);
  } finally { h.close(); }
});

test('a non-adventure footer row stays below the sorted rows', () => {
  const h = load(`<table class="adventureList"><tbody>${row('7') + row('2')}<tr><td>footer</td></tr></tbody></table>`);
  try {
    assert.deepEqual(h.order(), ['2', '7', 'footer']);
  } finally { h.close(); }
});
