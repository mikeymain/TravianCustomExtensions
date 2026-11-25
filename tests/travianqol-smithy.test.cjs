const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function loadCore() {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'features/smithy-efficiency/core.js'), 'utf8'), ctx);
  return ctx.TravianQoLSmithy;
}

test('upgrade cost matches the game (Europe 1 smithy page)', () => {
  const S = loadCore();
  assert.deepEqual([...S.upgradeCost(S.unitById(21), 2)], [1395, 1760, 1020, 645]); // Phalanx 1 -> 2
  assert.deepEqual([...S.upgradeCost(S.unitById(23), 1)], [645, 575, 170, 220]); // Pathfinder 0 -> 1
  assert.deepEqual([...S.upgradeCost(S.unitById(24), 3)], [3070, 3915, 2180, 700]); // Theutates 2 -> 3
});

test('break-even matches Friso for level 1', () => {
  const S = loadCore();
  const total = (u, l) => S.upgradeCost(u, l).reduce((a, b) => a + b, 0);
  const phalanx = S.unitById(21), tt = S.unitById(24);
  assert.equal(S.breakEven(phalanx, 1), 642);
  // Friso with "Include Smithy cost": smithy level 1 (1090) split over the 2 units.
  assert.equal(S.smithyShare(1, 2), 545);
  assert.equal(S.breakEven(phalanx, 1, total(phalanx, 1) + S.smithyShare(1, 2)), 769);
  assert.equal(S.breakEven(tt, 1, total(tt, 1) + S.smithyShare(1, 2)), 327);
  assert.equal(S.smithyShare(4, 3), 2285 / 3); // level 4 matches the Europe 1 smithy page
});

test('offensive units are rated on attack, defensive on total defence', () => {
  const S = loadCore();
  const hd = S.unitById(26), tt = S.unitById(24), phalanx = S.unitById(21);
  assert.equal(S.mainStat(hd, 0), 140); // Haeduan: attack, not 60 + 165 defence
  assert.equal(Math.round(S.mainStat(hd, 20) * 10) / 10, 180.2);
  assert.equal(Math.round(S.mainStat(tt, 20) * 10) / 10, 127.8);
  assert.equal(S.mainStat(phalanx, 0), 90); // Phalanx: 40 + 50 defence
  assert.equal(S.mainStat(S.unitById(27), 0), 50); // Gaul ram: attack
});

test('unknown units are skipped', () => {
  const S = loadCore();
  assert.equal(S.unitById(71), null); // Spartans: no data yet
  assert.equal(S.unitById(29), null); // chief: not upgradeable
});

function smithyPage() {
  const row = (u, level, present, cost) => `<div class="research"><div class="information"><div class="title">
    <a><img class="unit u${u}"></a><a>Unit</a><span class="level">\n\t\tLevel ${level}\t</span><span class="furtherInfo">(present ${present})</span></div>
    <div class="inlineIconList resourceWrapper">${cost.map((c) => `<div class="inlineIcon"><span class="value">${c.toLocaleString('en')}</span></div>`).join('')}</div>
    <div class="cta"></div></div></div>`;
  const body = `<div id="build" class="gid13 level3"><div class="build_details researches">
    ${row(21, 1, 449, [1395, 1760, 1020, 645])}${row(23, 0, 100, [645, 575, 170, 220])}${row(24, 2, 286, [3070, 3915, 2180, 700])}</div></div>`;
  const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/build.php?id=34&gid=13', runScripts: 'outside-only' });
  const ctx = dom.getInternalVMContext();
  for (const f of ['lib/registry.js', 'features/smithy-efficiency/core.js', 'features/smithy-efficiency/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  const w = dom.window;
  return { w, doc: w.document, feature: w.TravianQoL.features.find((f) => f.id === 'smithy-efficiency') };
}

test('smithy page: one break-even line per upgrade, removed on destroy', async () => {
  const h = smithyPage();
  h.feature.init();
  await wait(20);
  const ours = () => [...h.doc.querySelectorAll('.information > div')].filter((d) => /is efficient from/.test(d.textContent));
  const lines = ours().map((d) => d.textContent);
  assert.equal(lines.length, 3);
  // Phalanx 1 -> 2: 4,820 own cost + 1,395 / 3 smithy level 2 share.
  assert.equal(lines[0], 'Level 2 is efficient from 1,236 Phalanx (you have 449)');
  assert.match(lines[2], /^Level 3 is efficient from [\d,]+ Theutates Thunder \(you have 286\)$/);
  assert.equal(h.doc.querySelector('[class*="tqol"], [id*="tqol"], [data-tqol]'), null, 'no extension markers');
  h.feature.destroy();
  assert.equal(ours().length, 0);
  h.w.close();
});
