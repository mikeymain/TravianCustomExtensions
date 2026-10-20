const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML } = require('linkedom');
const root = path.join(__dirname, '../extensions/TravianRankTracker');
const origin = 'https://ts1.x1.europe.travian.com';

function setup(files, extra = {}) {
  const store = {};
  const storage = {
    get: async keys => {
      if (keys === null) return { ...store };
      const out = {};
      for (const k of [].concat(keys)) if (k in store) out[k] = store[k];
      return out;
    },
    set: async items => { Object.assign(store, items); },
    remove: async keys => { for (const k of [].concat(keys)) delete store[k]; },
  };
  const context = vm.createContext({ DOMParser, URL, console, setTimeout, clearTimeout, Blob,
    chrome: { storage: { local: storage } }, ...extra });
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  return { run: code => vm.runInContext(code, context), context, store };
}

const generalPage = data => `<html><body><script>window.x={viewData:${JSON.stringify(data)}}</script></body></html>`;

test('an unparsable production total keeps the JSON production value', async () => {
  const s = setup(['utils.js']);
  const pages = {
    '/statistics/general': generalPage({ resourceRank: { production: { perDay: { r1: 2400, r2: 2400, r3: 2400, r4: 2400 } } } }),
    '/village/statistics/resources/production': '<div class="sum"><span class="total">n/a</span></div>',
  };
  s.context.fetch = async url => {
    const body = pages[new URL(url).pathname];
    return { ok: body != null, status: body ? 200 : 404, text: async () => body ?? '' };
  };
  const { data, status } = await s.run(`fetchAllEndpoints(${JSON.stringify(origin)}, chrome, "history_${origin}", { saveToHistory: false })`);
  assert.equal(status, 'ok');
  assert.equal(data.valProd, 400);
});

test('React data keeps numbers and drops markup or other non-numeric values', () => {
  const s = setup(['utils.js']);
  const res = s.run(`extractReactData(${JSON.stringify(generalPage({
    populationRank: { serverRank: [{ rank: '<img src=x>' }] },
    culturePointsRank: { rank: { perDay: { serverRank: '12', cpProduction: 340 } } },
    villageStrength: { totalPlayers: { evil: 1 } },
  }))})`);
  assert.equal(res.rankPop, undefined);
  assert.equal(res.totalPlayers, undefined);
  assert.equal(res.rankCp, 12);
  assert.equal(res.cpProd, 340);
});

test('a failed backup download is reported instead of silently ignored', async () => {
  const { document } = parseHTML('<html><body><button id="btn-backup"></button><span id="last-update"></span><input id="file-input"></body></html>');
  // linkedom ignores innerText writes; use a plain property to observe them.
  Object.defineProperty(document.getElementById('last-update'), 'innerText', { value: '', writable: true });
  const s = setup([], { document, window: {}, navigator: {} });
  s.context.chrome.downloads = { download: async () => { throw new Error('denied'); } };
  s.context.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  vm.runInContext(fs.readFileSync(path.join(root, 'utils.js'), 'utf8'), s.context);
  vm.runInContext(fs.readFileSync(path.join(root, 'popup.js'), 'utf8'), s.context);
  s.run('initBackupRestore()');
  document.getElementById('btn-backup').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(document.getElementById('last-update').innerText, 'Error: Backup failed');
});
