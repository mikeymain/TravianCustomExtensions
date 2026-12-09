const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const scripts = manifest.content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));
const sidebar = `<div class="villageList"><div class="listEntry"><span class="name">Home</span>
  <span class="coordinatesGrid"><span class="coordinateX">(12</span><span class="coordinateY">-3)</span></span></div></div>`;

function harness(urlPath, body, stored = {}) {
  const dom = new JSDOM(`<html><body>${body}</body></html>`, { url: `https://ts1.x1.europe.travian.com${urlPath}`, runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, gets = [], sets = [], messages = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
    gets.push(keys);
    const list = Array.isArray(keys) ? keys : [keys];
    const out = Object.fromEntries(list.filter(k => k in local).map(k => [k, local[k]]));
    return cb ? cb(out) : Promise.resolve(out);
  };
  w.chrome = {
    storage: {
      sync: { get: (k, cb) => cb({}) },
      local: { get, set: (o, cb) => { sets.push(o); Object.assign(local, o); cb?.(); return Promise.resolve(); } },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage(message) { messages.push(message); } },
  };
  w.browser = w.chrome;
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, gets, sets, messages, close: () => w.close() };
}

test('the build guide loader starts as soon as the document is parsed', () => {
  const entry = manifest.content_scripts.find(({ js }) => js.includes('features/build-order/index.js'));
  assert.equal(entry.run_at, 'document_end');
  assert.ok(entry.js.indexOf('content.js') > entry.js.indexOf('features/build-order/index.js'));
});

test('a plain page does not load loot settings', async () => {
  const h = harness('/dorf2.php', sidebar);
  try {
    await wait(50);
    assert.ok(!h.gets.some(k => Array.isArray(k) && k.some(x => String(x).startsWith('tlw_'))), 'loot settings untouched');
  } finally { h.close(); }
});

test('village snapshot is written once, and not rewritten when unchanged', async () => {
  const h1 = harness('/dorf2.php', sidebar);
  await wait(700);
  const writes = h1.sets.filter(o => o['travianQoL.villages']);
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0]['travianQoL.villages'].list)), [{ name: 'Home', x: 12, y: -3 }]);
  const stored = { 'travianQoL.villages': writes[0]['travianQoL.villages'] };
  h1.close();
  const h2 = harness('/dorf2.php', sidebar, stored);
  try {
    await wait(700);
    assert.equal(h2.sets.filter(o => o['travianQoL.villages']).length, 0);
  } finally { h2.close(); }
});

test('loot tooltip loads settings on demand and badges the unit count', async () => {
  const h = harness('/build.php?id=39&tt=99', '', { 'tlw_tribe_ts1.x1.europe.travian.com': 'Teutons', 'tlw_auto_unit_ts1.x1.europe.travian.com': 'Clubswinger' });
  try {
    await wait(20);
    h.doc.body.insertAdjacentHTML('beforeend', '<div data-tippy-root style="visibility: hidden"><div class="tippy-content"><img class="carry">600/1000</div></div>');
    const root = h.doc.querySelector('[data-tippy-root]');
    await wait(30);
    assert.equal(root.querySelector('.tlw-tip-line'), null, 'hidden tooltip untouched');
    root.style.visibility = 'visible';
    await wait(30);
    assert.match(root.querySelector('.tlw-tip-line')?.textContent || '', /10 Clubswinger/);
  } finally { h.close(); }
});

test('right-clicking a checked farm-list row opens only checked target links', async () => {
  const farmList = `<div class="buildRallyPointFarmList"><table class="slots"><tbody>
    <tr class="slot"><td><input type="checkbox" checked></td><td class="target"><a href="/karte.php?x=4&amp;y=5">A</a></td></tr>
    <tr class="slot"><td><input type="checkbox"></td><td class="target"><a href="/karte.php?x=6&amp;y=7">B</a></td></tr>
    <tr class="slot"><td><input type="checkbox" checked></td><td class="target"><a href="/karte.php?x=8&amp;y=9">C</a></td></tr>
  </tbody></table></div>`;
  const h = harness('/build.php?gid=16&tt=99', farmList);
  try {
    await wait(30);
    const firstRow = h.doc.querySelector('tr.slot');
    firstRow.dispatchEvent(new h.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 120 }));
    const action = h.doc.querySelector('[role="menuitem"]');
    assert.match(action?.textContent || '', /Open 2 selected targets in tabs/);
    action.click();
    assert.equal(h.messages.at(-1)?.farmTargets, true);
    assert.equal(h.messages.at(-1)?.action, 'qol_open_tabs');
    assert.deepEqual(Array.from(h.messages.at(-1)?.urls || []), [
      'https://ts1.x1.europe.travian.com/karte.php?x=4&y=5',
      'https://ts1.x1.europe.travian.com/karte.php?x=8&y=9',
    ]);
    const unselected = h.doc.querySelectorAll('tr.slot')[1];
    const contextMenuEvent = new h.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    unselected.dispatchEvent(contextMenuEvent);
    assert.equal(contextMenuEvent.defaultPrevented, false);
    assert.equal(h.doc.querySelector('[role="menu"]').hidden, true);
  } finally { h.close(); }
});

