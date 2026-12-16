const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function setup(files = ['constants.js', 'utils.js', 'analyzer.js'], extra = {}) {
  const { document } = parseHTML('<html><body></body></html>');
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout: () => 0, clearTimeout: () => {}, console, ...extra });
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  return code => vm.runInContext(code, context);
}
const json = value => JSON.parse(JSON.stringify(value));

const TT = '{ id: "u24", name: "TT", cav: true, atk: 100, spd: 19, cost: [350, 450, 230, 60] }';
const HERO = '{ off: 7035, dmgRed: 3, speed: 14, mounted: true }';
// 6 snakes, 2 bears, 2 tigers: u33, u37, u39
const SNAKES = '{ x: 3, y: 0, animals: [{ id: 33, count: 6 }, { id: 37, count: 2 }, { id: 39, count: 2 }] }';

test('Safe with a hero sends hero + 1 unit when it fits, not "no clear"', () => {
  const run = setup();
  const plan = run(`calculateOptimalTroopCount(${SNAKES}, ${TT}, 0, 0, 0, 0, ${HERO}, 1, 91)`);
  assert.equal(plan.count, 1);
  const m = run(`calculateTroopMetrics(${SNAKES}, [{ unit: ${TT}, count: 1, smithyLvl: 0 }], 0, 0, 0, ${HERO}, null)`);
  assert.ok(m.netRes > 0 && m.heroHpLoss <= 91);
  // With a send cap the Safe plan still exists.
  const capped = run(`calculateOptimalTroopCount(${SNAKES}, ${TT}, 0, 0, 0, 0, ${HERO}, 1, 91, 100)`);
  assert.ok(capped.count >= 1);
});

test('without a hero the lone unit must still survive', () => {
  const run = setup();
  const plan = run(`calculateOptimalTroopCount({ x: 0, y: 0, animals: [{ id: 33, count: 2 }] }, ${TT}, 0, 0, 0, 0, null, 1)`);
  assert.ok(plan.count == null || plan.count > plan.lostCount);
});

test('the hero HP cap still rules out a send with a hero', () => {
  const run = setup();
  const weak = '{ off: 200, dmgRed: 0, speed: 14, mounted: true }';
  const plan = run(`calculateOptimalTroopCount(${SNAKES}, ${TT}, 0, 0, 0, 0, ${weak}, 4, 5)`);
  assert.ok(plan.count == null || run(`calculateTroopMetrics(${SNAKES}, [{ unit: ${TT}, count: ${plan.count}, smithyLvl: 0 }], 0, 0, 0, ${weak}).heroHpLoss`) <= 5);
});

const spawn = (run, bonus, animals, minutes = 22) =>
  json(run(`arrivalAnimals({ x: 0, y: 0, bonus: ${JSON.stringify(bonus)}, animals: ${JSON.stringify(animals)} }, ${minutes}, 1)`));

test('the forecast spawns the next stronger usual animal of the oasis type', () => {
  const run = setup();
  // Crop 25%: rat, snake, bear, tiger. Strongest seen is a snake, so a bear spawns (11 min timer).
  const crop = spawn(run, '4:25', [{ id: 31, count: 7 }, { id: 33, count: 5 }]);
  assert.equal(crop.species, 37);
  assert.equal(crop.reserve, 2);
  assert.deepEqual(crop.animals.at(-1), { id: 37, count: 2 });
  // Crop 50%: rat, snake, crocodile, tiger. A tiger is followed by a crocodile (stronger on average).
  assert.equal(spawn(run, '4:50', [{ id: 39, count: 1 }]).species, 38);
  // Lumber 25%: boar, wolf, bear. A boar is followed by a wolf.
  assert.equal(spawn(run, '1:25', [{ id: 35, count: 3 }]).species, 36);
});

test('the forecast keeps the strongest seen animal when nothing usual is stronger', () => {
  const run = setup();
  assert.equal(spawn(run, '1:25', [{ id: 37, count: 2 }]).species, 37);
  assert.equal(spawn(run, '4:50', [{ id: 38, count: 1 }]).species, 38);
});

test('rare spawns are ignored: an elephant is never forecast, and a rare seen animal is not replaced by a weaker one', () => {
  const run = setup();
  for (const bonus of ['1:25', '2:25', '3:25', '4:25', '4:50', '1:25,4:25', '2:50']) {
    assert.ok(![...json(run(`oasisUsualAnimals(${JSON.stringify(bonus)})`))].includes(40), bonus);
  }
  assert.equal(spawn(run, '4:25', [{ id: 40, count: 1 }]).species, 40);
});

test('the oasis type comes from the stored bonus when the oasis carries none', () => {
  const run = setup();
  run(`oasisBonuses.set('5|5', '1:25,4:25')`);
  const r = json(run(`arrivalAnimals({ x: 5, y: 5, animals: [{ id: 35, count: 1 }] }, 20, 0)`));
  assert.equal(r.species, 36);
  // Unknown type: the old rule, the seen species adding the most defence.
  const unknown = json(run(`arrivalAnimals({ x: 9, y: 9, animals: [{ id: 32, count: 2 }, { id: 35, count: 2 }] }, 13, 1)`));
  assert.equal(unknown.species, 32);
});

