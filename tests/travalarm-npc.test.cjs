const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const src = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'travAlarm', 'helpers.js'), 'utf8');

function load(html = '') {
  const dom = new JSDOM(`<html><body>${html}</body></html>`, { runScripts: 'outside-only' });
  const ctx = dom.getInternalVMContext();
  dom.window.api = { storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } } };
  vm.runInContext(src, ctx);
  return dom.window;
}

const w = load();
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('npcEtaHours matches linear formula when no cap is hit', () => {
  close(w.npcEtaHours([100, 100, 100, 100], [100, 100, 100, 100], [1e6, 1e6, 1e6, 1e6], 800), 1);
});

test('npcEtaHours stops a resource at its storage cap', () => {
  // wood fills in 0.5h; afterwards only clay/iron/crop grow (300/h).
  // need 1000: after 0.5h total = 700 + 0.5*400 = 900, remaining 100 at 300/h.
  close(w.npcEtaHours([450, 100, 100, 50], [100, 100, 100, 100], [500, 500, 500, 500], 1000), 0.5 + 100 / 300);
});

test('npcEtaHours stops negative crop at zero', () => {
  // crop drains to 0 in 1h; then wood alone at 100/h.
  // after 1h total = 200 (wood), need 500 => +3h.
  close(w.npcEtaHours([100, 0, 0, 100], [100, 0, 0, -100], [1e6, 1e6, 1e6, 1e6], 500), 4);
});

test('npcEtaHours returns 0 when affordable and Infinity when unreachable', () => {
  assert.equal(w.npcEtaHours([500, 0, 0, 0], [10, 0, 0, 0], [1e6, 1e6, 1e6, 1e6], 400), 0);
  assert.equal(w.npcEtaHours([0, 0, 0, 0], [0, 0, 0, -5], [1e6, 1e6, 1e6, 1e6], 400), Infinity);
  assert.equal(w.npcEtaHours([100, 100, 100, 100], [10, 10, 10, 10], [100, 100, 100, 100], 500), Infinity);
});

test('readPageResources reads the game inline resources script', () => {
  const page = load(`<script type="text/javascript">
    var resources = {
        production: {"l1": 428,"l2": 535,"l3": 658,"l4": -54,"l5": 379},
        storage: {"l1": 11800,"l2": 11799,"l3": 11800,"l4": 11800},
        maxStorage: {"l1": 11800,"l2": 11800,"l3": 11800,"l4": 9600}
    };
</script>`);
  const r = page.readPageResources();
  assert.deepEqual([...r.prod], [428, 535, 658, -54]);
  assert.deepEqual([...r.caps], [11800, 11800, 11800, 9600]);
  assert.equal(w.readPageResources(), null);
  assert.equal(load('<script>var resources = { production: {"l1": "x"} };</script>').readPageResources(), null);
});

test('readStorageCaps reads warehouse and granary from stockBar', () => {
  const page = load(`<div id="stockBar">
    <div class="warehouse"><div class="capacity"><div class="value">‭12.000‬</div></div></div>
    <div class="granary"><div class="capacity"><div class="value">9,600</div></div></div></div>`);
  assert.deepEqual([...page.readStorageCaps()], [12000, 12000, 12000, 9600]);
  assert.deepEqual([...w.readStorageCaps()], [Infinity, Infinity, Infinity, Infinity]);
});

test('formatNpcCountdown shows hours and minutes, rounded up', () => {
  assert.equal(w.formatNpcCountdown(0), '0m');
  assert.equal(w.formatNpcCountdown(1), '1m');
  assert.equal(w.formatNpcCountdown(45 * 60000), '45m');
  assert.equal(w.formatNpcCountdown(60 * 60000), '1h 0m');
  assert.equal(w.formatNpcCountdown((2 * 60 + 14) * 60000 + 1), '2h 15m');
  assert.equal(w.formatNpcCountdown(-5000), '0m');
});
