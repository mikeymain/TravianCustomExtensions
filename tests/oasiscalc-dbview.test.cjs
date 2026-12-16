const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function loadDbView() {
  const { document } = parseHTML('<html><body></body></html>');
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, location, window: { location }, URL, console,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout, clearTimeout,
  });
  for (const file of ['constants.js', 'utils.js', 'scanner.js', 'db-view.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return code => vm.runInContext(code, context);
}

function loadBackground() {
  const listeners = [];
  const created = [];
  const context = vm.createContext({ URL, console, Math, Promise,
    setTimeout: fn => { fn(); return 0; },
    chrome: { runtime: { id: 'self', onMessageExternal: { addListener() {} }, onMessage: { addListener: fn => listeners.push(fn) } },
      tabs: { create: async opts => { created.push(opts); return opts; } }, storage: { local: { get: async () => ({}) } } },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context, { filename: 'background.js' });
  return { run: code => vm.runInContext(code, context), listeners, created };
}

const NOW = 1_000_000_000_000;
const setupRows = run => run(`
  const results = new Map([
    ['1|0', { x: 1, y: 0, animals: [{ id: 31, count: 10 }], scannedAt: ${NOW - 60e3} }],
    ['5|0', { x: 5, y: 0, animals: [{ id: 36, count: 2 }, { id: 37, count: 1 }], scannedAt: ${NOW - 3 * 3600e3} }],
  ]);
  const bonuses = new Map([['1|0', '4:25'], ['5|0', '1:25,4:25'], ['-3|0', '2:25']]);
  var rows = buildDbRows(['1|0', '5|0', '-3|0', '20|0'], results, bonuses, { x: 0, y: 0 });
`);

test('parseCoordInput accepts game formats and rejects off-map input', () => {
  const run = loadDbView();
  assert.deepEqual({ ...run('parseCoordInput("(12|-34)")') }, { x: 12, y: -34 });
  assert.deepEqual({ ...run('parseCoordInput("12/−34")') }, { x: 12, y: -34 });
  assert.equal(run('parseCoordInput("201|0")'), null);
  assert.equal(run('parseCoordInput("abc")'), null);
});

test('database rows filter by radius, type, garrison state, age and search text', () => {
  const run = loadDbView();
  setupRows(run);
  const keys = expr => [...run(`${expr}.map(r => r.key)`)];
  const f = extra => `filterDbRows(rows, Object.assign({ query: '', type: 'any', state: 'all', radius: 0, maxAge: Infinity }, ${extra}), ${NOW})`;
  assert.deepEqual(keys(f('{ radius: 5 }')), ['1|0', '5|0', '-3|0']);
  assert.deepEqual(keys(f('{ type: "4" }')), ['1|0', '5|0']);
  assert.deepEqual(keys(f('{ type: "none" }')), ['20|0']);
  assert.deepEqual(keys(f('{ state: "animals" }')), ['1|0', '5|0']);
  assert.deepEqual(keys(f('{ state: "nodata" }')), ['-3|0', '20|0']);
  assert.deepEqual(keys(f('{ maxAge: 3600e3 }')), ['1|0']);
  assert.deepEqual(keys(f('{ query: "bear" }')), ['5|0']);
  assert.deepEqual(keys(f('{ query: "-3|" }')), ['-3|0']);
});

test('crop filter also matches 25% resource + 25% crop and 50% crop oases', () => {
  const run = loadDbView();
  run(`var rows = buildDbRows(['1|0', '2|0', '3|0', '4|0', '5|0'], new Map(), new Map([
    ['1|0', '4:50'], ['2|0', '1:25,4:25'], ['3|0', '2:25,4:25'], ['4|0', '3:25,4:25'], ['5|0', '1:25']]), { x: 0, y: 0 });`);
  const keys = type => [...run(`filterDbRows(rows, { query: '', type: '${type}', state: 'all', radius: 0, maxAge: Infinity }).map(r => r.key)`)];
  assert.deepEqual(keys('4'), ['1|0', '2|0', '3|0', '4|0']);
  assert.deepEqual(keys('1'), ['2|0', '5|0']);
  assert.deepEqual(keys('2'), ['3|0']);
});

test('occupied state shows only oases recorded as occupied', () => {
  const run = loadDbView();
  run(`occupiedOases = new Set(['2|0']);
    var rows = buildDbRows(['1|0', '2|0', '3|0'], new Map(), new Map(), { x: 0, y: 0 });`);
  const keys = state => [...run(`filterDbRows(rows, { query: '', type: 'any', state: '${state}', radius: 0, maxAge: Infinity }).map(r => r.key)`)];
  assert.deepEqual(keys('occupied'), ['2|0']);
  assert.deepEqual(keys('all'), ['1|0', '2|0', '3|0']);
});

test('database rows sort by column with unknown values last', () => {
  const run = loadDbView();
  setupRows(run);
  const order = (key, dir) => [...run(`sortDbRows(rows, '${key}', ${dir}, ${NOW}).map(r => r.key)`)];
  assert.deepEqual(order('dist', 1), ['1|0', '-3|0', '5|0', '20|0']);
  assert.deepEqual(order('res', -1), ['1|0', '5|0', '-3|0', '20|0']);
  assert.equal(run('rows.find(r => r.key === "5|0").res'), 2 * 320 + 480);
});

test('background builds oasis tab URLs only for the sender Travian origin', () => {
  const { run } = loadBackground();
  const urls = run(`buildOasisTabUrls('https://ts6.x1.europe.travian.com/karte.php', [{ x: 1, y: -2 }, { x: 1, y: -2 }, { x: 999, y: 0 }, { x: '3', y: 4 }])`);
  assert.deepEqual([...urls], ['https://ts6.x1.europe.travian.com/position_details.php?x=1&y=-2']);
  assert.equal(run(`buildOasisTabUrls('https://evil.example/karte.php', [{ x: 1, y: 1 }])`), null);
  assert.equal(run(`buildOasisTabUrls('https://travian.com.evil.example/', [{ x: 1, y: 1 }])`), null);
  const many = run(`buildOasisTabUrls('https://ts1.travian.com/karte.php', Array.from({ length: 80 }, (_, i) => ({ x: i, y: 0 })))`);
  assert.equal(many.length, 50);
});

test('background opens tabs in the background next to the sender and rejects foreign senders', async () => {
  const { listeners, created } = loadBackground();
  const listener = listeners[0];
  const replies = [];
  listener({ type: 'oasiscalc:openOases', coords: [{ x: 1, y: 1 }] }, { id: 'other', tab: { url: 'https://ts1.travian.com/' } }, r => replies.push(r));
  assert.equal(replies[0].ok, false);
  listener({ type: 'oasiscalc:openOases', coords: [{ x: 1, y: 1 }, { x: 2, y: 2 }] },
    { id: 'self', tab: { url: 'https://ts1.travian.com/karte.php', index: 4, windowId: 9 } }, r => replies.push(r));
  assert.equal(replies[1].ok, true);
  assert.equal(replies[1].count, 2);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(created.map(c => [c.url, c.active, c.index, c.windowId]), [
    ['https://ts1.travian.com/position_details.php?x=1&y=1', false, 5, 9],
    ['https://ts1.travian.com/position_details.php?x=2&y=2', false, 6, 9],
  ]);
});
