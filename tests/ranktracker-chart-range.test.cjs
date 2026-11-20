const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../extensions/TravianRankTracker');
const ctx = vm.createContext({ console, chrome: { storage: { local: {} }, runtime: {} } });
for (const f of ['utils.js', 'popup/format.js', 'popup/metrics.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);
const H = 3_600_000;

test('smoothSeries averages neighbours and keeps gaps', () => {
  const out = run('smoothSeries([0, 10, 0, null, 6], 1)');
  assert.deepEqual([...out], [5, 3.3, 5, null, 6]);
});

test('rangeWindow covers the last N hours from the newest point', () => {
  const ts = JSON.stringify([0, 1, 2, 3, 4, 5, 6].map(h => h * H));
  assert.deepEqual({ ...run(`rangeWindow(${ts}, 3)`) }, { min: 3, max: 6 });
  assert.deepEqual({ ...run(`rangeWindow(${ts}, 168)`) }, { min: 0, max: 6 });
});

test('rangeWindow keeps at least two points', () => {
  const ts = JSON.stringify([0, 24 * H, 48 * H]);
  assert.deepEqual({ ...run(`rangeWindow(${ts}, 3)`) }, { min: 1, max: 2 });
  assert.equal(run('rangeWindow([5], 3)'), null);
});
