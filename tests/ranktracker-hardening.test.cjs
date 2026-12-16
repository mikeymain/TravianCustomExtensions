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

// Popup scripts in popup.html order, minus chart/view files these tests do not need.
const POPUP_FILES = ['utils.js', 'popup/format.js', 'popup/backup.js'];
function loadPopup(context) {
  for (const file of POPUP_FILES) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}

const generalPage = data => `<html><body><script>window.x={viewData:${JSON.stringify(data)}}</script></body></html>`;

async function protectionPlaytime({ speed = 1, remaining, cachedHours, worldHours, pageOrigin } = {}) {
  const world = `https://ts8.x${speed}.europe.travian.com`;
  const hour = 3600000;
  const now = Date.UTC(2026, 10, 28, 18);
  const { document } = parseHTML('<span id="playtime"></span><span id="servertime"></span>');
  const game = parseHTML(`<li class="infoType_23"><span class="timer" counting="down">${remaining ?? ''}</span></li>`);
  const s = setup([...POPUP_FILES, 'popup/app.js'], { document });
  s.run(`Date.now = () => ${now}`);
  const key = `gameStart_${world}`;
  if (cachedHours != null) s.store[key] = now - cachedHours * hour;
  if (worldHours != null) s.store[`serverStart_${world}`] = now - worldHours * hour;
  s.store[`history_${world}`] = [{ timestamp: now - 26 * hour }];
  let inboxRequests = 0;
  s.context.fetch = async () => { inboxRequests++; return { ok: false }; };
  s.context.chrome.scripting = {
    async executeScript({ target, func }) {
      assert.equal(target.tabId, 8);
      const result = vm.runInNewContext(`(${func})()`, {
        document: game.document,
        location: { origin: pageOrigin ?? world },
        Date: { now: () => now },
      });
      return [{ result }];
    },
  };
  await s.run(`updatePlaytime(${JSON.stringify(world)}, true, 8)`);
  return { anchor: s.store[key], playtime: document.getElementById('playtime').textContent,
    server: document.getElementById('servertime').textContent, now, hour, inboxRequests };
}

test('protection playtime replaces yesterday’s cached start after an x1 respawn', async () => {
  const { anchor, playtime, server, now, hour, inboxRequests } = await protectionPlaytime({
    remaining: '114:40:00', cachedHours: 26, worldHours: 26,
  });
  assert.equal(anchor, now - 5 * hour - 20 * 60000);
  assert.equal(playtime, 'Playtime: 5h 20m · 5h');
  assert.equal(server, 'Server: 1d 2h · 26h');
  assert.equal(inboxRequests, 0);
});

test('protection playtime recovers a respawn on a late x3 world from an older cached avatar', async () => {
  const { anchor, now, hour } = await protectionPlaytime({
    speed: 3, remaining: '68:00:00', cachedHours: 29, worldHours: 240,
  });
  assert.equal(anchor, now - 4 * hour);
});

test('protection playtime keeps the anchor when an x3 extension explains the countdown', async () => {
  const { anchor, now, hour } = await protectionPlaytime({
    speed: 3, remaining: '71:00:00', cachedHours: 73, worldHours: 240,
  });
  assert.equal(anchor, now - 73 * hour);
});

test('protection playtime uses the right base duration on every supported speed', async () => {
  for (const [speed, remaining] of [[1, '118:00:00'], [2, '70:00:00'], [3, '70:00:00'], [5, '46:00:00'], [10, '22:00:00']]) {
    const { anchor, now, hour, inboxRequests } = await protectionPlaytime({ speed, remaining, worldHours: 12 });
    assert.equal(anchor, now - 2 * hour, `x${speed}`);
    assert.equal(inboxRequests, 0, `x${speed}`);
  }
});

test('protection playtime falls back on an older world when either start is plausible', async () => {
  const { anchor, playtime } = await protectionPlaytime({
    speed: 5, remaining: '46:00:00', worldHours: 240,
  });
  assert.equal(anchor, undefined);
  assert.equal(playtime, 'Playtime: 1d 2h · 26h');
});

