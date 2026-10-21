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

async function restoreWith(confirmAnswer) {
  const { document } = parseHTML('<html><body><span id="last-update"></span><input id="file-input" type="file"></body></html>');
  Object.defineProperty(document.getElementById('last-update'), 'innerText', { value: '', writable: true });
  const confirms = [];
  const backup = { serverUrl: origin, [`history_${origin}`]: [{ timestamp: 1000, rankPop: 5 }] };
  class FileReader { readAsText() { this.onload({ target: { result: JSON.stringify(backup) } }); } }
  const s = setup([], { document, window: { location: {} }, FileReader,
    navigator: { locks: { request: async (_name, fn) => fn() } },
    confirm: m => { confirms.push(m); return confirmAnswer; } });
  Object.assign(s.store, { [`history_https://ts2.x1.europe.travian.com`]: [{ timestamp: 5 }], velocityMode: true });
  vm.runInContext(fs.readFileSync(path.join(root, 'utils.js'), 'utf8'), s.context);
  vm.runInContext(fs.readFileSync(path.join(root, 'popup.js'), 'utf8'), s.context);
  // Call the change handler directly: linkedom drops event.target, which the handler reads later.
  const input = document.getElementById('file-input');
  let onChange;
  input.addEventListener = (type, fn) => { if (type === 'change') onChange = fn; };
  s.run('initBackupRestore()');
  onChange({ target: { files: [{ name: 'b.json' }], value: 'b.json' } });
  await new Promise(r => setTimeout(r, 20));
  return { s, confirms, status: document.getElementById('last-update').innerText };
}

test('a restore that would delete data not in the backup asks first and can be cancelled', async () => {
  const { s, confirms, status } = await restoreWith(false);
  assert.equal(confirms.length, 1);
  assert.match(confirms[0], /2 saved item\(s\), including history for 1 server\(s\)/);
  assert.equal(status, 'Restore cancelled');
  assert.ok('history_https://ts2.x1.europe.travian.com' in s.store, 'nothing deleted');
  assert.equal(s.store[`history_${origin}`], undefined, 'nothing written');
});

test('confirming the restore replaces the data as before', async () => {
  const { s, status } = await restoreWith(true);
  assert.equal(status, '✅ Data Restored!');
  assert.equal('history_https://ts2.x1.europe.travian.com' in s.store, false);
  assert.equal(s.store[`history_${origin}`].length, 1);
});

test('a comparison has no reference point unless one lies within half its window', () => {
  const { document } = parseHTML('<html><body></body></html>');
  const s = setup(['utils.js'], { document, window: { location: {} }, navigator: {} });
  vm.runInContext(fs.readFileSync(path.join(root, 'popup.js'), 'utf8'), s.context);
  const H = 3600_000, now = 10 * 24 * H;
  const history = JSON.stringify([{ timestamp: now - 3 * 24 * H }, { timestamp: now }]);
  // 1h ago: nearest points are 3 days ago and now; neither is within 30 minutes.
  assert.equal(s.run(`getHistoryPoint(${history}, ${now - H}, ${now})`), null);
  assert.equal(s.run(`getHistoryPoint(${history}, ${now - 7 * 24 * H}, ${now})`), null);
  assert.equal(s.run(`getHistoryPoint(${history}, ${now - 3 * 24 * H + H}, ${now - H})?.timestamp`), now - 3 * 24 * H);
});

test('population carried from an earlier read is kept out of new history points', async () => {
  const s = setup(['utils.js'], { navigator: { locks: { request: async (_n, fn) => fn() } } });
  const key = `history_${origin}`;
  const t1 = Date.now() - 60 * 60_000;
  await s.run(`saveToHistory({ timestamp: ${t1}, rankPop: 5, valPop: 900, popTimestamp: ${t1} }, chrome, ${JSON.stringify(key)})`);
  const t2 = Date.now();
  await s.run(`saveToHistory({ timestamp: ${t2}, rankPop: 4, valPop: 900, popTimestamp: ${t1} }, chrome, ${JSON.stringify(key)})`);
  const hist = s.store[key];
  assert.equal(hist.length, 2);
  assert.equal(hist[0].valPop, 900);
  assert.equal(hist[1].valPop, undefined);
  assert.equal(hist[1].rankPop, 4);
  assert.equal(s.store[`latest_${origin}`].valPop, 900, 'latest still shows it');
});
