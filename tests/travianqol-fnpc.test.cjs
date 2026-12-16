// FNPC labels on cost boxes (TravianQoL features/fnpc).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const SIDEBAR = '<div class="villageList"><div class="listEntry active" data-did="777"></div></div>';
const STOCK = [1, 2, 3, 4].map((i) => `<span id="l${i}">100</span>`).join('');
const RESOURCES = '<script>var resources = { production: {"l1": 100,"l2": 100,"l3": 100,"l4": 100}, maxStorage: {"l1": 10000,"l2": 10000,"l3": 10000,"l4": 10000} };</script>';
const cost = (v) => `<div class="resourceWrapper">${[1, 2, 3, 4].map((i) => `<div><i class="r${i}"></i><span class="value">${v}</span></div>`).join('')}</div>`;

function page(body, url = 'https://ts1.x1.europe.travian.com/build.php?id=20') {
  const dom = new JSDOM(`<html><body>${SIDEBAR}${STOCK}${RESOURCES}${body}</body></html>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  const urls = [];
  w.chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } },
  };
  w.fetch = async (u) => { urls.push(u); return { ok: false }; };
  for (const f of ['lib/registry.js', 'features/fnpc/sim.js', 'features/fnpc/deliveries.js', 'features/fnpc/index.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), dom.getInternalVMContext());
  }
  const feature = w.TravianQoL.features.find((x) => x.id === 'fnpc');
  // init() loads storage, then scans the page once.
  const scan = async () => { feature.destroy(); feature.init(); await new Promise((r) => setTimeout(r, 0)); };
  return { w, urls, scan, close: () => { feature.destroy(); w.close(); } };
}

test('an unaffordable cost gets an FNPC time and countdown', async () => {
  const p = page(`<div class="contract">${cost(200)}</div>`);
  try {
    await p.scan();
    // 800 needed, 400 in stock, 400/h production: 1 hour.
    assert.match(p.w.document.querySelector('.tqol-fnpc').textContent, /^FNPC: \d\d:\d\d( \(\+1d\))? · 1h [01]m$/);
  } finally { p.close(); }
});

test('an affordable cost gets no label', async () => {
  const p = page(`<div class="contract">${cost(50)}</div>`);
  try {
    await p.scan();
    assert.equal(p.w.document.querySelector('.tqol-fnpc'), null);
  } finally { p.close(); }
});

test('FNPC skips Stable and Barracks troop cards while keeping upgrades and Workshop units', async () => {
  for (const gid of [19, 20, 21]) {
    const p = page(`<div id="build" class="gid${gid}">
      <div class="action troop">${cost(200)}<div class="duration">0:33:29</div>
        <div class="infoMessage">Enough resources later</div></div>
      <div class="upgradeBuilding">${cost(200)}</div>
    </div>`);
      try {
      await p.scan();
      assert.equal(Boolean(p.w.document.querySelector('.troop .tqol-fnpc')), gid === 21);
      assert.match(p.w.document.querySelector('.upgradeBuilding .tqol-fnpc')?.textContent || '', /^FNPC:/);
    } finally { p.close(); }
  }
});

test('FNPC skips reward wrappers in the combat simulator', async () => {
  const p = page(`<div id="combatSimulator"><div class="additionalRewards">${cost(1560)}</div></div>`);
  try {
    await p.scan();
    assert.equal(p.w.document.querySelector('.tqol-fnpc'), null);
  } finally { p.close(); }
});

test('FNPC skips bounty wrappers in rally point troop movements', async () => {
  const p = page(`<table class="troop_details inReturn"><tbody class="infos"><tr><td>${cost(2823)}</td></tr></tbody></table>`);
  try {
    await p.scan();
    assert.equal(p.w.document.querySelector('.tqol-fnpc'), null);
  } finally { p.close(); }
});

test('a page without the game resources data gets no label', async () => {
  const p = page(`<div class="contract">${cost(200)}</div>`);
  try {
    p.w.document.querySelector('script').remove();
    await p.scan();
    assert.equal(p.w.document.querySelector('.tqol-fnpc'), null);
  } finally { p.close(); }
});
