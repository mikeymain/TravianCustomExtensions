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
      ['25%', 'Oasis bonus: +25% Lumber'],
      ['25%25%', 'Oasis bonus: +25% Lumber, +25% Crop'],
      ['?', 'Oasis bonus not known yet — view this oasis on the map with Oasis Finder running.'],
      null,
    ]);
    assert.equal(h.w.document.querySelectorAll('._vpfl-bonus i.r4').length, 1);
    h.update(`ob_${host}`, { '91|-66': '1:25', '93|-72': '1:25,4:25', '94|-61': '4:50' });
    await wait(20);
    assert.equal(h.badges()[2][1], 'Oasis bonus: +50% Crop');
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
    assert.deepEqual(labels(), ['×8×3', 'No animal data', 'No animal data']);
    h.update(key, [['91|-66', { ...scan, observationIncomplete: true }]]);
    await wait(20);
    assert.equal(labels()[0], '×8×3 (last known)');
    h.update(key, []);
    await wait(20);
    assert.equal(labels()[0], 'No animal data');
  } finally { h.close(); }
});

test('defence controls sort by the selected attack type with base defence 10 in numeric order in either direction', async () => {
  const content = '<table class="slots"><thead><tr><th class="target sortable">Target</th></tr></thead><tbody>' +
    [1, 2, 3].map(x => row('Oasis', x, 0, 0)).join('') + '</tbody></table>';
  const scan = (x, id) => [x + '|0', {x, y: 0, animals: [{id, count: 1}]}];
  const h = harness('/build.php?tt=99', {['sc_' + host]: [scan(1, 34), scan(2, 35)]}, content);
  try {
    await wait(20);
    const doc = h.w.document;
    assert.equal(doc.querySelector('.unit.u34').getAttribute('aria-label'), 'Bat');
    const order = () => [...doc.querySelectorAll('.coordinateX')].map(el => el.textContent);
    doc.querySelector('[data-vpfl-def=infantry]').click();
    assert.deepEqual(order(), ['(3', '(1', '(2']);
    assert.match(doc.querySelector('._vpfl-animals').textContent, /No animal data · Def 10/);
    doc.querySelector('[data-vpfl-def=cavalry]').click();
    assert.deepEqual(order(), ['(3', '(2', '(1']);
    assert.ok([...doc.querySelectorAll('._vpfl-animals')].some(el => /Def 43/.test(el.textContent)));
    doc.querySelector('[data-vpfl-def=cavalry]').click();
    assert.deepEqual(order(), ['(1', '(2', '(3']);
    doc.querySelector('th.target').click();
    await wait(220);
    assert.equal(doc.querySelector('[aria-pressed=true]'), null);
  } finally { h.close(); }
});