test('resource full-at time survives the tooltip re-rendering its content', async () => {
  const bar = '<div id="stockBar"><div class="granary"><a class="stockBarButton"></a></div></div>';
  const h = harness('/dorf1.php', bar);
  h.w.requestAnimationFrame = cb => setTimeout(cb, 0);
  try {
    await wait(30);
    const button = h.doc.querySelector('.stockBarButton');
    h.doc.body.insertAdjacentHTML('beforeend', '<div id="tippy-1"><div class="tippy-content"><span>Full in: 1:00:00</span></div></div>');
    button.setAttribute('aria-describedby', 'tippy-1');
    await wait(30);
    const box = h.doc.querySelector('#tippy-1 .tippy-content');
    assert.match(box.querySelector('.tqol-full-at')?.textContent || '', /\(at .*\d{2}:\d{2}\)/);
    box.innerHTML = '<span>Full in: 1:00:00</span>';
    await wait(30);
    assert.equal(box.querySelectorAll('.tqol-full-at').length, 1, 'mark restored once after re-render');
    button.removeAttribute('aria-describedby');
    await wait(10);
    box.innerHTML = '<span>Full in: 1:00:00</span>';
    await wait(10);
    assert.equal(box.querySelectorAll('.tqol-full-at').length, 0, 'closed tooltip is no longer watched');
  } finally { h.close(); }
});

