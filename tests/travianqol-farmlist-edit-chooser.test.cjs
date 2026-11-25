const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).content_scripts[0].js;
const wait = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'travianQoL.farmSlots.ts1.x1.europe.travian.com';

// Rows added after the native "Edit farm list" option.
const addedOptions = doc => [...doc.querySelectorAll('.dialog > .option')].slice(1, -1);
const addedLinks = doc => addedOptions(doc).map(o => o.querySelector('a')).filter(Boolean);
const hintOf = doc => addedOptions(doc).find(o => !o.querySelector('a')) || null;

function harness(urlPath, body, stored = {}) {
  const dom = new JSDOM(`<html><head></head><body>${body}</body></html>`, { url: `https://ts1.x1.europe.travian.com${urlPath}`, runScripts: 'outside-only' });
  const w = dom.window, local = structuredClone(stored);
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const get = (keys, cb) => {
    const out = structuredClone(Object.fromEntries([].concat(keys).filter(k => k in local).map(k => [k, local[k]])));
    return cb ? cb(out) : Promise.resolve(out);
  };
  w.chrome = {
    storage: {
      sync: { get: (k, cb) => cb({}) },
      local: { get, set: (o, cb) => { Object.assign(local, structuredClone(o)); cb?.(); return Promise.resolve(); } },
      onChanged: { addListener() {} },
    },
    runtime: { onMessage: { addListener() {} }, sendMessage() {} },
  };
  w.browser = w.chrome;
  const ctx = dom.getInternalVMContext();
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return { w, doc: w.document, local, close: () => w.close() };
}

function listHtml(id, name, rows) {
  return `<div class="dropContainer"><div class="farmListWrapper collapsed">
    <div class="farmListHeader"><div class="dragAndDrop" data-list="${id}"></div><div class="farmListName"><div class="name">${name}</div></div></div>
    <table class="slots"><tbody>${rows.map(([slot, x, y]) => `<tr class="slot"><td class="selection"><input type="checkbox" data-farm-list-id="${id}" data-slot-id="${slot}"></td>
      <td class="target"><a href="/map?x=${x}&amp;y=${y}">t</a></td></tr>`).join('')}</tbody></table></div></div>`;
}

const bootstrap = `<script>jQuery(function(){window.Travian.React.FarmList.render({data:{"farmLists":[
  {"id":10,"name":"inactives","slotsAmount":2,"slotsStates":[{"id":101,"isActive":true},{"id":102,"isActive":true}],"slots":[]},
  {"id":20,"name":"ALL 0-10","slotsAmount":1,"slotsStates":[{"id":201,"isActive":true}],"slots":[]}]}});});</script>`;

const farmListPage = `<div id="content"><div class="villageWrapper"><div class="villageHeader">v1</div>
  ${listHtml(10, 'inactives', [[101, -11, -75], [102, 5, 5]])}
  ${listHtml(20, 'ALL 0-10', [[201, -11, -75]])}</div></div>${bootstrap}`;

const nativeOnclick = `Travian.WindowManager.closeAllWindows();
                window.Travian.React.FarmList.openSlotDialog({
                    type: window.Travian.React.FarmList.SLOT_DIALOG_TYPE_EDIT,
                    listId: 10,
                    editSlotIds: [101],
                    coordinates: {x: -11, y: -75},
                    selectedTroop: {&quot;t1&quot;:2,&quot;t2&quot;:0},
                    selectedActive: true                });`;

const mapDialog = `<div class="dialog"><div class="option"><a onclick="${nativeOnclick}" id="crud-raidlist-button" class="a arrow">
  Edit farm list <span class="farmListDetails">(Already in several farm lists)</span></a></div>
  <div class="option"><a id="crud-raidlist-button" class="a arrow">Remove from all farm lists</a></div></div>`;

test('farm list page indexes every rendered slot by list', async () => {
  const h = harness('/build.php?id=39&gid=16&tt=99', farmListPage);
  try {
    await wait(300);
    const store = h.local[KEY];
    assert.deepEqual(store.lists['10'].slots, { 101: [-11, -75], 102: [5, 5] });
    assert.deepEqual(store.lists['20'].slots, { 201: [-11, -75] });
    assert.equal(store.lists['20'].village, 'v1');
    assert.deepEqual(store.lists['10'].slotIds, ['101', '102']);
  } finally { h.close(); }
});

test('map dialog lists one edit link per farm list without troop presets', async () => {
  const page = harness('/build.php?id=39&gid=16&tt=99', farmListPage);
  await wait(300);
  const stored = { [KEY]: page.local[KEY] };
  page.close();
  const h = harness('/karte.php?x=-11&y=-75', mapDialog, stored);
  try {
    await wait(300);
    const links = addedLinks(h.doc);
    assert.deepEqual(links.map(a => a.textContent), ['v1 - inactives', 'v1 - ALL 0-10']);
    const second = links[1].getAttribute('onclick');
    assert.match(second, /listId: 20/);
    assert.match(second, /editSlotIds: \[201\]/);
    assert.match(second, /SLOT_DIALOG_TYPE_EDIT/);
    assert.doesNotMatch(second, /selectedTroop|selectedActive/);
    assert.equal(hintOf(h.doc), null, 'all lists loaded, no hint');
    assert.equal(h.doc.querySelector('#tqol-flec-style, .dialog [class*="tqol"], [data-tqol-flec]'), null, 'no extension markers');
    h.w.TravianQoL.features.find(f => f.id === 'farmlist-edit-chooser').destroy();
    assert.equal(addedLinks(h.doc).length, 0);
  } finally { h.close(); }
});

test('map dialog adds nothing when the target is in only one known list', async () => {
  const stored = { [KEY]: { lists: {
    10: { name: 'inactives', village: 'v1', order: 0, slotIds: ['101'], slots: { 101: [-11, -75] } },
    20: { name: 'ALL 0-10', village: 'v1', order: 1, slotIds: ['201'], slots: {} },
  } } };
  const h = harness('/karte.php?x=-11&y=-75', mapDialog, stored);
  try {
    await wait(300);
    assert.equal(addedOptions(h.doc).length, 0, 'no links and no not-loaded hint');
  } finally { h.close(); }
});

test('map dialog notes lists that are not loaded yet', async () => {
  const stored = { [KEY]: { lists: {
    10: { name: 'inactives', village: 'v1', order: 0, slotIds: ['101'], slots: { 101: [-11, -75] } },
    20: { name: 'ALL 0-10', village: 'v1', order: 1, slotIds: ['201'], slots: { 201: [-11, -75] } },
    30: { name: 'oases', village: 'v1', order: 2, slotIds: ['301'], slots: {} },
  } } };
  const h = harness('/karte.php?x=-11&y=-75', mapDialog, stored);
  try {
    await wait(300);
    assert.equal(addedLinks(h.doc).length, 2);
    assert.match(hintOf(h.doc).textContent, /^1 farm list not loaded: expand it once/);
  } finally { h.close(); }
});

test('deleted slots and lists are dropped from the index', async () => {
  const stored = { [KEY]: { lists: {
    10: { slots: { 101: [-11, -75], 999: [1, 1] } },
    77: { slots: { 700: [-11, -75] } },
  } } };
  const h = harness('/build.php?id=39&gid=16&tt=99', farmListPage, stored);
  try {
    await wait(300);
    assert.ok(!('999' in h.local[KEY].lists['10'].slots));
    assert.ok(!('77' in h.local[KEY].lists));
  } finally { h.close(); }
});