test('protection playtime ignores malformed timers and a different tab origin', async () => {
  for (const inputs of [{ remaining: '116:99:00' }, { remaining: '116:00:00', pageOrigin: origin }]) {
    const { anchor, now, hour } = await protectionPlaytime({ ...inputs, cachedHours: 26, worldHours: 26 });
    assert.equal(anchor, now - 26 * hour);
  }
});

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
  const { document } = parseHTML('<html><body><button id="btn-backup"></button><div id="status"><span id="status-text"></span></div><input id="file-input"></body></html>');
  const s = setup([], { document, window: {}, navigator: {} });
  s.context.chrome.downloads = { download: async () => { throw new Error('denied'); } };
  s.context.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  loadPopup(s.context);
  s.run('initBackupRestore()');
  document.getElementById('btn-backup').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(document.getElementById('status-text').textContent, 'Backup failed');
  assert.equal(document.getElementById('status').dataset.state, 'error');
});

async function restoreWith(confirmAnswer) {
  const { document } = parseHTML('<html><body><div id="status"><span id="status-text"></span></div><input id="file-input" type="file"></body></html>');
  const confirms = [];
  const backup = { serverUrl: origin, [`history_${origin}`]: [{ timestamp: 1000, rankPop: 5 }] };
  class FileReader { readAsText() { this.onload({ target: { result: JSON.stringify(backup) } }); } }
  const s = setup([], { document, window: { location: {} }, FileReader,
    navigator: { locks: { request: async (_name, fn) => fn() } },
    confirm: m => { confirms.push(m); return confirmAnswer; } });
  Object.assign(s.store, { [`history_https://ts2.x1.europe.travian.com`]: [{ timestamp: 5 }], velocityMode: true });
  loadPopup(s.context);
  // Call the change handler directly: linkedom drops event.target, which the handler reads later.
  const input = document.getElementById('file-input');
  let onChange;
  input.addEventListener = (type, fn) => { if (type === 'change') onChange = fn; };
  s.run('initBackupRestore()');
  onChange({ target: { files: [{ name: 'b.json' }], value: 'b.json' } });
  await new Promise(r => setTimeout(r, 20));
  return { s, confirms, status: document.getElementById('status-text').textContent };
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
  assert.equal(status, 'Restored');
  assert.equal('history_https://ts2.x1.europe.travian.com' in s.store, false);
  assert.equal(s.store[`history_${origin}`].length, 1);
});

test('a comparison has no reference point unless one lies within half its window', () => {
  const { document } = parseHTML('<html><body></body></html>');
  const s = setup(['utils.js'], { document, window: { location: {} }, navigator: {} });
  vm.runInContext(fs.readFileSync(path.join(root, 'popup/format.js'), 'utf8'), s.context);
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

const breakdownSetup = (saved = {}) => {
  const { document } = parseHTML('<html><body><table><tbody id="weekly-body"></tbody><tbody id="general-body"></tbody></table></body></html>');
  const localStorage = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = String(v); } };
  const s = setup(['utils.js', 'popup/format.js', 'popup/metrics.js', 'popup/now-view.js'], { document, localStorage, window: {} });
  const now = Date.now();
  const snap = (ts, rob, pve, total, bounty) => ({
    timestamp: ts, totalPlayers: 1000, valProdSoFar: total, valBounty: bounty, rankProdSoFar: 50,
    top10: [{ label: 'PvE of the week', rank: 3, val: String(pve) }, { label: 'Robbers of the week', rank: 4, val: String(rob) }],
  });
  s.context.history = [snap(now - 3600000, 10000, 20, 50000, 2000)];
  s.context.data = snap(now, 15000, 25, 60000, 3000);
  s.run('renderUI(data, history)');
  return { document, s, saved };
};

