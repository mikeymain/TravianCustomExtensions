const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '../extensions/OasisCalc/constants.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '../extensions/OasisCalc/farmlist.js'), 'utf8');
const host = 'ts6.x1.europe.travian.com';
const wait = ms => new Promise(r => setTimeout(r, ms));
const row = (label, x, y, pop, distance = 0) => `<tr class="slot"><td class="target"><a href="/karte.php?x=${x}&amp;y=${y}">${label}
  <span class="coordinates"><span class="coordinateX">(${x}</span><span class="coordinateY">${y})</span></span></a></td>
  <td class="population"><span>${pop}</span></td><td class="distance">${distance}</td></tr>`;
const lists = `<div class="buildRallyPointFarmList"><table class="slots"><tbody>
  ${row('Unoccupied oasis', 91, '\u2212' + '66', 0)}
  ${row('Occupied oasis', 93, -72, 0)}
  ${row('Unoccupied oasis', 94, -61, 0)}
  ${row('Some village', 90, -60, 312)}
</tbody></table></div>`;

function harness(urlPath, stored, content = lists) {
  const dom = new JSDOM(`<html><body>${content}</body></html>`, { url: `https://${host}${urlPath}`, runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, listeners = [];
  w.chrome = { storage: {
    local: { get: async keys => Object.fromEntries(keys.filter(k => k in local).map(k => [k, local[k]])) },
    onChanged: { addListener: fn => listeners.push(fn) },
  } };
  w.eval(script);
  const badges = () => [...w.document.querySelectorAll('tr.slot')].map(r => {
    const b = r.querySelector('._vpfl-bonus');
    return b ? [b.textContent, b.title] : null;
  });
  const update = (key, value) => { local[key] = value; listeners.forEach(fn => fn({ [key]: { newValue: value } }, 'local')); };
  return { w, badges, update, close: () => w.close() };
}

test('farm list rows show stored oasis bonuses, "?" for unseen oases, nothing for villages', async () => {
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: { '91|-66': '1:25', '93|-72': '1:25,4:25' } });
  try {
    await wait(20);
    assert.deepEqual(h.badges(), [
      ['25%', ''],
      ['25%25%', ''],
      ['?', ''],
      null,
    ]);
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus i.r4').length, 1);
    h.update(`ob_${host}`, { '91|-66': '1:25', '93|-72': '1:25,4:25', '94|-61': '4:50' });
    await wait(20);
    assert.equal(h.badges()[2][0], '50%');
    assert.equal(h.w.document.querySelector('[data-state="94|-61=4:50"]')?.dataset.tier, 'crop');
  } finally { h.close(); }
});

test('badges come back after React replaces the rows and are never duplicated', async () => {
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: { '91|-66': '1:25' } });
  try {
    await wait(20);
    const tbody = h.w.document.querySelector('tbody');
    const fresh = new JSDOM(lists).window.document.querySelector('tbody').innerHTML;
    tbody.innerHTML = fresh;
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus').length, 0);
    await wait(250);
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus').length, 3);
    await wait(250);
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus').length, 3);
  } finally { h.close(); }
});

test('oasis rows hide the population cell and widen the target cell; villages keep it', async () => {
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: { '91|-66': '1:25' } });
  try {
    await wait(20);
    const cells = [...h.w.document.querySelectorAll('tr.slot')].map(r =>
      [r.querySelector('td.target').colSpan, r.querySelector('td.population').hidden]);
    assert.deepEqual(cells, [[2, true], [2, true], [2, true], [1, false]]);
  } finally { h.close(); }
});

test('clay or iron oases (also with crop) are best, lumber wood, crop only crop', async () => {
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: { '91|-66': '2:25', '93|-72': '3:25,4:25', '94|-61': '1:50' } });
  try {
    await wait(20);
    const tiers = [...h.w.document.querySelectorAll('tr.slot')].map(r => r.querySelector('._vpfl-bonus')?.dataset.tier ?? null);
    assert.deepEqual(tiers, ['best', 'best', 'wood', null]);
  } finally { h.close(); }
});

test('other rally point tabs are left alone', async () => {
  const h = harness('/build.php?gid=16&tt=1', { [`ob_${host}`]: { '91|-66': '1:25' } });
  try {
    await wait(20);
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus').length, 0);
  } finally { h.close(); }
});