function routeStockBar(countdown) {
  return `<div class="villageList"><div class="listEntry active" data-did="1"><span class="name">Home</span></div></div>
  <div id="stockBar"><div class="granary"><div class="capacity"><div class="value">2,300</div></div>
  <a class="stockBarButton"><div class="value" id="l4">379</div></a></div></div>
  <div id="tippy-1"><div class="tippy-content"><span>${countdown}</span></div></div>`;
}
const routeStore = { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': { 1: { targets: { 2: { name: 'B', perDay: [2400, 2400, 2400, 2400] } } } } };

test('full-in countdown uses the net crop from the resources page table', async () => {
  const table = '<table id="production"><tbody>' + [176, 176, 166, 383].map(v => `<tr><td class="num">${v}</td></tr>`).join('') + '</tbody></table>';
  const h = harness('/dorf1.php', routeStockBar('Full in: 5:00:00') + table, routeStore);
  h.w.requestAnimationFrame = cb => setTimeout(cb, 0);
  try {
    await wait(30);
    assert.equal(h.doc.querySelectorAll('#production td.num')[3].textContent, '283');
    h.doc.querySelector('.stockBarButton').setAttribute('aria-describedby', 'tippy-1');
    await wait(30);
    assert.match(h.doc.querySelector('#tippy-1 .tippy-content').textContent, /^Full in: 6:47:17 \(at .*\)$/);
  } finally { h.close(); }
});

test('full-in countdown adds the trade-route balance on other pages', async () => {
  const h = harness('/dorf2.php', routeStockBar('Full in: 5:00:00'), routeStore);
  h.w.requestAnimationFrame = cb => setTimeout(cb, 0);
  try {
    await wait(30);
    h.doc.querySelector('.stockBarButton').setAttribute('aria-describedby', 'tippy-1');
    await wait(30);
    assert.match(h.doc.querySelector('#tippy-1 .tippy-content').textContent, /^Full in: 6:45:34 \(at .*\)$/);
  } finally { h.close(); }
});

test('full-in countdown turns into empty-in when routes take more than production', async () => {
  const store = { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': { 1: { targets: { 2: { name: 'B', perDay: [0, 0, 0, 12000] } } } } };
  const h = harness('/dorf2.php', routeStockBar('Full in: 5:00:00'), store);
  h.w.requestAnimationFrame = cb => setTimeout(cb, 0);
  try {
    await wait(30);
    h.doc.querySelector('.stockBarButton').setAttribute('aria-describedby', 'tippy-1');
    await wait(30);
    assert.match(h.doc.querySelector('#tippy-1 .tippy-content').textContent, /^Empty in: \d+:\d{2}:\d{2} \(at .*\)$/);
  } finally { h.close(); }
});

test('to-do widget appears on the renamed /resources and /village pages', async () => {
  for (const page of ['/resources', '/village', '/dorf1.php']) {
    const h = harness(page, sidebar);
    try {
      await wait(30);
      assert.ok(h.doc.getElementById('travian-todo-root'), `widget on ${page}`);
    } finally { h.close(); }
  }
  const h = harness('/report', sidebar);
  try {
    await wait(30);
    assert.equal(h.doc.getElementById('travian-todo-root'), null, 'no widget on other pages');
  } finally { h.close(); }
});

test('bounty sort runs on /building, flips direction on a second pick, keeps the scroll', async () => {
  const row = (name, bounty, dist) => `<tr class="slot"><td class="target">${name}</td>
    <td class="lastRaidBounty"><span class="value">${bounty}</span></td><td class="distance"><span>${dist}</span></td></tr>`;
  const farmList = `<div class="buildRallyPointFarmList"><table class="slots"><tbody>
    ${row('A', 100, 5)}${row('B', 300, 9)}${row('C', 200, 1)}<tr class="addTarget"><td>+</td></tr>
  </tbody></table>
  <div class="contextMenuWrapper"><div class="contextMenu sorting"><a class="bounty">Bounty</a><a class="lastRaid">Last raid</a></div></div></div>`;
  const h = harness('/building?tt=99&id=16', farmList);
  const order = () => [...h.doc.querySelectorAll('tr.slot .target')].map(td => td.textContent).join('');
  try {
    await wait(30);
    const bounty = h.doc.querySelector('a.bounty');
    bounty.click();
    assert.equal(order(), 'BCA', 'first pick: high to low');
    assert.equal(h.doc.querySelector('tbody tr:last-child').className, 'addTarget');
    assert.equal(h.doc.querySelector('tbody').style.overflowAnchor, 'none');
    bounty.click();
    assert.equal(order(), 'ACB', 'second pick: low to high');
    assert.ok(h.sets.some(o => o['travianQoL.bountySort.dir'] === 'asc'), 'direction saved');
    h.doc.querySelector('tbody').insertAdjacentHTML('afterbegin', row('D', 50, 2));
    await wait(0);
    assert.equal(order(), 'DACB', 'new rows sorted before the debounce');
    h.doc.querySelector('a.lastRaid').click();
    bounty.click();
    assert.equal(order(), 'BCAD', 'picking it fresh starts high to low again');
  } finally { h.close(); }
});

test('enabled-first toggle groups disabled slots last, keeps bounty order, persists', async () => {
  const row = (name, bounty, off) => `<tr class="slot${off ? ' disabled' : ''}"><td class="state"></td><td class="target">${name}</td>
    <td class="lastRaidBounty"><span class="value">${bounty}</span></td><td class="distance"><span>1</span></td></tr>`;
  const farmList = `<div class="buildRallyPointFarmList"><table class="slots"><thead><tr><th class="state"></th><th class="target sortable"></th></tr></thead><tbody>
    ${row('A', 100, true)}${row('B', 300, false)}${row('C', 200, true)}${row('D', 50, false)}<tr class="addTarget"><td>+</td></tr>
  </tbody></table>
  <div class="contextMenuWrapper"><div class="contextMenu sorting"><a class="bounty">Bounty</a></div></div></div>`;
  const h = harness('/building?tt=99&id=16', farmList);
  const order = () => [...h.doc.querySelectorAll('tr.slot .target')].map(td => td.textContent).join('');
  try {
    await wait(30);
    const toggle = h.doc.querySelector('th.state > div');
    assert.ok(toggle, 'toggle added to the state header');
    assert.ok(toggle.querySelector('svg.sortingArrow.inactive'), 'off by default');
    toggle.click();
    assert.equal(order(), 'BDAC', 'enabled first, current order kept within groups');
    assert.equal(h.doc.querySelector('tbody tr:last-child').className, 'addTarget');
    assert.ok(!toggle.querySelector('svg').classList.contains('inactive'), 'arrow lit while on');
    assert.ok(h.sets.some(o => o['travianQoL.enabledSort.active'] === true), 'mode saved');
    h.doc.querySelector('a.bounty').click();
    assert.equal(order(), 'BDCA', 'bounty order inside each group');
    toggle.click();
    assert.ok(h.sets.some(o => o['travianQoL.enabledSort.active'] === false), 'toggled off');
    assert.equal(h.doc.querySelector('[class*="tqol"], [data-tqol]'), null, 'no extension markers');
  } finally { h.close(); }
});

test('enabled-first mode restores from storage', async () => {
  const row = (name, off) => `<tr class="slot${off ? ' disabled' : ''}"><td class="target">${name}</td></tr>`;
  const farmList = `<div class="buildRallyPointFarmList"><table class="slots"><thead><tr><th class="state"></th></tr></thead><tbody>
    ${row('A', true)}${row('B', false)}</tbody></table></div>`;
  const h = harness('/building?tt=99&id=16', farmList, { 'travianQoL.enabledSort.active': true });
  try {
    await wait(30);
    assert.equal([...h.doc.querySelectorAll('tr.slot .target')].map(td => td.textContent).join(''), 'BA');
  } finally { h.close(); }
});

test('combat simulator shows only total resources gained after each simulation', async () => {
  const icon = (cls, v) => `<td><div class="inlineIcon "><i class="${cls}"></i><span class="value">‭${v}‬</span></div></td>`;
  const res = (r, v) => `<div class="inlineIcon resources"><i class="r${r}"></i><span class="value">${v}</span></div>`;
  const results = (lost, defLost, each) => `<div class="results"><div class="combatStatistics"><table class="transparent"><tbody>
    <tr><th>Combat strength</th>${icon('offence_medium', '1,600')}${icon('defence_medium', '380')}</tr>
    <tr><th>Resources lost</th>${icon('resources_medium', lost)}${icon('resources_medium', defLost)}</tr>
    </tbody></table><div class="additionalRewards"><span>Rewards</span><div class="resourceWrapper">${res(1, each)}${res(2, each)}${res(3, each)}${res(4, each)}</div></div></div></div>`;
  const h = harness('/building?id=16&tt=3&screen=combatSimulator', `<div id="combatSimulator">${results('3,150', '4,800', 480)}</div>`);
  const cells = sel => [...h.doc.querySelectorAll(`${sel} td .value`)].map(v => v.textContent);
  try {
    await wait(30);
    assert.deepEqual(cells('.tlw-sim-total-row'), ['1,920']);
    assert.equal(h.doc.querySelector('.tlw-net-row'), null);
    h.doc.getElementById('combatSimulator').innerHTML = results('1,000', '2,000', 1000);
    await wait(400);
    assert.equal(h.doc.querySelectorAll('.tlw-sim-total-row').length, 1, 'one total row after re-simulating');
    assert.deepEqual(cells('.tlw-sim-total-row'), ['4,000']);
    assert.equal(h.doc.querySelector('.tlw-net-row'), null);
  } finally { h.close(); }
});

test('trade routes are recorded on the marketplace and shown in the production table', async () => {
  const village = did => `<div class="villageList"><div class="listEntry village active" data-did="${did}"><span class="name">v</span></div></div>`;
  const row = n => `<tr><td class="resources"><div><div><i class="lumber_small"></i><span class="value">${n}</span></div><div><i class="clay_small"></i><span class="value">${n}</span></div><div><i class="iron_small"></i><span class="value">0</span></div><div><i class="crop_small"></i><span class="value">${n * 2}</span></div></div></td></tr>`;
  const routes = `<div id="tradeRoutes">
    <div class="tradeRouteCollection"><div class="headline"><a href="/building?id=17&t=3&newdid=200">v3</a></div>
      <form><table><tbody>${row(120).repeat(4)}${row(999).replace("<tr>", "<tr class=\"deactivated\">")}<tr><td class="addRoute">Add</td></tr></tbody></table></form></div>
    <div class="tradeRouteCollection"><div class="headline"><a href="/building?id=17&t=3&newdid=300">v1</a></div></div>
  </div>`;
  const stored = { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': { 100: { targets: { 300: { name: 'v1', perDay: [24, 0, 0, 0] } } } } };
  const market = harness('/building', village(100) + routes, stored);
  let saved;
  try {
    await wait(20);
    saved = market.sets.at(-1)['travianQoL.tradeRoutes.ts1.x1.europe.travian.com'];
    // 4 departures x 120 = 480/day to v3; collapsed v1 keeps its stored totals.
    assert.deepEqual([...saved[100].targets[200].perDay], [480, 480, 0, 960]);
    assert.deepEqual([...saved[100].targets[300].perDay], [24, 0, 0, 0]);
  } finally { market.close(); }

  const prodRows = [238, 268, 238, 3980].map(n => `<tr><td class="ico"></td><td class="res">R:</td><td class="num">&#8237;${n}&#8236;</td></tr>`).join('');
  const table = `<table id="production"><thead><tr><th colspan="4">Production per hour:</th></tr></thead><tbody>${prodRows}</tbody></table>`;
  const source = harness('/resources', '<style id="tqol-tr-hide"></style>' + village(100) + table, { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': saved });
  try {
    await wait(20);
    assert.equal(source.doc.getElementById('tqol-tr-hide'), null, 'values revealed after net is written');
    const nets = [...source.doc.querySelectorAll('#production td.num')].map(td => td.textContent);
    assert.deepEqual(nets, ['217', '248', '238', '3940']);
    assert.equal(source.doc.querySelector('#production td.num span').title, 'Production 238, trade routes −21');
    source.w.TravianQoL.features.find(f => f.id === 'trade-route-production').destroy();
    assert.equal(source.doc.querySelectorAll('.tqol-tr-net').length, 0);
    assert.equal(source.doc.querySelector('#production td.num').textContent, '‭238‬');
  } finally { source.close(); }

  const target = harness('/resources', village(200) + table, { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': saved });
  try {
    await wait(20);
    assert.equal(target.doc.querySelector('#production td.num').textContent, '258');
  } finally { target.close(); }
});

test('fill time from empty uses net production', () => {
	const dom = new JSDOM('<html><body></body></html>', { url: 'https://ts1.x1.europe.travian.com/production?t=crop', runScripts: 'outside-only' });
	vm.runInContext(fs.readFileSync(path.join(dir, 'features/trade-route-production/core.js'), 'utf8'), dom.getInternalVMContext());
	const core = dom.window.TravianQoLTradeRoutes;
	assert.equal(core.isProductionPage(), true);
	assert.equal(core.formatFillTime(37900, 5718), '6h 38m');
	assert.equal(core.formatFillTime(37900, 500), '3d 3h 48m');
	assert.equal(core.formatFillTime(37900, 0), 'Never');
	assert.equal(core.formatFillTime(37900, -5), 'Never');
	assert.equal(core.formatFillTime(0, 100), null);
	dom.window.close();
});

test('early script writes net values as soon as the table is parsed', async () => {
  const table = `<div class="villageList"><div class="listEntry active" data-did="1"></div></div><table id="production"><tbody>${
    [100, 100, 100, 100].map(n => `<tr><td class="num">${n}</td></tr>`).join('')}</tbody></table>`;
  const run = (body, local, enabled = {}) => {
    const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/resources', runScripts: 'outside-only' });
    dom.window.chrome = { storage: {
      sync: { get: (k, cb) => cb({ 'travianQoL.enabled': enabled }) },
      local: { get: (k, cb) => cb(local) },
    } };
    const ctx = dom.getInternalVMContext();
    for (const f of ['core.js', 'early.js']) vm.runInContext(fs.readFileSync(path.join(dir, 'features/trade-route-production', f), 'utf8'), ctx);
    const doc = dom.window.document;
    const out = { hidden: !!doc.getElementById('tqol-tr-hide'), first: doc.querySelector('#production td.num')?.textContent };
    dom.window.close();
    return out;
  };
  const routes = { 'travianQoL.tradeRoutes.ts1.x1.europe.travian.com': { 1: { targets: { 2: { perDay: [480, 0, 0, 0] } } } } };
  assert.deepEqual(run(table, routes), { hidden: false, first: '80' });
  assert.deepEqual(run('', routes), { hidden: true, first: undefined }, 'stays hidden until the table is parsed');
  assert.deepEqual(run(table, {}), { hidden: false, first: '100' });
  assert.deepEqual(run(table, routes, { 'trade-route-production': false }), { hidden: false, first: '100' });
});

test('production tooltip shows with no trade routes stored', async () => {
  const village = '<div class="villageList"><div class="listEntry village active" data-did="100"><span class="name">v</span></div></div>';
  const rows = [238, 268, 238, 3980].map(n => `<tr><td class="num">${n}</td></tr>`).join('');
  const h = harness('/resources', village + `<table id="production"><tbody>${rows}</tbody></table>`, {});
  try {
    await wait(20);
    const span = h.doc.querySelector('#production td.num span');
    assert.equal(span.textContent, '238');
    assert.equal(span.title, 'Production 238, trade routes 0');
  } finally { h.close(); }
});
