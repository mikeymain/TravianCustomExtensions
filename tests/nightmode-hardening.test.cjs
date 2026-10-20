const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'travian_night_mode', 'content.js'), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(stored = {}, { bodyTheme = null, failGet = false } = {}) {
  const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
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
    assert.equal(h.doc.getElementById('travian-night-mode'), null);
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
    assert.ok(h.doc.getElementById('travian-night-mode'));
    h.change({ nightMode: { newValue: false } });
    assert.equal(h.doc.getElementById('travian-night-mode'), null);
    h.change({ nightMode: { newValue: true } });
    assert.ok(h.doc.getElementById('travian-night-mode'));
  } finally { h.close(); }
});

test('an invalid stored button color keeps the native buttons', async () => {
  const h = harness({ purpleButtonColor: 'not-a-color' });
  try {
    await tick();
    assert.equal(h.doc.documentElement.style.getPropertyValue('--nm-btn-purple'), '');
    h.change({ purpleButtonColor: { newValue: '#7b1fa2' } });
    assert.equal(h.doc.documentElement.style.getPropertyValue('--nm-btn-purple'), '#7b1fa2');
  } finally { h.close(); }
});

test('a failed settings read is logged and falls back to the default', async () => {
  const h = harness({}, { failGet: true });
  try {
    await tick(); await tick();
    assert.ok(h.doc.getElementById('travian-night-mode'));
    assert.ok(h.warnings.some(a => /could not read settings/.test(String(a[0]))));
  } finally { h.close(); }
});