test('name sort groups same-named oases by bonus type, only while name sort is active', async () => {
  const arrow = on => `<svg class="sortingArrow${on ? '' : ' inactive'} up"></svg>`;
  const table = nameOn => `<div class="buildRallyPointFarmList"><table class="slots"><thead><tr>
    <th class="target sortable"><div>${arrow(nameOn)}</div></th><th class="distance sortable"><div>${arrow(!nameOn)}</div></th></tr></thead><tbody>
    ${row('Some village', 90, -60, 312)}
    ${row('Unoccupied oasis ‭‬', 1, 1, 0)}
    ${row('Unoccupied oasis ‭‬', 2, 2, 0)}
    ${row('Unoccupied oasis ‭‬', 3, 3, 0)}
    ${row('Unoccupied oasis ‭‬', 4, 4, 0)}
    ${row('Unoccupied oasis ‭‬', 5, 5, 0)}
  </tbody></table></div>`;
  const stored = { [`ob_${host}`]: { '1|1': '4:50', '2|2': '1:25', '3|3': '4:50', '5|5': '1:25' } };
  for (const [nameOn, expected] of [[true, ['90', '2', '5', '1', '3', '4']], [false, ['90', '1', '2', '3', '4', '5']]]) {
    const dom = new JSDOM(`<html><body>${table(nameOn)}</body></html>`, { url: `https://${host}/build.php?gid=16&tt=99`, runScripts: 'outside-only' });
    const w = dom.window;
    w.chrome = { storage: {
      local: { get: async keys => Object.fromEntries(keys.filter(k => k in stored).map(k => [k, stored[k]])) },
      onChanged: { addListener: () => {} },
    } };
    w.eval(script);
    try {
      await wait(250);
      const order = [...w.document.querySelectorAll('tr.slot td.target a')].map(a => new URL(a.href).searchParams.get('x'));
      assert.deepEqual(order, expected);
    } finally { w.close(); }
  }
});

test('name sort orders oases by distance within each bonus type', async () => {
  const arrow = '<svg class="sortingArrow up"></svg>';
  const content = `<div class="buildRallyPointFarmList"><table class="slots"><thead><tr><th class="target">${arrow}</th></tr></thead><tbody>
    ${row('Unoccupied oasis', 1, 1, 0, 12.5)}
    ${row('Unoccupied oasis', 2, 2, 0, 3.25)}
    ${row('Unoccupied oasis', 3, 3, 0, 8.75)}
    ${row('Unoccupied oasis', 4, 4, 0, 4.5)}
  </tbody></table></div>`;
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: {
    '1|1': '4:50', '2|2': '4:50', '3|3': '1:25', '4|4': '1:25',
  } }, content);
  try {
    await wait(250);
    const order = [...h.w.document.querySelectorAll('tr.slot td.target a')]
      .map(a => new URL(a.href).searchParams.get('x'));
    assert.deepEqual(order, ['4', '3', '2', '1']);
  } finally { h.close(); }
});

test('animal counts follow saved scans, including incomplete and removed observations', async () => {
  const key = 'sc_' + host;
  const scan = { x: 91, y: -66, scannedAt: Date.now(), animals: [{ id: 31, count: 8 }, { id: 36, count: 3 }] };
  const h = harness('/build.php?gid=16&tt=99', { [key]: [['91|-66', scan]] });
  const labels = () => [...h.w.document.querySelectorAll('._vpfl-animals')].map(el => el.textContent);
  try {
    await wait(20);
    assert.deepEqual(labels(), ['×8×3', 'None', 'None']);
    h.update(key, [['91|-66', { ...scan, observationIncomplete: true }]]);
    await wait(20);
    assert.equal(labels()[0], '×8×3 · last known');
    h.update(key, []);
    await wait(20);
    assert.equal(labels()[0], 'None');
  } finally { h.close(); }
});

test('hovering an oasis shows one tooltip listing its animals and whole-oasis defence', async () => {
  const scan = { x: 91, y: -66, scannedAt: Date.now(), animals: [{ id: 31, count: 8 }, { id: 36, count: 3 }] };
  const h = harness('/build.php?gid=16&tt=99', { ['sc_' + host]: [['91|-66', scan]] });
  try {
    await wait(20);
    const doc = h.w.document;
    const rows = [...doc.querySelectorAll('._vpfl-row')];
    assert.deepEqual(rows.map(r => r.title), ['Inf def 450||Rat ×8<br>Wolf ×3', 'Inf def 10', 'Inf def 10']);
    assert.equal(doc.querySelectorAll('._vpfl-row [title]').length, 0);
    rows[0].title = '';
    h.update('sc_' + host, [['91|-66', scan]]);
    await wait(20);
    assert.equal(doc.querySelector('._vpfl-row').title, '', 'stripped title is not re-added');
  } finally { h.close(); }
});

