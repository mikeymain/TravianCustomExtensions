// Farm list troops needed: round trips at the slowest unit, copies per slot.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const FILES = ['lib/registry.js', 'features/farmlist-troops-needed/core.js', 'features/farmlist-troops-needed/index.js'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function harness(body, { host = 'ts1.x1.europe.travian.com', stored = {} } = {}) {
  const dom = new JSDOM(`<html><body><div id="content">${body}</div></body></html>`, { url: `https://${host}/build.php?id=39&gid=16&tt=99`, runScripts: 'outside-only' });
  const w = dom.window;
  const local = { ...stored };
  w.chrome = {
    storage: {
      local: { get: (k, cb) => cb(Object.fromEntries([].concat(k).filter((x) => x in local).map((x) => [x, local[x]]))), set: (o) => Object.assign(local, o) },
      onChanged: { addListener() {} },
    },
  };
  const ctx = dom.getInternalVMContext();
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, local, core: w.TravianQoLTroopsNeeded, feature: w.TravianQoL.features[0] };
}

const row = ({ units, dist, disabled = false }) =>
  `<tr class="slot${disabled ? ' disabled' : ''}"><td class="troops"><div>${units
    .map(([tribe, t, n]) => `<span><i class="unit_small tribe${tribe} t${t}"></i><span class="value">${n}</span></span>`)
    .join('')}</div></td><td class="distance"><span class="value">&#x202D;${dist}&#x202C;</span></td></tr>`;
const list = (rows, id = 7) =>
  `<div class="farmListWrapper"><div class="farmListHeader"><div class="farmListName"><div class="name">L</div></div></div><input type="hidden" data-farm-list-id="${id}"><table class="slots"><tbody>${rows}</tbody></table></div>`;

test('travel time: TS only speeds up fields beyond 20', () => {
  const { core } = harness('');
  assert.equal(core.travelSeconds(7, 7), 3600);
  assert.equal(core.travelSeconds(40, 10, 0), 4 * 3600);
  assert.equal(core.travelSeconds(40, 10, 5), (20 + 20 / 2) / 10 * 3600);
  assert.equal(core.serverTroopSpeed('ts30.x3.europe.travian.com'), 2);
  assert.equal(core.serverTroopSpeed('ts1.x1.europe.travian.com'), 1);
});

test('slot needs ceil(round trip / interval) copies, at its slowest unit', () => {
  const { doc, core } = harness(list(
    // Gaul TT (19) + phalanx (7): phalanx speed 7, 7 fields -> 1 h each way, 2 h round trip.
    row({ units: [[3, 4, 5], [3, 1, 2]], dist: '7.0' }) +
    // TT alone, 9.5 fields -> 0.5 h each way, 1 h round trip.
    row({ units: [[3, 4, 3]], dist: '9.5' }) +
    row({ units: [[3, 4, 100]], dist: '1', disabled: true }),
  ));
  const needs = core.listNeeds(doc.querySelectorAll('tr.slot'), { intervalMin: 30 });
  assert.deepEqual(JSON.parse(JSON.stringify(needs.units)), [{ tribe: 3, t: 1, count: 8 }, { tribe: 3, t: 4, count: 5 * 4 + 3 * 2 }]);
  assert.equal(needs.slots, 2);
  assert.equal(needs.longest, 7200);
  const once = core.listNeeds(doc.querySelectorAll('tr.slot'), { intervalMin: 600 });
  assert.equal(once.units.find((u) => u.t === 4).count, 8, 'interval longer than trips needs one set');
});

test('panel shows totals under the header and follows the interval input', async () => {
  const h = harness(list(row({ units: [[3, 4, 5]], dist: '19' })));
  h.feature.init();
  await wait(10);
  const panel = h.doc.querySelector('.farmListHeader + .tqol-troops-needed');
  assert.ok(panel, 'panel placed after the header');
  // 19 fields at 19/h = 2 h round trip; default 10 min -> 12 copies of 5.
  const total = () => panel.querySelector('.tqol-troops-needed-result b').textContent;
  assert.equal(total(), '60');
  const input = panel.querySelector('input');
  input.value = '60';
  input.dispatchEvent(new h.w.Event('input'));
  assert.equal(total(), '10');
  assert.equal(h.local['travianQoL.troopsNeeded'].intervals['ts1.x1.europe.travian.com|7'], 60);
  h.feature.destroy();
  assert.equal(h.doc.querySelector('.tqol-troops-needed'), null);
});
