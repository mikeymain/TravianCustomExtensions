const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');

function load(file, name) {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
  return ctx[name];
}

const D = load('features/npc-split/data.js', 'TravianQoLNpcData');
const Smithy = load('features/smithy-efficiency/core.js', 'TravianQoLSmithy');
const Build = load('features/build-order/core.js', 'TravianQoLBuildOrder');
const plain = (a) => [...a];
const building = (gid) => D.BUILDINGS.find((b) => b.gid === gid);

test('six tribes with ten units each, bases match game ids', () => {
  assert.deepEqual(plain(D.TRIBES), ['romans', 'teutons', 'gauls', 'egyptians', 'huns', 'spartans']);
  assert.deepEqual({ ...D.TRIBE_BASE }, { romans: 1, teutons: 11, gauls: 21, egyptians: 51, huns: 61, spartans: 71 });
  for (const t of D.TRIBES) assert.equal(D.UNITS[t].length, 10, t);
});

test('every unit and building cost is four positive integers', () => {
  const rows = [
    ...D.TRIBES.flatMap((t) => D.UNITS[t].map((u) => [`${t}/${u.name}`, u.cost])),
    ...D.BUILDINGS.map((b) => [b.name, b.cost]),
  ];
  for (const [label, cost] of rows) {
    assert.equal(cost.length, 4, label);
    // Earth Wall costs no iron in T4.
    const min = label === 'Earth Wall' ? 0 : 1;
    cost.forEach((c) => assert.ok(Number.isInteger(c) && c >= min, `${label}: ${c}`));
  }
});

test('spot checks', () => {
  assert.deepEqual(plain(D.UNITS.gauls[3].cost), [350, 450, 230, 60]);
  assert.equal(D.UNITS.gauls[3].name, 'Theutates Thunder');
  assert.deepEqual(plain(D.UNITS.romans[0].cost), [120, 100, 150, 30]);
  assert.deepEqual(plain(building(1).cost), [40, 100, 50, 60]);
  assert.equal(building(1).name, 'Woodcutter');
  assert.equal(building(10).k, 1.28);
});

test('settler and chief sit at indexes 9 and 8 with game totals', () => {
  const sum = (c) => c.reduce((a, b) => a + b, 0);
  for (const t of D.TRIBES) {
    assert.equal(D.UNITS[t][9].name, 'Settler', t);
    assert.ok(sum(D.UNITS[t][8].cost) > 100000, `${t} chief`);
  }
  assert.equal(sum(D.UNITS.spartans[9].cost), 19995);
  assert.equal(sum(D.UNITS.spartans[8].cost), 114290);
  assert.equal(sum(D.UNITS.romans[8].cost), 140450);
});

test('units 0-7 equal smithy-efficiency data', () => {
  for (const t of Object.keys(Smithy.TRIBES)) {
    Smithy.TRIBES[t].forEach((row, i) => {
      assert.equal(D.UNITS[t][i].name, row[0], `${t}[${i}] name`);
      assert.deepEqual(plain(D.UNITS[t][i].cost), plain(row.slice(5, 9)), `${t}[${i}] cost`);
    });
  }
});

test('buildings equal build-order data', () => {
  for (const [gid, f] of Object.entries(Build.FIELDS)) {
    assert.deepEqual(plain(building(Number(gid)).cost), plain(f.cost), `field ${gid}`);
    assert.equal(building(Number(gid)).name, f.name);
    assert.equal(building(Number(gid)).k, 1.67);
  }
  for (const [gid, b] of Object.entries(Build.BOOSTS)) {
    assert.deepEqual(plain(building(Number(gid)).cost), plain(b.cost), `boost ${gid}`);
    assert.equal(building(Number(gid)).k, b.k);
    assert.equal(building(Number(gid)).maxLevel, 5);
  }
  const m = Build.MANSION;
  // T4 cost (kirilloid t4), shared with build-order.
  assert.deepEqual(plain(building(m.gid).cost), plain(m.cost));
  assert.deepEqual(plain(m.cost), [80, 120, 70, 90]);
  assert.equal(building(m.gid).k, m.k);
});

test('smithy level 2 cost matches smithy-efficiency table', () => {
  const s = building(13);
  const total = s.cost.map((c) => Math.round((c * s.k) / 5) * 5).reduce((a, b) => a + b, 0);
  assert.equal(total, 1395);
});

test('gids unique, sorted by name', () => {
  const gids = D.BUILDINGS.map((b) => b.gid);
  assert.equal(new Set(gids).size, gids.length);
  const names = plain(D.BUILDINGS.map((b) => b.name));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  for (const b of D.BUILDINGS) assert.ok(b.k > 1 && b.maxLevel >= 5, b.name);
});

test('module.exports mirrors the global', () => {
  const m = { exports: {} };
  const ctx = { module: m };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'features/npc-split/data.js'), 'utf8'), ctx);
  assert.equal(m.exports, ctx.TravianQoLNpcData);
});

test('TRIBE_BUILDINGS maps each tribe to its own buildings', () => {
  const D = require(path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'npc-split', 'data.js'));
  const gids = new Set(D.BUILDINGS.map((b) => b.gid));
  assert.deepEqual(Object.keys(D.TRIBE_BUILDINGS).sort(), [...D.TRIBES].sort());
  for (const list of Object.values(D.TRIBE_BUILDINGS)) list.forEach((g) => assert.ok(gids.has(g), `gid ${g}`));
  assert.deepEqual(D.TRIBE_BUILDINGS.gauls, [33, 36]);
  assert.deepEqual(D.TRIBE_BUILDINGS.teutons, [32, 35]);
});