const defenceTable = (troops = '') => '<table class="slots"><thead><tr><th class="target sortable">Target</th></tr></thead><tbody>' +
  [1, 2, 3].map(x => row('Oasis', x, 0, 0).replace('</tr>', `<td class="troops">${troops}</td></tr>`)).join('') + '</tbody></table>';
const defenceScan = (x, id) => [x + '|0', {x, y: 0, animals: [{id, count: 1}]}];

test('one Def control sorts by infantry defence for infantry lists, base defence 10, in either direction', async () => {
  const troops = '<span><i class="unit_small tribe1 t1"></i><span class="value">20</span></span>';
  const h = harness('/build.php?tt=99', {['sc_' + host]: [defenceScan(1, 34), defenceScan(2, 35)]}, defenceTable(troops));
  try {
    await wait(20);
    const doc = h.w.document;
    assert.equal(doc.querySelectorAll('[data-vpfl-def]').length, 1);
    const btn = () => doc.querySelector('[data-vpfl-def]');
    assert.equal(btn().textContent, 'Def');
    assert.equal(btn().title, 'Sort by defence against infantry');
    const order = () => [...doc.querySelectorAll('.coordinateX')].map(el => el.textContent);
    btn().click();
    assert.deepEqual(order(), ['(3', '(1', '(2']);
    assert.match(doc.querySelector('._vpfl-animals').textContent, /None · Def 10/);
    btn().click();
    assert.deepEqual(order(), ['(2', '(1', '(3']);
    doc.querySelector('th.target').click();
    await wait(220);
    assert.equal(doc.querySelector('[aria-pressed=true]'), null);
  } finally { h.close(); }
});

test('the Def control uses cavalry defence when most of the list troops are cavalry', async () => {
  const troops = '<span><i class="unit_small tribe3 t4"></i><span class="value">10</span></span>' +
    '<span><i class="unit_small tribe3 t1"></i><span class="value">2</span></span>';
  const h = harness('/build.php?tt=99', {['sc_' + host]: [defenceScan(1, 34), defenceScan(2, 35)]}, defenceTable(troops));
  try {
    await wait(20);
    const doc = h.w.document;
    const btn = doc.querySelector('[data-vpfl-def]');
    assert.equal(btn.title, 'Sort by defence against cavalry');
    btn.click();
    const order = [...doc.querySelectorAll('.coordinateX')].map(el => el.textContent);
    assert.deepEqual(order, ['(3', '(2', '(1']);
    assert.ok([...doc.querySelectorAll('._vpfl-animals')].some(el => /Def 43/.test(el.textContent)));
  } finally { h.close(); }
});

test('detected and failed spies get their own Last raid icon class from stored report types', async () => {
  const raid = (id, state) => `<tr class="slot"><td class="target"><a href="/karte.php?x=1&amp;y=2">V</a></td>
    <td class="lastRaid"><div class="lastRaidWrapper"><a class="lastRaidReport " href="/report?id=${id}|abc"><i class="lastRaidState ${state}"></i><span class="value">1:00</span></a></div></td></tr>`;
  const content = `<div class="buildRallyPointFarmList"><table class="slots"><tbody>
    ${raid(16, 'undefined')}${raid(17, 'undefined')}${raid(15, 'spy_small')}${raid(99, 'undefined')}
  </tbody></table></div>`;
  const h = harness('/build.php?gid=16&tt=99', { [`ob_${host}`]: {}, [`rt_${host}`]: { 16: 16, 17: 17, 15: 15 } }, content);
  try {
    await wait(20);
    const icons = [...h.w.document.querySelectorAll('i.lastRaidState')].map(i => i.className);
    assert.deepEqual(icons, [
      'lastRaidState undefined spy_detected_small',
      'lastRaidState undefined spy_failed_small',
      'lastRaidState spy_small',
      'lastRaidState undefined',
    ]);
    h.update(`rt_${host}`, { 16: 17 });
    await wait(20);
    assert.equal(h.w.document.querySelector('i.lastRaidState').className, 'lastRaidState undefined spy_failed_small');
  } finally { h.close(); }
});
