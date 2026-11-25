const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { themeStyle, buttonColor, varsStyle, iconButtonImg } = require('./helpers/nightmode-styles.cjs');

const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'travian_night_mode', 'content.js'), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(stored = {}, { bodyTheme = null, failGet = false, head = '' } = {}) {
  const dom = new JSDOM(`<html><head>${head}</head><body></body></html>`, { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
  const w = dom.window, doc = w.document, changeListeners = [], warnings = [];
  if (bodyTheme) doc.body.setAttribute('data-theme', bodyTheme);
  w.console.warn = (...a) => warnings.push(a);
  w.chrome = {
    storage: {
      local: { get: async defaults => { if (failGet) throw new Error('storage unavailable'); return { ...defaults, ...stored }; } },
      onChanged: { addListener: fn => changeListeners.push(fn) },
    },
    runtime: { onMessage: { addListener() {} } },
  };
  vm.runInContext(script, dom.getInternalVMContext());
  const change = (changes) => changeListeners.forEach(fn => fn(changes, 'local'));
  return { w, doc, change, warnings, close: () => w.close() };
}

test("switching off restores the game's own theme instead of forcing light", async () => {
  const h = harness({}, { bodyTheme: 'night' });
  try {
    await tick();
    h.change({ nightMode: { newValue: false } });
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    assert.equal(themeStyle(h.doc), null);
  } finally { h.close(); }
});

test('a replaced <body> is still kept on the night theme', async () => {
  const h = harness();
  try {
    await tick();
    const fresh = h.doc.createElement('body');
    fresh.setAttribute('data-theme', 'default');
    h.doc.body.replaceWith(fresh);
    await tick();
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
  } finally { h.close(); }
});

test('a toggle saved from another tab applies without a popup message', async () => {
  const h = harness();
  try {
    await tick();
    assert.ok(themeStyle(h.doc));
    h.change({ nightMode: { newValue: false } });
    assert.equal(themeStyle(h.doc), null);
    h.change({ nightMode: { newValue: true } });
    assert.ok(themeStyle(h.doc));
  } finally { h.close(); }
});

test('switching the artwork on and off leaves the existing dark styles active', async () => {
  const h = harness({}, { bodyTheme: 'default' });
  try {
    await tick();
    const style = themeStyle(h.doc);
    assert.ok(style);
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    h.change({ nightAssets: { newValue: false } });
    assert.equal(h.doc.body.getAttribute('data-theme'), 'default');
    assert.equal(themeStyle(h.doc), style);
    h.change({ nightAssets: { newValue: true } });
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    assert.equal(themeStyle(h.doc), style);
  } finally { h.close(); }
});

test('loads daytime artwork and restores the original game theme when Dark Mode is disabled', async () => {
  const h = harness({ nightAssets: false }, { bodyTheme: 'night' });
  try {
    await tick();
    assert.ok(themeStyle(h.doc));
    assert.equal(h.doc.body.getAttribute('data-theme'), 'default');
    h.change({ nightMode: { newValue: false } });
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    h.change({ nightAssets: { newValue: true } });
    assert.equal(themeStyle(h.doc), null);
  } finally { h.close(); }
});

test('an invalid stored button color keeps the native buttons', async () => {
  const h = harness({ purpleButtonColor: 'not-a-color' });
  try {
    await tick();
    assert.equal(buttonColor(h.doc), '');
    h.change({ purpleButtonColor: { newValue: '#7b1fa2' } });
    assert.equal(buttonColor(h.doc), '#7b1fa2');
  } finally { h.close(); }
});

test('a failed settings read is logged and falls back to the default', async () => {
  const h = harness({}, { failGet: true });
  try {
    await tick(); await tick();
    assert.ok(themeStyle(h.doc));
    assert.ok(h.warnings.some(a => /could not read settings/.test(String(a[0]))));
  } finally { h.close(); }
});

const GPACK = 'https://cdn.legends.travian.com/gpack/507.2/';

test('the icon button image follows the game gpack URL unchanged', async () => {
  const h = harness({}, { head: `<link rel="stylesheet" href="${GPACK}main.css">` });
  try {
    await tick();
    assert.equal(iconButtonImg(h.doc), `url("${GPACK}img_ltr/legacy/components/button/buttonSmall.png")`);
  } finally { h.close(); }
});

test('without a gpack tag the icon button image variable is not set', async () => {
  const h = harness();
  try {
    await tick();
    assert.ok(varsStyle(h.doc));
    assert.equal(iconButtonImg(h.doc), '');
  } finally { h.close(); }
});

test("a load with the theme switched off leaves the game's own theme alone", async () => {
  const h = harness({ nightMode: false }, { bodyTheme: 'night' });
  try {
    await tick();
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    assert.equal(themeStyle(h.doc), null);
  } finally { h.close(); }
});
