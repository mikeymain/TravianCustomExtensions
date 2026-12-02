const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { themeStyle, buttonStyle, buttonColor } = require('./helpers/nightmode-styles.cjs');

const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'travian_night_mode', 'content.js'), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(stored = {}) {
  const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, doc = w.document, listeners = [];
  doc.body.remove(); // document_start: <body> not parsed yet
  w.chrome = {
    storage: { local: { get: async defaults => ({ ...defaults, ...stored }) } },
    runtime: { onMessage: { addListener: fn => listeners.push(fn) } },
  };
  vm.runInContext(script, dom.getInternalVMContext());
  return { w, doc, send: m => listeners.forEach(fn => fn(m)), close: () => w.close() };
}

test('forces the night theme on a body parsed after document_start and keeps it on', async () => {
  const h = harness();
  try {
    await tick();
    assert.ok(themeStyle(h.doc));
    h.doc.documentElement.appendChild(h.doc.createElement('body'));
    await tick();
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
    h.doc.body.setAttribute('data-theme', 'default');
    await tick();
    assert.equal(h.doc.body.getAttribute('data-theme'), 'night');
  } finally { h.close(); }
});

test('toggling off restores the light theme, drops the styles and stops enforcing', async () => {
  const h = harness();
  try {
    h.doc.documentElement.appendChild(h.doc.createElement('body'));
    await tick();
    h.send({ nightMode: false });
    assert.equal(themeStyle(h.doc), null);
    assert.equal(h.doc.body.getAttribute('data-theme'), 'default');
    h.doc.body.setAttribute('data-theme', 'default');
    await tick();
    assert.equal(h.doc.body.getAttribute('data-theme'), 'default');
  } finally { h.close(); }
});

test('button color is opt-in and color changes only touch the CSS variable', async () => {
  const h = harness({ purpleButtonColor: '#7e31e4' });
  try {
    await tick();
    const style = buttonStyle(h.doc);
    assert.ok(style);
    assert.equal(buttonColor(h.doc), '#7e31e4');
    h.send({ buttonColor: '#123456' });
    assert.equal(buttonStyle(h.doc), style);
    assert.equal(buttonColor(h.doc), '#123456');
    h.send({ buttonColor: 'default' });
    assert.equal(buttonStyle(h.doc), null);
  } finally { h.close(); }
});

test('stays off when disabled in storage', async () => {
  const h = harness({ nightMode: false });
  try {
    await tick();
    assert.equal(themeStyle(h.doc), null);
  } finally { h.close(); }
});

test('injected styles carry no extension-named id', async () => {
  const h = harness({ purpleButtonColor: '#7e31e4' });
  try {
    await tick();
    assert.ok(themeStyle(h.doc));
    assert.ok(buttonStyle(h.doc));
    assert.equal(h.doc.querySelector('[id*="night-mode"], [id*="dark-mod"]'), null);
  } finally { h.close(); }
});

test('applies the theme synchronously at document_start, before storage resolves', () => {
  const h = harness();
  try {
    assert.ok(themeStyle(h.doc));
  } finally { h.close(); }
});

test('the load guard (no transitions, dark canvas) goes away after load', async () => {
  const h = harness();
  try {
    const guard = () => [...h.doc.querySelectorAll('style')].find(s => s.textContent.includes('html { background-color: #1e2028; }')) ?? null;
    if (h.doc.readyState !== 'complete') {
      assert.ok(guard());
      h.w.dispatchEvent(new h.w.Event('load'));
      await new Promise(r => setTimeout(r, 100));
    }
    assert.equal(guard(), null);
  } finally { h.close(); }
});

test('theme styles end up after the game stylesheets once <head> is parsed', async () => {
  const dom = new JSDOM('<html></html>', { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, doc = w.document;
  doc.head?.remove(); doc.body?.remove(); // document_start: neither parsed yet
  w.chrome = { storage: { local: { get: async d => d } }, runtime: { onMessage: { addListener() {} } } };
  try {
    vm.runInContext(script, dom.getInternalVMContext());
    assert.ok(themeStyle(doc));
    const head = doc.createElement('head');
    const game = doc.createElement('style');
    game.textContent = '/* game */';
    head.appendChild(game);
    doc.documentElement.appendChild(head);
    doc.documentElement.appendChild(doc.createElement('body'));
    await tick();
    const order = [...doc.querySelectorAll('style')];
    assert.equal(themeStyle(doc).parentNode, doc.head);
    assert.ok(order.indexOf(themeStyle(doc)) > order.indexOf(game));
  } finally { w.close(); }
});
