const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'inactiveOpenerV3');
const script = fs.readFileSync(path.join(dir, 'inactivesearch_content.js'), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

function content(url, body = '', fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) })) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  w.fetch = fetchImpl;
  w.chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    runtime: { sendMessage: () => {}, onMessage: { addListener() {} } },
  };
  vm.runInContext(script, dom.getInternalVMContext());
  return { run: code => vm.runInContext(code, dom.getInternalVMContext()), close: () => w.close() };
}

test('the server domain must be a Travian game host', () => {
  const ok = content('https://www.inactivesearch.com/inactives/ts50.x5.europe.travian.com');
  const evil = content('https://www.inactivesearch.com/inactives/evil-travian.example');
  const link = content('https://www.inactivesearch.com/inactives/x', '<a class="tv-link" href="https://evil.example/?travian">x</a>');
  try {
    assert.equal(ok.run('getServerDomain()'), 'ts50.x5.europe.travian.com');
    assert.equal(evil.run('getServerDomain()'), null);
    assert.equal(link.run('getServerDomain()'), null);
  } finally { [ok, evil, link].forEach(h => h.close()); }
});

test('a farmlist answer that is not JSON counts as an error, not as added', async () => {
  const h = content('https://www.inactivesearch.com/inactives/ts50.x5.europe.travian.com', '',
    async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new SyntaxError('html'); } }));
  try {
    const r = await h.run('postFarmlistAdd("101", "848", "tok")');
    assert.equal(r.data.status, 'error');
  } finally { h.close(); }
});

test('a village id that is not numeric is never posted', async () => {
  const posted = [];
  const h = content('https://www.inactivesearch.com/inactives/ts50.x5.europe.travian.com', '',
    async url => { posted.push(String(url)); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ status: 'ok' }) }; });
  try {
    const r = await h.run('postFarmlistAdd("../../account/delete", "848", "tok")');
    assert.equal(posted.length, 0);
    assert.ok(r.status >= 400);
  } finally { h.close(); }
});

function background() {
  let resolveRestore;
  const listeners = [];
  const context = vm.createContext({
    console, setTimeout, clearTimeout, Math,
    chrome: {
      storage: { local: { get: () => new Promise(r => { resolveRestore = r; }), set: async () => {} } },
      runtime: { onMessage: { addListener: fn => listeners.push(fn) } },
      tabs: { create: async () => ({ id: 1 }), remove: async () => {}, sendMessage: async () => {}, onRemoved: { addListener: () => {} } },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), context);
  return { listeners, restore: d => resolveRestore(d), run: code => vm.runInContext(code, context) };
}

test('a stale stored queue does not overwrite a run started while it was loading', async () => {
  const b = background();
  b.listeners[0]({ type: 'START_QUEUE', urls: ['u1', 'u2', 'u3'] }, { tab: { id: 9 } });
  b.restore({ queueState: { tabQueue: [], totalVillages: 0, processedCount: 0, getterTabId: 4 } });
  await wait(10);
  assert.equal(b.run('totalVillages'), 3);
  assert.equal(b.run('getterTabId'), 9);
});

test('a non-array urls message starts an empty queue instead of throwing later', () => {
  const b = background();
  b.listeners[0]({ type: 'START_QUEUE', urls: 'https://evil.example' }, {});
  assert.equal(b.run('tabQueue.length'), 0);
});

test('the hide-alliances filter submits every selected alliance as one comma list', () => {
  const form = `<form id="inactiveFilters" method="get">
    <select name="ha" multiple><option value=""></option><option value="32" selected>A</option><option value="1" selected>B</option><option value="2" selected>C</option></select>
    <select name="hp" multiple><option value="7" selected>P</option></select>
  </form>`;
  const h = content('https://www.inactivesearch.com/inactives/ts50.x5.europe.travian.com', form);
  try {
    // jsdom does not fire formdata on submit; dispatch it the way the browser does.
    const fd = h.run(`(() => {
      const form = document.getElementById("inactiveFilters");
      const ev = new Event("formdata");
      ev.formData = new FormData(form);
      form.dispatchEvent(ev);
      return [...ev.formData.entries()];
    })()`);
    assert.deepEqual(JSON.parse(JSON.stringify(fd)), [['ha', '32,1,2'], ['hp', '7']]);
  } finally { h.close(); }
});
