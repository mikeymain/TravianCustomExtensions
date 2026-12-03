const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { worker, root } = require('./helpers/travalarm-worker.cjs');

const queue = `<div id="build" class="gid20 level3"><table class="under_progress"><tbody>
  <tr><td class="desc"><img class="unit u24">3 Theutates Thunders</td>
      <td class="dur"><span class="timer" value="71">1:10</span></td></tr>
  <tr><td class="desc"><img class="unit u25">2 Druidriders</td>
      <td class="dur"><span class="timer" value="111">1:50</span></td></tr>
  <tr class="next"><td colspan="3">Next soldier will be ready in
      <span class="timer" value="11">0:10</span>.</td></tr>
</tbody></table></div>`;

function loadPage(html) {
  const dom = new JSDOM(html, {
    url: 'https://s1.travian.com/building?id=20',
    runScripts: 'outside-only',
  });
  const messages = [];
  dom.window.chrome = {
    runtime: { sendMessage: m => messages.push(m) },
    storage: { onChanged: { addListener() {} } },
  };
  const ctx = dom.getInternalVMContext();
  for (const file of ['state.js', 'icons.js', 'helpers.js', 'fetchers.js', 'scanners.js', 'ui.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), ctx);
  }
  return { dom, ctx, messages };
}

test('building scan records batch counts and the next unit time', () => {
  const { dom, ctx, messages } = loadPage(queue);
  try {
    vm.runInContext('scanTrainingBuilding("Home")', ctx);
    const alarm = structuredClone(messages[0].buildings[0]);
    assert.match(alarm.name, /^🎓 Stable \(Home\)/);
    assert.equal(alarm.delay, 110000);
    assert.deepEqual(alarm.unitBatches, [
      { count: 3, endOffset: 40000, interval: 30000 },
      { count: 2, endOffset: 0, interval: 20000 },
    ]);
    const counts = [110000, 100001, 100000, 70000, 40000, 20000, 0];
    ctx.alarm = alarm;
    ctx.remaining = counts;
    assert.deepEqual(Array.from(vm.runInContext(
      'remaining.map(ms => countTrainingUnits(alarm.unitBatches, ms))', ctx,
    )), [5, 5, 4, 3, 2, 1, 0]);
    assert.deepEqual(Array.from(vm.runInContext(
      'remaining.map(ms => nextTrainingUnitMs(alarm.unitBatches, ms))', ctx,
    )), [10000, 1, 30000, 30000, 20000, 20000, null]);
    assert.deepEqual(Array.from(vm.runInContext(
      '[110000, 20000, 0].map(ms => trainingUnitsText(alarm.unitBatches, ms))', ctx,
    )), [' 5 units remain', ' 1 unit remains', ' 0 units remain']);
    assert.deepEqual(Array.from(vm.runInContext(
      '[110000, 20000, 0].map(ms => trainingNextText(alarm.unitBatches, ms))', ctx,
    )), ['next unit 0:10', '', '']);
  } finally { dom.window.close(); }
});

test('overview refresh preserves details for the same queue and clears stale details for a changed queue', async () => {
  const w = await worker();
  const alarm = { name: '🎓 Stable (Home) [s1]', delay: 110000, customType: 'training' };
  const unitBatches = [{ count: 3, endOffset: 0, interval: 30000 }];
  const refresh = b => w.send({ type: 'REFRESH_ALARMS', buildings: [b] });
  await refresh({ ...alarm, unitBatches });
  assert.deepEqual(w.data._w4a[0].unitBatches, unitBatches);
  await w.tick(10000);
  await refresh({ ...alarm, delay: 101000 });
  assert.deepEqual(w.data._w4a[0].unitBatches, unitBatches);
  assert.equal(w.data._w4a[0].scheduledTime - w.now(), 100000);
  await refresh({ ...alarm, delay: 130000 });
  assert.equal(w.data._w4a[0].unitBatches, undefined);
  assert.equal(w.data._w4a.length, 1);
});
