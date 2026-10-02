const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'travian_night_mode', 'content.js'), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function harness(stored = {}) {
  const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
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
    assert.ok(h.doc.getElementById('travian-night-mode'));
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
    assert.equal(h.doc.getElementById('travian-night-mode'), null);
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
    const style = h.doc.getElementById('travian-night-mode-buttons');
    assert.ok(style);
    assert.equal(h.doc.documentElement.style.getPropertyValue('--nm-btn-purple'), '#7e31e4');
    h.send({ buttonColor: '#123456' });
    assert.equal(h.doc.getElementById('travian-night-mode-buttons'), style);
    assert.equal(h.doc.documentElement.style.getPropertyValue('--nm-btn-purple'), '#123456');
    h.send({ buttonColor: 'default' });
    assert.equal(h.doc.getElementById('travian-night-mode-buttons'), null);
  } finally { h.close(); }
});

test('stays off when disabled in storage', async () => {
  const h = harness({ nightMode: false });
  try {
    await tick();
    assert.equal(h.doc.getElementById('travian-night-mode'), null);
  } finally { h.close(); }
});
