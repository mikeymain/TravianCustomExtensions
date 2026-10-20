const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function setup() {
  const { document } = parseHTML('<html><body><input id="_vpmode" value="GRID"></body></html>');
  const timers = new Map();
  let timerId = 0;
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    console,
  });
  for (const file of ['constants.js', 'utils.js', 'scanner.js', 'coverage.js', 'storage.js', 'analyzer.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext('var __renders = 0; renderResults = () => { __renders++; }; updateDBCount = () => {}; updateServerTypeBadge = () => {};', context);
  const run = code => vm.runInContext(code, context);
  return { run, context, flush: () => { const p = [...timers.values()]; timers.clear(); p.forEach(fn => fn()); } };
}
const animals = '<table><tr><td><img class="unit u31"></td><td class="val">12</td></tr></table>';

test('a tile that throws still saves and renders the tiles processed before it', () => {
  const s = setup();
  s.run(`const __inspect = inspectOasisTile;
    inspectOasisTile = (t) => { if (t.position.x === 99) throw new Error('bad tile'); return __inspect(t); };`);
  const tiles = [
    { position: { x: 25, y: 56 }, title: '{k.fo}', text: animals },
    { position: { x: 99, y: 56 }, title: '{k.fo}', text: animals },
  ];
  assert.throws(() => s.run(`analyzeTiles(${JSON.stringify(tiles)})`), /bad tile/);
  assert.equal(s.run('resultsMap.has("25|56")'), true);
  s.flush();
  assert.ok(s.run('__renders') > 0, 'results were rendered');
});

test('Fetch Troops treats an error page or login redirect as a failure, not as zero troops', async () => {
  const s = setup();
  const page = (ok, url, status = 200) => async () => ({ ok, status, url, text: async () => '<html><body></body></html>' });
  s.context.fetch = page(false, 'https://ts6.x1.europe.travian.com/build.php?gid=16&tt=1', 502);
  await assert.rejects(s.run('fetchVillageTroops("1")'), /unavailable/);
  s.context.fetch = page(true, 'https://ts6.x1.europe.travian.com/login.php');
  await assert.rejects(s.run('fetchVillageTroops("1")'), /unavailable/);
  s.context.fetch = page(true, 'https://ts6.x1.europe.travian.com/build.php?gid=16&tt=1');
  assert.deepEqual(JSON.parse(JSON.stringify(await s.run('fetchVillageTroops("1")'))), {});
});
