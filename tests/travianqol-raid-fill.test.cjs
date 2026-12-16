// Farm list bag fill. Row markup follows the live farm list (2026-11-27),
// with names, coordinates and ids replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'travianQoL.raidFill';

function harness(body, stored = {}) {
  const dom = new JSDOM(`<html><body><div id="content">${body}</div></body></html>`, { url: 'https://ts1.x1.europe.travian.com/building?tt=99&id=16', runScripts: 'outside-only' });
  const w = dom.window, local = { ...stored }, sets = [];
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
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
    runtime: { onMessage: { addListener() {} }, sendMessage() {} },
  };
  w.browser = w.chrome;
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, local, sets, close: () => w.close() };
}

const row = ({ slot = 40785, units = [[3, 4, 1]], bounty = 75, report = 'r1', time = '04:38:03', state = 'attack_won_withoutLosses_small' } = {}) =>
  `<tr class="slot"><td class="selection"><label class="checkbox"><input data-farm-list-id="1" data-slot-id="${slot}" type="checkbox" name="selectOne"></label></td>
  <td class="target"><a><span>T</span></a></td>
  <td class="troops"><div>${units.map(([tribe, t, n]) => `<span><i class="unit_small tribe${tribe} t${t}"></i><span class="value">${n}</span></span>`).join('')}</div></td>
  <td class="lastRaid"><div class="lastRaidWrapper"><a class="lastRaidReport " href="/report?id=${report}&amp;s=1"><i class="lastRaidState ${state}"></i><span class="value">${time}</span></a>
  <div class="lastRaidBounty"><i class="bounty_full_small"></i><span class="value">&#x202D;${bounty}&#x202C;</span></div>
  <div class="averageRaidBounty"><svg viewBox="0 0 82 100"></svg><span class="value">&#x202D;300&#x202C;</span></div></div></td></tr>`;
const list = rows => `<div class="buildRallyPointFarmList"><table class="slots"><tbody>${rows}</tbody></table></div>`;

test('slot capacity sums carry of the slot troops', () => {
  const h = harness('');
  try {
    const tr = h.doc.createElement('tbody');
    tr.innerHTML = row({ units: [[3, 4, 2], [3, 1, 10]] });
    assert.equal(h.w.TravianQoLRaidFill.slotCapacity(tr.firstElementChild), 2 * 75 + 10 * 35);
    tr.innerHTML = row({ units: [[9, 1, 5]] });
    assert.equal(h.w.TravianQoLRaidFill.slotCapacity(tr.firstElementChild), 0, 'unknown tribe gives no capacity');
  } finally { h.close(); }
});

test('the badge sits before the bounty sum and shows the last raid fill', async () => {
  const h = harness(list(row({ units: [[3, 4, 4]], bounty: 75 })));
  try {
    await wait(20);
    const wrapper = h.doc.querySelector('.lastRaidWrapper');
    const badge = wrapper.querySelector('.tqol-raid-fill');
    assert.ok(badge, 'badge added');
    assert.equal(badge.nextElementSibling.className, 'averageRaidBounty');
    assert.equal(badge.querySelector('.value').textContent, '25%');
    assert.equal(badge.querySelector('.value').style.color, 'rgb(224, 85, 85)', 'red below 30%');
    assert.equal(h.local[KEY]['ts1.x1.europe.travian.com|40785'].length, 1);
  } finally { h.close(); }
});

test('keeps and averages every raid and counts a raid once', async () => {
  const id = 'ts1.x1.europe.travian.com|40785';
  const old = [0, 0, 0, 0, 0].map((f, i) => ({ key: `old${i}`, fill: f, t: Date.now() }));
  const h = harness(list(row({ bounty: 75, report: 'new' })), { [KEY]: { [id]: old } });
  try {
    await wait(20);
    const stored = h.local[KEY][id];
    assert.equal(stored.length, 6);
    assert.equal(stored[5].key, 'new');
    assert.equal(h.doc.querySelector('.tqol-raid-fill .value').textContent, '17%');
    const writes = h.sets.length;
    h.doc.querySelector('.lastRaidWrapper').append(h.doc.createElement('span'));
    await wait(400);
    assert.equal(h.sets.length, writes, 'same raid is not stored again');
    assert.equal(h.doc.querySelectorAll('.tqol-raid-fill').length, 1);
  } finally { h.close(); }
});

