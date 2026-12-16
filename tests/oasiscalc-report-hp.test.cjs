const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const src = fs.readFileSync(path.join(__dirname, '../extensions/OasisCalc/report-hp.js'), 'utf8');

const KEY = '_hxts8x';
const units = (cls) => cls.map((c) => `<td class="uniticon"><img class="unit ${c}"></td>`).join('');
const counts = (n) => n.map((v) => `<td class="unit">${v}</td>`).join('');

function reportHTML({ hero = 1, qolRow = true, time = '16.12.26, 03:19:29', clock = '' } = {}) {
  const atk = ['u21', 'u22', 'u23', 'u24', 'u25', 'u26', 'u27', 'u28', 'u29', 'u30', 'uhero'];
  const nature = ['u31', 'u32', 'u33', 'u34', 'u35', 'u36', 'u37', 'u38', 'u39', 'u40'];
  return `<html><body>${clock}<div id="reportWrapper">` +
    '<div class="header"><div class="subject">raids Unoccupied oasis ' +
    '<span class="coordinateX">(‭82‬</span><span class="coordinatePipe">|</span>' +
    '<span class="coordinateY">‭−‭5‬‬)</span></div>' +
    `<div class="time"><div class="text">${time}</div></div></div>` +
    '<div class="role attacker"><table>' +
    `<tbody class="units"><tr><th></th>${units(atk)}</tr></tbody>` +
    `<tbody class="units"><tr><th><i class="troopCount_small"></i></th>${counts([0, 0, 0, 3, 0, 0, 0, 0, 0, 0, hero])}</tr>` +
    `<tr><th><i class="troopDead_small"></i></th>${counts([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0])}</tr></tbody>` +
    '</table></div>' +
    `<div class="role defender"><table><tbody class="units"><tr><th></th>${units(nature)}</tr></tbody></table></div>` +
    '<table class="combatStatistic"><tbody>' +
    (qolRow ? '<tr class="tlw-xp-row tlw-hp-row"><th>Hero health</th><td><div class="inlineIcon"><span class="value">−12%</span></div></td><td></td></tr>' : '') +
    '</tbody></table></div></body></html>';
}

async function run(store, opts) {
  const { document, window } = parseHTML(reportHTML(opts));
  const timers = [];
  const chrome = { storage: { local: { get: async (k) => (k in store ? { [k]: store[k] } : {}) } } };
  const context = vm.createContext({ document, chrome, setTimeout: (fn) => timers.push(fn), clearTimeout: () => {},
    MutationObserver: window.MutationObserver, location: { hostname: 'ts8.x1.europe.travian.com' } });
  vm.runInContext(src, context);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { document, flushTimers: () => timers.splice(0).forEach((fn) => fn()) };
}

// No header clock in most tests, so report times are read in the browser's zone.
const sentAt = new Date(2026, 11, 16, 2, 50).getTime();

test('shows the expected loss next to the hero health row', async () => {
  const { document } = await run({ [KEY]: { '82|-5': [{ ts: sentAt, lo: 8, hi: 10 }] } });
  assert.equal(document.querySelector('.tlw-hp-row .value').nextSibling.textContent, ' · expected −8 to 10%');
});

test('shows a single value when the range has no spread', async () => {
  const { document } = await run({ [KEY]: { '82|-5': [{ ts: sentAt, lo: 9, hi: 9 }] } });
  assert.equal(document.querySelector('.tlw-hp-row .value').nextSibling.textContent, ' · expected −9%');
});

test('picks the latest send before the report', async () => {
  const later = new Date(2026, 11, 16, 3, 25).getTime();
  const { document } = await run({ [KEY]: { '82|-5': [{ ts: sentAt - 3600e3, lo: 1, hi: 1 }, { ts: sentAt, lo: 5, hi: 5 }, { ts: later, lo: 30, hi: 30 }] } });
  assert.equal(document.querySelector('.tlw-hp-row .value').nextSibling.textContent, ' · expected −5%');
});

test('adds its own row when Travian QoL shows no hero health', async () => {
  const { document, flushTimers } = await run({ [KEY]: { '82|-5': [{ ts: sentAt, lo: 4, hi: 6 }] } }, { qolRow: false });
  flushTimers();
  const row = [...document.querySelectorAll('.combatStatistic tr')].pop();
  assert.equal(row.querySelector('th').textContent, 'Expected hero health');
  assert.equal(row.querySelector('.value').textContent, '−4 to 6%');
});

test('does nothing when the hero did not attack', async () => {
  const { document, flushTimers } = await run({ [KEY]: { '82|-5': [{ ts: sentAt, lo: 4, hi: 6 }] } }, { hero: 0 });
  flushTimers();
  assert.equal(document.querySelector('.combatStatistic').textContent.includes('xpected'), false);
});

test('does nothing without a stored expectation for the target', async () => {
  const { document } = await run({ [KEY]: { '1|1': [{ ts: sentAt, lo: 4, hi: 6 }] } });
  assert.equal(document.querySelector('.combatStatistic').textContent.includes('xpected'), false);
});

test('an earlier report on the same oasis keeps its own send', async () => {
  const first = new Date(2026, 11, 16, 3, 0).getTime();
  const second = new Date(2026, 11, 16, 3, 12).getTime();
  const store = { [KEY]: { '82|-5': [{ ts: first, lo: 3, hi: 3 }, { ts: second, lo: 7, hi: 7 }] } };
  const { document } = await run(store, { time: '16.12.26, 03:07:10' });
  assert.equal(document.querySelector('.tlw-hp-row .value').nextSibling.textContent, ' · expected −3%');
});

test('report times follow the time zone of the header clock', async () => {
  // Header shows 05:00:00 while UTC is 04:00:00, so the account is at UTC+1.
  const epoch = Date.UTC(2026, 11, 16, 4, 0, 0) / 1000;
  const clock = `<div id="servertime">Server time: <span class="timer" value="${epoch}">5:00:00</span></div>`;
  const before = Date.UTC(2026, 11, 16, 2, 10); // 03:10 at UTC+1
  const after = Date.UTC(2026, 11, 16, 2, 25); // 03:25 at UTC+1
  const store = { [KEY]: { '82|-5': [{ ts: before, lo: 2, hi: 2 }, { ts: after, lo: 9, hi: 9 }] } };
  const { document } = await run(store, { clock, time: '16.12.26, 03:19:29' });
  assert.equal(document.querySelector('.tlw-hp-row .value').nextSibling.textContent, ' · expected −2%');
});
