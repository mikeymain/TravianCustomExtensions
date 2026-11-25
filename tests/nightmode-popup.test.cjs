const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'travian_night_mode');
const html = fs.readFileSync(path.join(dir, 'popup.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
const script = fs.readFileSync(path.join(dir, 'popup.js'), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(stored = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, doc = w.document, saved = [], sent = [];
  const data = { ...stored };
  w.chrome = {
    storage: { local: {
      get: async defaults => ({ ...defaults, ...data }),
      set: async items => { saved.push(items); Object.assign(data, items); },
    } },
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async (id, message) => { sent.push(message); },
    },
  };
  vm.runInContext(script, dom.getInternalVMContext());
  return { w, doc, saved, sent, close: () => w.close() };
}

const swatches = doc => [...doc.querySelectorAll('#favRow .fav-swatch')];
const addButton = doc => doc.querySelector('#favRow .fav-add');

test('loads the stored toggle and seeds favorites on first run', async () => {
  const h = harness();
  try {
    await tick();
    assert.equal(h.doc.getElementById('toggleNight').checked, true);
    assert.deepEqual(swatches(h.doc).map(s => s.getAttribute('aria-label')), ['#7E31E4']);
    assert.ok(h.saved.some(s => Array.isArray(s.favoriteColors)));
  } finally { h.close(); }
});

test('toggling off saves and broadcasts the new state', async () => {
  const h = harness();
  try {
    await tick();
    const toggle = h.doc.getElementById('toggleNight');
    toggle.checked = false;
    toggle.dispatchEvent(new h.w.Event('change'));
    await tick();
    assert.ok(h.saved.some(s => s.nightMode === false));
    assert.ok(h.sent.some(m => m.nightMode === false));
  } finally { h.close(); }
});

test('nighttime artwork defaults on and saves independently of Dark Mode', async () => {
  const h = harness();
  try {
    await tick();
    const artwork = h.doc.getElementById('toggleNightAssets');
    assert.equal(artwork.checked, true);
    artwork.click();
    await tick();
    assert.ok(h.saved.some(s => s.nightAssets === false));
    assert.equal(h.doc.getElementById('toggleNight').checked, true);
  } finally { h.close(); }
});

test('loads the saved artwork setting and disables the control while Dark Mode is off', async () => {
  const h = harness({ nightMode: false, nightAssets: false });
  try {
    await tick();
    const artwork = h.doc.getElementById('toggleNightAssets');
    assert.equal(artwork.checked, false);
    assert.equal(artwork.disabled, true);
    h.doc.getElementById('toggleNight').click();
    assert.equal(artwork.disabled, false);
    assert.equal(artwork.checked, false);
  } finally { h.close(); }
});

test('reset stores the default sentinel and restores native buttons', async () => {
  const h = harness({ purpleButtonColor: '#123456' });
  try {
    await tick();
    h.doc.getElementById('resetColor').click();
    await tick();
    assert.ok(h.saved.some(s => s.purpleButtonColor === 'default'));
    assert.ok(h.sent.some(m => m.buttonColor === 'default'));
  } finally { h.close(); }
});

test('invalid stored favorites are dropped and the list caps at 12', async () => {
  const many = Array.from({ length: 12 }, (_, i) => `#0000${String(i).padStart(2, '0')}`);
  const h = harness({ favoriteColors: ['bad', ...many], purpleButtonColor: '#abcdef' });
  try {
    await tick();
    assert.equal(swatches(h.doc).length, 12);
    assert.equal(addButton(h.doc), null);
  } finally { h.close(); }
});

test('controls have accessible names', async () => {
  const h = harness();
  try {
    await tick();
    assert.equal(h.doc.getElementById('toggleNight').getAttribute('aria-label'), 'Dark Mode');
    assert.match(h.doc.getElementById('toggleNightAssets').labels[0].textContent, /Nighttime village and field art/);
    assert.equal(addButton(h.doc).getAttribute('aria-label'), 'Save current color');
    assert.equal(h.doc.documentElement.getAttribute('lang'), 'en');
  } finally { h.close(); }
});
