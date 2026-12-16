const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const src = fs.readFileSync(path.join(__dirname, '../extensions/TravianQoL/features/loot-calc/index.js'), 'utf8');
const units = (cls) => cls.map((c) => `<td class="uniticon"><img class="unit ${c}"></td>`).join('');
const counts = (n) => n.map((v) => `<td class="unit">${v}</td>`).join('');
const stat = (icon, a, d) => `<tr><th></th><td><div class="inlineIcon"><i class="${icon}"></i><span class="value">${a}</span></div></td><td><div class="inlineIcon"><i class="${icon}"></i><span class="value">${d}</span></div></td></tr>`;

// Player report: Gaul raid with the hero on a Roman village (Europe 8, 16.12.26).
function reportHTML({ hero = 1, verb = 'raids' } = {}) {
  const gaul = ['u21', 'u22', 'u23', 'u24', 'u25', 'u26', 'u27', 'u28', 'u29', 'u30', 'uhero'];
  const roman = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10'];
  return '<html><body><div id="reportWrapper">' +
    `<div class="header"><div class="subject">misery ${verb} Minerva</div></div>` +
    '<div class="role attacker"><table>' +
    `<tbody class="units"><tr><th></th>${units(gaul)}</tr></tbody>` +
    `<tbody class="units"><tr><th><i class="troopCount_small"></i></th>${counts([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, hero])}</tr></tbody>` +
    '</table></div>' +
    `<div class="role defender"><table><tbody class="units"><tr><th></th>${units(roman)}</tr></tbody></table></div>` +
    '<table class="combatStatistic"><tbody>' +
    stat('offence_medium', '7,148', '1,626') + stat('r5Big', 8, 21) + stat('r5Big', 0, 19) + stat('resources_medium', 0, 0) +
    '</tbody></table></div></body></html>';
}

async function run(opts, { dmgRed = 0, ok = true } = {}) {
  const calls = [];
  const { document, window } = parseHTML(reportHTML(opts));
  let feature = null;
  const chrome = {
    storage: { local: { get: (k, cb) => { const r = {}; if (cb) cb(r); return Promise.resolve(r); }, set: () => Promise.resolve() }, onChanged: { addListener() {}, removeListener() {} } },
    runtime: { onMessage: { addListener() {}, removeListener() {} } },
  };
  const win = { TravianQoL: { register: (f) => { feature = f; } }, location: { href: 'https://ts8.x1.europe.travian.com/report?id=1', hostname: 'ts8.x1.europe.travian.com' } };
  const fetch = async (url) => { calls.push(url); return { ok, json: async () => ({ hero: { equipment: { body: { attributes: [{ effectType: 'LESS_DAMAGE', value: dmgRed }] }, horse: null } } }) }; };
  const context = vm.createContext({ window: win, document, chrome, Node: window.Node, MutationObserver: class { observe() {} disconnect() {} },
    setTimeout, clearTimeout, console, fetch });
  vm.runInContext(src, context);
  feature.init();
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  document.calls = calls;
  return document;
}

const rowValue = (doc, cls) => doc.querySelector(`.combatStatistic .${cls} .value`)?.textContent;

test('player raid with our hero shows XP from supply lost and hero health', async () => {
  const doc = await run();
  assert.equal(rowValue(doc, 'tlw-xp-row:not(.tlw-hp-row)'), '19');
  assert.equal(rowValue(doc, 'tlw-hp-row'), '−10%');
});

test('normal attack uses the winner loss formula', async () => {
  const doc = await run({ verb: 'attacks' });
  assert.equal(rowValue(doc, 'tlw-hp-row'), '−11%');
});

test('no rows when our hero was not sent', async () => {
  const doc = await run({ hero: 0 });
  assert.equal(doc.querySelector('.tlw-xp-row'), null);
});

test('hero armor from the hero API lowers the health loss', async () => {
  const doc = await run({}, { dmgRed: 4 });
  assert.equal(rowValue(doc, 'tlw-hp-row'), '−6%');
  assert.deepEqual(doc.calls, ['/api/v1/hero/v2/screen/attributes']);
});

test('no hero API call when our hero was not sent', async () => {
  const doc = await run({ hero: 0 });
  assert.equal(doc.calls.length, 0);
});

test('failed hero API call still shows the rows without armor', async () => {
  const doc = await run({}, { ok: false });
  assert.equal(rowValue(doc, 'tlw-hp-row'), '−10%');
});