test('Robbers breakdown shows Raiding then Animals; PvE is not collapsible; expansion is remembered', () => {
  const { document, s, saved } = breakdownSetup();

  const weekly = [...document.querySelectorAll('#weekly-body tr.row--part')];
  assert.deepEqual(weekly.map(r => r.querySelector('.metric-name').textContent), ['Raiding', 'Animals']);
  assert.ok(weekly.every(r => r.hidden));
  const parents = [...document.querySelectorAll('#weekly-body tr.row--parent')];
  assert.deepEqual(parents.map(r => r.querySelector('.metric-name').textContent), ['Robbers']);
  // Parts sit directly below the Robbers row, Raiding first.
  assert.equal(parents[0].nextElementSibling, weekly[0]);
  assert.equal(weekly[0].nextElementSibling, weekly[1]);

  const [raiding, animals] = weekly;
  assert.equal(raiding.querySelector('.value-main').textContent, '11,000');
  // Columns: 1h, 3h, 1d, 7d. 1h raiding gain: 11,000 - 6,800.
  assert.equal(raiding.querySelectorAll('td.delta').length, 4);
  assert.equal(raiding.querySelector('td.delta .d-rank').title, '+4,200');
  assert.equal(animals.querySelector('.value-main').textContent, '4,000');
  // 1h animal resources gain: 4,000 - 3,200.
  assert.equal(animals.querySelector('td.delta .d-rank').title, '+800');

  const generalParts = [...document.querySelectorAll('#general-body tr.row--part')];
  const part = name => generalParts.find(r => r.querySelector('.metric-name').textContent === name);
  const fields = part('Fields');
  assert.equal(fields.querySelector('td.delta .d-rank').title, '+9,000');
  // Bounty keeps its total; columns show the raiding average: 1,000 gained over 1h.
  const bounty = part('Bounty');
  assert.equal(bounty.querySelector('.value-main').textContent, '3,000');
  assert.equal(bounty.querySelector('td.delta .d-rank').textContent, '1,000/h');

  const robToggle = document.querySelector('#weekly-body .metric-toggle');
  robToggle.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  assert.equal(robToggle.getAttribute('aria-expanded'), 'true');
  assert.ok(weekly.every(r => !r.hidden));
  assert.deepEqual(JSON.parse(saved['rankTracker.expandedRows']), ['Robbers of the week']);

  s.run('renderUI(data, history)');
  const rerendered = [...document.querySelectorAll('#weekly-body tr.row--part')];
  assert.ok(rerendered.every(r => !r.hidden));

  const prodRow = document.querySelector('#general-body tr.row--parent');
  prodRow.querySelector('td.value').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  assert.equal(document.querySelector('#general-body tr.row--part').hidden, false);
});

test('a saved expanded PvE row opens the Robbers row instead', () => {
  const saved = { 'rankTracker.expandedRows': JSON.stringify(['PvE of the week']) };
  const { document } = breakdownSetup(saved);
  const weekly = [...document.querySelectorAll('#weekly-body tr.row--part')];
  assert.ok(weekly.length === 2 && weekly.every(r => !r.hidden));
  assert.deepEqual(JSON.parse(saved['rankTracker.expandedRows']), ['Robbers of the week']);
});

test('server start is read from the statistics timeline and stored once per server', async () => {
  const s = setup(['utils.js']);
  const timeline = { serverProgression: { timeLine: { worldProgress: [{ id: 'start', rawData: { time: 1793890800 } }, { id: 'serverEnd', rawData: { time: 1815490800 } }] } } };
  assert.equal(s.run(`extractReactData(${JSON.stringify(generalPage(timeline))})`).serverStart, 1793890800000);
  const pages = { '/statistics/general': generalPage({ ...timeline, resourceRank: { production: { perDay: { r1: 24, r2: 24, r3: 24, r4: 24 } } } }) };
  s.context.fetch = async url => {
    const body = pages[new URL(url).pathname];
    return { ok: body != null, status: body ? 200 : 404, text: async () => body ?? '' };
  };
  await s.run(`fetchAllEndpoints(${JSON.stringify(origin)}, chrome, "history_${origin}", { saveToHistory: false })`);
  assert.equal(s.store[`serverStart_${origin}`], 1793890800000);
});
