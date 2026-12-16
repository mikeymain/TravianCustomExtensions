const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

// The NPC calculator is the TravianQoL "npc-calculator" feature.
const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const isolated = ['lib/registry.js', ...manifest.content_scripts[0].js.filter(f => f.startsWith('features/npc-calculator/'))];
const wait = ms => new Promise(r => setTimeout(r, ms));

const npcDialog = `<div id="npcWrap"><table id="npc"><tr>
  ${[0, 1, 2, 3].map(i => `<td class="all" id="org${i}">1000</td><td><input name="desired${i}" value="0"></td><td id="diff${i}">0</td>`).join('')}
  </tr></table><button class="gold exchange">Exchange</button><span id="remain">0</span></div>`;
const viewData = `<script>window.x = { viewData: {"bootstrapData":{"buildings":[{"validTribes":[]},{"validTribes":[1,2,3]}]}} };</script>`;

function harness(body) {
  const dom = new JSDOM(`<html><head>${viewData}</head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/build.php?id=30', runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = { storage: { local: { get: async defaults => defaults, set: async () => {} } } };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const ctx = dom.getInternalVMContext();
  for (const f of isolated) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  w.TravianQoL.features.filter(f => f.id.startsWith('npc-')).forEach(f => f.init());
  return { w, doc: w.document, close: () => w.close() };
}

test('NPC panel opens for a troop exchange click and resolves the server type lazily', async () => {
  const h = harness(`<div class="action troop troopt1"><i class="unit u21"></i><button class="exchange">NPC</button></div>`);
  try {
    await wait(20); // DOMContentLoaded → init
    h.doc.querySelector('.troop button.exchange').click();
    h.doc.body.insertAdjacentHTML('beforeend', npcDialog);
    await wait(400);
    assert.ok(h.doc.querySelector('#_rh-ui'), 'panel mounted');
    assert.equal(h.w.NPC.serverType, 'classic');
    assert.deepEqual([...h.w.NPC.validTribeIds], [1, 2, 3]);
    assert.match(h.doc.querySelector('#_r-troop-cost').textContent, /Phalanx/);
    assert.ok(h.doc.querySelector('#_r-resource-preview').textContent.includes(h.w.NPC.Utils.formatNumber(2000))); // 20 × 100 lumber
  } finally { h.close(); }
});

test('NPC dialog without a troop click stays untouched', async () => {
  const h = harness('');
  try {
    h.doc.body.insertAdjacentHTML('beforeend', npcDialog);
    await wait(400);
    assert.equal(h.doc.querySelector('#_rh-ui'), null);
  } finally { h.close(); }
});

test('hero transfer dialog gets live totals that only re-render on change', async () => {
  const h = harness('');
  try {
    h.doc.body.insertAdjacentHTML('beforeend', `<div class="resourceTransferDialog"><div class="contentV2">
      ${['lumber', 'clay', 'iron', 'crop'].map(n => `<div class="resourceRow"><input name="${n}" value="10"></div>`).join('')}
      <button class="actionButton">Transfer</button></div></div>`);
    await wait(20);
    const totals = h.doc.querySelector('._npc-transfer-totals');
    assert.match(totals.textContent, /Needed: 40.*Selected: 40/);
    const span = totals.firstChild;
    await wait(300);
    assert.equal(totals.firstChild, span, 'unchanged total is not re-rendered');
    h.doc.querySelector('input[name="crop"]').value = '30';
    await wait(300);
    assert.match(totals.textContent, /Selected: 60/);
  } finally { h.close(); }
});

test('hero transfer marks each projected stock against its own target', async () => {
  const h = harness('');
  try {
    h.doc.dispatchEvent(new h.w.CustomEvent('npc:transfer-target', { detail: [1750, 2250, 1150, 300] }));
    h.doc.body.insertAdjacentHTML('beforeend', `<div class="resourceTransferDialog"><div class="contentV2">
      ${['lumber', 'clay', 'iron', 'crop'].map((name, i) => `<div class="resourceRow">
        <div class="resourceRowHeader"><span class="limit">${['1,548', '543', '1,150', '1,451'][i]}</span></div>
        <input name="${name}" value="${i === 0 ? 1093 : 0}" style="color: white"></div>`).join('')}
      </div></div>`);
    await wait(20);
    const projections = [...h.doc.querySelectorAll('.resourceRowHeader .limit')];
    const targets = [...h.doc.querySelectorAll('._npc-need')];
    const inputs = [...h.doc.querySelectorAll('.resourceRow input')];
    assert.deepEqual(targets.map(el => el.textContent), [1750, 2250, 1150, 300].map(n => `(${h.w.NPC.Utils.formatNumber(n)})`));
    assert.deepEqual(projections.map(el => el.dataset.npcTargetMet), ['false', 'false', 'true', 'true']);
    assert.ok(inputs.every(input => input.style.color === 'white'));

    projections[0].textContent = '1,750';
    projections[2].textContent = '1,149';
    await wait(300);
    assert.deepEqual(projections.map(el => el.dataset.npcTargetMet), ['true', 'false', 'false', 'true']);
  } finally { h.close(); }
});