test('the size is decided by loss percentage; no extra-size search remains', () => {
  const run = setup();
  assert.equal(run('typeof ROUNDING_STEPS'), 'undefined');
  const oasis = '{ x: 0, y: 0, animals: [{ id: 37, count: 3 }] }';
  const one = `[{ unit: ${TT}, count: 1, smithyLvl: 0 }]`;
  const fit = run(`minimumScale(${oasis}, ${one}, null, getRiskThresholds(4), 0, 0)`);
  assert.ok(fit.lossRate <= 1 - 1 / fit.scale);
  // One size smaller does not fit the percentage rule.
  if (fit.scale > 1) {
    const smaller = run(`(() => { const t = [{ unit: ${TT}, count: ${fit.scale - 1}, smithyLvl: 0 }];
      const d = oasisDefense(${oasis}.animals, 1); return raidExchange(teamAttack(t, null).total, d); })()`);
    assert.ok(!smaller.won || smaller.lossFrac > 1 - 1 / (fit.scale - 1));
  }
});

// 7 rats, 5 snakes, 5 crocodiles, 1 tiger on a crop 50% oasis.
const GARRISON = '{ x: 6, y: 0, animals: [{ id: 31, count: 7 }, { id: 33, count: 5 }, { id: 38, count: 5 }, { id: 39, count: 1 }] }';

test('the troop plan depends only on its inputs, not on earlier risk changes', () => {
  const run = setup();
  run(`oasisBonuses.set('6|0', '4:50')`);
  const snapshot = (risk, hero, cap) => json(run(`(() => {
    const oasis = ${GARRISON};
    const before = JSON.stringify(oasis);
    const p = calculateOptimalTroopCount(oasis, ${TT}, 0, 0, 0, 0, ${hero}, ${risk}, 91, ${cap});
    const m = p.count == null ? null : calculateTroopMetrics(oasis, [{ unit: ${TT}, count: p.count, smithyLvl: 0 }], 0, 0, 0, ${hero}, p.arrival);
    return { count: p.count, lost: p.lostCount, net: m?.netRes, def: m?.defense, mutated: before !== JSON.stringify(oasis) };
  })()`));
  for (const hero of ['null', HERO, '{ off: 1500, dmgRed: 3, speed: 14, mounted: true }']) {
    for (const cap of ['undefined', '3600', '2800']) {
      const fresh = [1, 2, 3, 4].map(r => snapshot(r, hero, cap));
      for (const order of [[3, 1, 3], [1, 4, 1, 3], [4, 3, 2, 1, 2, 3]]) {
        order.forEach(r => snapshot(r, hero, cap));
        for (const r of [1, 2, 3, 4]) assert.deepEqual(snapshot(r, hero, cap), fresh[r - 1], `${hero} cap ${cap} risk ${r}`);
      }
      assert.ok(fresh.every(f => !f.mutated));
    }
  }
});

// The "Units needed" box in the map tile dialog.
test('the Units needed box redraws when the hero mount or oasis type changes', () => {
  const { document } = parseHTML('<html><body></body></html>');
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  // linkedom lacks the table helpers clear-calc.js uses.
  const make = tag => document.createElement(tag);
  const section = (table, tag) => {
    const part = make(tag);
    table.appendChild(part);
    part.insertRow = () => {
      const row = make('tr');
      part.appendChild(row);
      row.insertCell = () => { const cell = make('td'); row.appendChild(cell); return cell; };
      return row;
    };
    return part;
  };
  const createElement = document.createElement.bind(document);
  document.createElement = tag => {
    const el = createElement(tag);
    if (String(tag).toLowerCase() === 'table') {
      el.createTHead = () => section(el, 'thead');
      el.createTBody = () => section(el, 'tbody');
    }
    return el;
  };
  let frame = null;
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location }, URL,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    setTimeout: () => 0, clearTimeout: () => {}, console, setInterval: () => 0, getVillages: () => [],
    MutationObserver: class { observe() {} }, requestAnimationFrame: fn => { frame = fn; } });
  for (const file of ['constants.js', 'utils.js', 'analyzer.js', 'clear-calc.js'])
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  const flush = () => { const f = frame; frame = null; f?.(); };
  document.body.innerHTML = `<script>var d = {"village": {"tribeId": 3}};</script>
    <input id="_vptroop-hero" type="checkbox" checked><input id="_vphero-off" value="7035"><input id="_vpdmg-red" value="3">
    <input id="_vpspeed" value="14"><input id="_vpmax-hp" value="100"><input id="_vprisk" value="1">
    <input id="_vpdebug-log"><input id="_vphero-mounted" value="1"><input id="_vphero-map" value="0">
    <div id="tileDetails" class="oasis"><div class="titleInHeader">(3|0)</div>
    <table id="troop_info"><tr><td class="ico"><i class="unit u33"></i></td><td class="val">6</td></tr>
    <tr><td class="ico"><i class="unit u37"></i></td><td class="val">2</td></tr>
    <tr><td class="ico"><i class="unit u39"></i></td><td class="val">2</td></tr></table></div>`;
  const box = () => document.querySelector('._vpclear');
  const touch = () => { document.dispatchEvent(new CustomEvent('change')); flush(); };
  touch();
  assert.ok(box(), document.getElementById('_vpdebug-log').value);
  const first = box();
  touch();
  assert.equal(box(), first);                       // unchanged inputs keep the box
  document.getElementById('_vphero-mounted').value = '0';
  touch();
  assert.notEqual(box(), first);                    // programmatic hero sync redraws it
  const second = box();
  document.getElementById('_vphero-map').value = '2';
  touch();
  assert.notEqual(box(), second);
  const third = box();
  vm.runInContext(`oasisBonuses.set('3|0', '4:25')`, context);
  touch();
  assert.notEqual(box(), third);                    // oasis type loaded after refresh redraws it
});