test('a target with no raid history gets no badge', async () => {
  const h = harness(list(row({ units: [[9, 1, 5]] })));
  try {
    await wait(20);
    assert.equal(h.doc.querySelector('.tqol-raid-fill'), null);
  } finally { h.close(); }
});

test('the farm list records each target for the Farm targets tab', async () => {
  const village = row({ slot: 1 }).replace('<a><span>T</span></a>', '<a href="/karte.php?x=-20&amp;y=-72"><span>Natars &#x202D;-20|-72&#x202C;</span></a>')
    .replace('<td class="troops">', '<td class="population"><span>106</span></td><td class="distance"><span>9.2</span></td><td class="troops">');
  const oasis = row({ slot: 2 }).replace('<a><span>T</span></a>', '<a><span>Unoccupied oasis (&#x2212;25|&#x2212;70)</span></a>')
    .replace('<td class="troops">', '<td class="population"><span>0</span></td><td class="troops">');
  const lists = `<div class="farmListWrapper"><div class="farmListHeader"><div class="farmListName"><div class="name">OASIS 0-15</div></div></div>${list(village + oasis)}</div>`;
  const h = harness(lists);
  try {
    await wait(20);
    const t = h.local['travianQoL.farmTargets'];
    const v = t['ts1.x1.europe.travian.com|1'];
    assert.equal(v.name, 'Natars');
    assert.deepEqual([v.x, v.y, v.pop, v.dist, v.oasis, v.list], [-20, -72, 106, 9.2, false, 'OASIS 0-15']);
    assert.deepEqual([v.cap, v.lastBounty, v.sumBounty], [75, 75, 300]);
    const o = t['ts1.x1.europe.travian.com|2'];
    assert.deepEqual([o.name, o.x, o.y, o.oasis], ['Unoccupied oasis', -25, -70, true]);
  } finally { h.close(); }
});

test('a slot removed from an expanded list is dropped from Farm targets', async () => {
  const id = n => `ts1.x1.europe.travian.com|${n}`;
  const old = { [id(1)]: { name: 'A', listId: '1', seenAt: Date.now() - 1000 }, [id(9)]: { name: 'Gone', listId: '1', seenAt: Date.now() - 1000 }, [id(5)]: { name: 'Other list', listId: '2', seenAt: Date.now() - 1000 } };
  const h = harness(list(row({ slot: 1 })), { 'travianQoL.farmTargets': old });
  try {
    await wait(20);
    const t = h.local['travianQoL.farmTargets'];
    assert.ok(t[id(1)], 'present slot kept');
    assert.equal(t[id(9)], undefined, 'removed slot dropped');
    assert.ok(t[id(5)], 'collapsed list untouched');
  } finally { h.close(); }
});

test('targets of lists no longer on the page are dropped; renames apply to collapsed lists', async () => {
  const id = n => `ts1.x1.europe.travian.com|${n}`;
  const other = 'ts2.x1.europe.travian.com|7';
  const ago = Date.now() - 1000;
  const old = {
    [id(1)]: { name: 'A', listId: '1', list: 'Old name', listIndex: 3, seenAt: ago },
    [id(5)]: { name: 'Collapsed', listId: '2', list: 'Two', listIndex: 1, seenAt: ago },
    [id(6)]: { name: 'Deleted list', listId: '99', list: 'Gone', seenAt: ago },
    [id(8)]: { name: 'No list', listId: null, list: null, seenAt: ago },
    [other]: { name: 'Other server', listId: '99', seenAt: ago },
  };
  const header = (lid, name) => `<div class="farmListHeader"><div class="dragAndDrop" data-list="${lid}"></div><div class="farmListName"><div class="name">${name}</div></div></div>`;
  const page = `<div class="farmListWrapper">${header(1, 'Raids')}${list(row({ slot: 1 }))}</div>`
    + `<div class="farmListWrapper collapsed">${header(2, 'Two renamed')}</div>`;
  const h = harness(page, { 'travianQoL.farmTargets': old });
  try {
    await wait(800);
    const t = h.local['travianQoL.farmTargets'];
    assert.deepEqual([t[id(1)].list, t[id(1)].listIndex], ['Raids', 0]);
    assert.deepEqual([t[id(5)].list, t[id(5)].listIndex], ['Two renamed', 1], 'collapsed list kept and renamed');
    assert.equal(t[id(6)], undefined, 'deleted list dropped');
    assert.equal(t[id(8)], undefined, 'entry without a list dropped');
    assert.ok(t[other], 'other server untouched');
  } finally { h.close(); }
});

