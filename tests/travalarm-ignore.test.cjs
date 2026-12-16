const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'travAlarm');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const HOST = 'ts1.x1.europe.travian.com';
const wait = ms => new Promise(r => setTimeout(r, ms));

function harness(stored = {}) {
  const dom = new JSDOM('<html><body><div id="content"></div></body></html>', { url: `https://${HOST}/dorf2.php`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, data = structuredClone(stored), fetched = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, set(v) { this.textContent = v; } });
  w.fetch = async (u) => { fetched.push(String(u)); return { ok: false, status: 500, text: async () => '' }; };
  w.chrome = {
    runtime: {
      sendMessage: async (m) => (m.type === 'GET_ACTIVE_ALARMS' ? { alarms: [], soundCategories: {}, volume: 50 } : { ok: true }),
      onMessage: { addListener() {} },
      getURL: p => p,
    },
    storage: {
      local: {
        get: async (k) => (typeof k === 'string' ? (k in data ? { [k]: structuredClone(data[k]) } : {}) : k && typeof k === 'object' && !Array.isArray(k) ? { ...k } : {}),
        set: async (v) => { Object.assign(data, structuredClone(v)); },
      },
      onChanged: { addListener() {} },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, data, fetched, close: () => w.close() };
}

test('an ignored server shows only the resume pill and sends no requests', async () => {
  const h = harness({ _tw_ignored_hosts: [HOST] });
  try {
    await wait(100);
    assert.ok(h.doc.getElementById('_tw-ignored'));
    assert.equal(h.doc.getElementById('_tw-w'), null);
    assert.deepEqual(h.fetched, []);
  } finally { h.close(); }
});

test('another server on the ignore list does not affect this one', async () => {
  const h = harness({ _tw_ignored_hosts: ['ts9.x3.europe.travian.com'] });
  try {
    await wait(100);
    assert.ok(h.doc.getElementById('_tw-w'));
    assert.ok(h.doc.getElementById('_tw-ig'));
    assert.equal(h.doc.getElementById('_tw-ignored'), null);
  } finally { h.close(); }
});

test('ignore and resume update the stored host list', async () => {
  const h = harness({ _tw_ignored_hosts: ['other.travian.com'] });
  try {
    await h.w.setHostIgnored(true);
    assert.deepEqual(h.data._tw_ignored_hosts, ['other.travian.com', HOST]);
    await h.w.setHostIgnored(true);
    assert.deepEqual(h.data._tw_ignored_hosts, ['other.travian.com', HOST]);
    await h.w.setHostIgnored(false);
    assert.deepEqual(h.data._tw_ignored_hosts, ['other.travian.com']);
  } finally { h.close(); }
});

test('a server not seen before starts ignored and is remembered', async () => {
  const h = harness({ _tw_known_servers: ['[other]'] });
  try {
    await wait(100);
    assert.ok(h.doc.getElementById('_tw-ignored'));
    assert.equal(h.doc.getElementById('_tw-w'), null);
    assert.deepEqual(h.data._tw_ignored_hosts, [HOST]);
    assert.equal(h.data._tw_known_servers.length, 2);
    assert.deepEqual(h.fetched, []);
  } finally { h.close(); }
});

test('a known server starts normally', async () => {
  const tag = (() => { const p = harness({}); try { return p.w.eval('serverTag'); } finally { p.close(); } })();
  const h = harness({ _tw_known_servers: [tag] });
  try {
    await wait(100);
    assert.ok(h.doc.getElementById('_tw-w'));
    assert.equal(h.doc.getElementById('_tw-ignored'), null);
    assert.equal(h.data._tw_ignored_hosts, undefined);
  } finally { h.close(); }
});

test('hero status 4 to a village reads as an attack, not an oasis', () => {
  const h = harness({});
  try {
    const label = (c, t) => h.w.eval(`heroActionLabel(${c}, ${JSON.stringify(t)})`);
    assert.equal(label(4, 'Enemy Town'), 'Attacking Enemy Town');
    assert.equal(label(4, ''), 'Going to Oasis');
    assert.equal(label(4, 'Unoccupied oasis'), 'Going to Oasis');
    assert.equal(label(3, 'Enemy Town'), 'Attacking Enemy Town');
    assert.equal(label(6, ''), 'Attacking');
    assert.equal(label(50, ''), 'Going to Adventure');
    assert.equal(label(9, ''), 'Returning');
  } finally { h.close(); }
});