test('the fill average uses only the last 25 raids', () => {
  const h = harness('');
  try {
    const { averageFill, AVG_RAIDS } = h.w.TravianQoLRaidFill;
    assert.equal(AVG_RAIDS, 25);
    const raids = Array.from({ length: 35 }, (_, i) => ({ fill: i < 10 ? 0 : 1 }));
    assert.equal(averageFill(raids), 1, 'the 10 oldest empty raids are ignored');
    assert.equal(averageFill(raids.slice(0, 15)), 5 / 15, 'fewer than 25 raids average all of them');
    assert.equal(averageFill([]), null);
  } finally { h.close(); }
});

test('the tooltip is written once; the game stripping it does not make it stack again', async () => {
  const h = harness(list(row({ units: [[3, 4, 4]], bounty: 75 })));
  try {
    await wait(20);
    const badge = h.doc.querySelector('.tqol-raid-fill');
    assert.match(badge.title, /^Average of last 1 of 1 raids/);
    badge.removeAttribute('title'); // the game moves the title into its own tooltip
    h.doc.querySelector('.lastRaidWrapper').append(h.doc.createElement('span'));
    await wait(400);
    assert.equal(h.doc.querySelectorAll('.tqol-raid-fill').length, 1);
    assert.equal(h.doc.querySelector('.tqol-raid-fill'), badge, 'same badge kept');
    assert.equal(badge.hasAttribute('title'), false, 'title not written back');
  } finally { h.close(); }
});

test('a changed tooltip text gets a fresh badge instead of a second title on the old one', async () => {
  const h = harness(list(row({ units: [[3, 4, 4]], bounty: 75 })));
  try {
    await wait(20);
    const first = h.doc.querySelector('.tqol-raid-fill');
    first.removeAttribute('title');
    h.doc.querySelector('.lastRaidReport').setAttribute('href', '/report?id=r2&s=1');
    h.doc.querySelector('.lastRaidBounty .value').textContent = '300';
    await wait(400);
    const badges = h.doc.querySelectorAll('.tqol-raid-fill');
    assert.equal(badges.length, 1);
    assert.notEqual(badges[0], first, 'old badge replaced');
    assert.equal(first.isConnected, false);
    assert.match(badges[0].title, /^Average of last 2 of 2 raids/);
  } finally { h.close(); }
});

test('a raid where every unit died is no data, not 0%', async () => {
  const h = harness('');
  try {
    const tb = h.doc.createElement('tbody');
    tb.innerHTML = row({ bounty: 0, state: 'attack_lost_small' });
    assert.equal(h.w.TravianQoLRaidFill.lastRaid(tb.firstElementChild), null);
    tb.innerHTML = row({ bounty: 0, state: 'attack_won_withLosses_small' });
    assert.ok(h.w.TravianQoLRaidFill.lastRaid(tb.firstElementChild), 'partial losses still count');
  } finally { h.close(); }
});

test('a lost raid is not stored and gets no badge', async () => {
  const h = harness(list(row({ bounty: 0, state: 'attack_lost_small' })));
  try {
    await wait(20);
    assert.equal(h.doc.querySelector('.tqol-raid-fill'), null);
    assert.equal(h.local[KEY], undefined);
  } finally { h.close(); }
});
