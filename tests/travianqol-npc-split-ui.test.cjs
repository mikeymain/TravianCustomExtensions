// NPC split panel. Dialog markup follows the live NPC merchant dialog
// (2026-12-08): #npc is the table, td.all stock cells, desired0..3 inputs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const read = (p) => fs.readFileSync(path.join(dir, p), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dataPath = path.join(dir, 'features', 'npc-split', 'data.js');

// Used only while the real data.js is absent.
const STUB_DATA = `window.TravianQoLNpcData = {
  TRIBES: ['Romans', 'Teutons'],
  TRIBE_BASE: { Romans: 0, Teutons: 10 },
  UNITS: {
    Romans: [{ name: 'Legionnaire', cost: [120, 100, 150, 30] }, { name: 'Praetorian', cost: [100, 130, 160, 70] }],
    Teutons: [{ name: 'Clubswinger', cost: [95, 75, 40, 40] }],
  },
  BUILDINGS: [{ gid: 10, name: 'Warehouse', cost: [130, 160, 90, 40], k: 1.28, maxLevel: 20 }],
};`;

const DIALOG = `
<div id="stockBar">
  <div class="warehouse"><div class="capacity"><span class="value">80,000</span></div></div>
  <div class="granary"><div class="capacity"><span class="value">80,000</span></div></div>
</div>
<div class="npcWrap">
  <table id="npc"><tr>
    <td class="all">1864</td><td class="all">1178</td><td class="all">16</td><td class="all">5473</td>
  </tr><tr>
    <td><input name="desired0" value="0"><button class="lock">L</button></td>
    <td><input name="desired1" value="0"></td>
    <td><input name="desired2" value="0"></td>
    <td><input name="desired3" value="0"></td>
  </tr></table>
</div>`;
const POOL = 1864 + 1178 + 16 + 5473;

function harness(body = DIALOG, store = null) {
	const dom = new JSDOM(`<html><body>${body}</body></html>`, { url: 'https://ts1.x1.europe.travian.com/dorf1.php', runScripts: 'outside-only' });
	const w = dom.window;
	if (store) {
		w.chrome = { storage: { local: {
			get: (key, cb) => cb({ [key]: store[key] }),
			set: (obj) => Object.assign(store, obj),
		} } };
	}
	const observers = [];
	const RealMO = w.MutationObserver;
	w.MutationObserver = class extends RealMO {
		constructor(cb) { super(cb); this.disconnected = false; observers.push(this); }
		disconnect() { this.disconnected = true; super.disconnect(); }
	};
	w.eval(read('lib/registry.js'));
	if (fs.existsSync(dataPath)) w.eval(fs.readFileSync(dataPath, 'utf8'));
	else w.eval(STUB_DATA);
	w.eval(read('features/npc-split/core.js'));
	w.eval(read('features/npc-split/index.js'));
	const feature = w.TravianQoL.features.find((f) => f.id === 'npc-split');
	return { w, d: w.document, feature, observers };
}

const inputs = (d) => [0, 1, 2, 3].map((i) => d.querySelector(`input[name="desired${i}"]`));
const panelOf = (d) => d.getElementById('npc').nextElementSibling;
const fillButton = (d) => [...panelOf(d).querySelectorAll('button')].find((b) => b.textContent === 'Fill');

test('registers as npc-split', () => {
	const { feature } = harness();
	assert.equal(feature.id, 'npc-split');
	assert.equal(typeof feature.init, 'function');
	assert.equal(typeof feature.destroy, 'function');
});

test('panel appears once after the table and keeps lock buttons', () => {
	const { d, feature } = harness();
	feature.init();
	assert.ok(panelOf(d) && fillButton(d), 'panel after table');
	assert.equal(d.querySelectorAll('select[aria-label="Target"]').length, 1);
	assert.ok(d.querySelector('button.lock'), 'lock button untouched');
	feature.destroy();
});

test('Fill writes integers that sum to the pool and fires events', () => {
	const { d, feature } = harness();
	feature.init();
	const seen = [];
	d.addEventListener('input', (e) => seen.push(e.target.name));
	fillButton(d).click();
	const values = inputs(d).map((i) => i.value);
	assert.ok(values.every((v) => /^\d+$/.test(v)), `integers: ${values}`);
	assert.equal(values.reduce((a, v) => a + Number(v), 0), POOL);
	assert.deepEqual(seen, ['desired0', 'desired1', 'desired2', 'desired3']);
	feature.destroy();
});

test('Fill respects capacity and a chosen leftover resource', () => {
	const { w, d, feature } = harness();
	feature.init();
	const leftover = panelOf(d).querySelector('select[aria-label="Leftover"]');
	leftover.value = 'crop';
	leftover.dispatchEvent(new w.Event('change', { bubbles: true }));
	fillButton(d).click();
	const values = inputs(d).map((i) => Number(i.value));
	assert.equal(values.reduce((a, v) => a + v, 0), POOL);
	assert.ok(values.every((v) => v <= 80000));
	feature.destroy();
});

test('Ratio type splits the whole stock by the typed ratio', () => {
	const { w, d, feature } = harness();
	feature.init();
	const panel = panelOf(d);
	const type = panel.querySelector('select[aria-label="Target"]');
	type.value = 'ratio';
	type.dispatchEvent(new w.Event('change', { bubbles: true }));
	assert.equal(panel.querySelector('select[aria-label="Leftover"]').disabled, true);
	[2, 1, 1, 0].forEach((v, i) => {
		const box = panel.querySelector(`input[aria-label="${['Wood', 'Clay', 'Iron', 'Crop'][i]}"]`);
		box.value = String(v);
		box.dispatchEvent(new w.Event('input', { bubbles: true }));
	});
	assert.equal(panel.querySelector('b').textContent, 'Ratio 2:1:1:0');
	fillButton(d).click();
	const values = inputs(d).map((i) => Number(i.value));
	assert.equal(values.reduce((a, v) => a + v, 0), POOL);
	assert.equal(values[3], 0);
	assert.ok(Math.abs(values[0] - POOL / 2) <= 1);
	type.value = 'unit:0';
	type.dispatchEvent(new w.Event('change', { bubbles: true }));
	assert.equal(panel.querySelector('select[aria-label="Leftover"]').disabled, false);
	feature.destroy();
});

test('removes panel when the dialog closes and rebuilds when it returns', async () => {
	const { d, feature } = harness();
	feature.init();
	const npc = d.getElementById('npc');
	npc.remove();
	await wait(300);
	assert.equal(d.querySelectorAll('select[aria-label="Target"]').length, 0);
	d.body.append(npc);
	await wait(300);
	assert.equal(d.querySelectorAll('select[aria-label="Target"]').length, 1);
	feature.destroy();
});

test('destroy removes the panel and disconnects the observer', () => {
	const { d, feature, observers } = harness();
	feature.init();
	assert.equal(observers.length, 1);
	feature.destroy();
	assert.equal(d.querySelectorAll('select').length, 0);
	assert.equal(panelOf(d), null);
	assert.ok(observers[0].disconnected);
	feature.init();
	assert.equal(d.querySelectorAll('select[aria-label="Target"]').length, 1);
	feature.destroy();
});

test('no panel without the dialog', () => {
	const { d, feature } = harness('<div id="stockBar"></div>');
	feature.init();
	assert.equal(d.querySelectorAll('select').length, 0);
	feature.destroy();
});

test('preselects tribe from unit images, incl. first unit and Huns/Spartans', () => {
	for (const [cls, tribe] of [['u1', 'romans'], ['u61', 'huns'], ['u80', 'spartans'], ['u21', 'gauls']]) {
		const { d, feature } = harness(`<img class="unit ${cls}">${DIALOG}`);
		feature.init();
		const group = panelOf(d).querySelector('select[aria-label="Target"] optgroup');
		assert.equal(group.label.toLowerCase(), tribe, cls);
		feature.destroy();
	}
});

test('Enter in a panel field is prevented; level clamp shows in the box', () => {
	const { w, d, feature } = harness();
	feature.init();
	const type = panelOf(d).querySelector('select[aria-label="Target"]');
	type.value = 'building:0';
	type.dispatchEvent(new w.Event('change', { bubbles: true }));
	const level = panelOf(d).querySelector('input[aria-label="Level"]');
	level.value = '99';
	level.dispatchEvent(new w.Event('change', { bubbles: true }));
	assert.equal(level.value, '20');
	const ev = new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
	level.dispatchEvent(ev);
	assert.equal(ev.defaultPrevented, true);
	feature.destroy();
});

test('removing the last Mix row leaves the mix empty', () => {
	const { w, d, feature } = harness();
	feature.init();
	const type = panelOf(d).querySelector('select[aria-label="Target"]');
	type.value = 'mix';
	type.dispatchEvent(new w.Event('change', { bubbles: true }));
	panelOf(d).querySelector('button[aria-label="Remove"]').click();
	assert.equal(panelOf(d).querySelectorAll('button[aria-label="Remove"]').length, 0);
	assert.equal(panelOf(d).querySelector('select[aria-label="Target"]').closest('div').parentNode.querySelector('b').textContent, '—');
	feature.destroy();
});

test('one Target picker lists own units, buildings, Ratio and Mix; no Tribe select', () => {
	const { d, feature } = harness(`<img class="unit u21">${DIALOG}`);
	feature.init();
	const target = panelOf(d).querySelector('select[aria-label="Target"]');
	const groups = [...target.querySelectorAll('optgroup')].map((g) => g.label);
	assert.deepEqual(groups, ['Gauls', 'Buildings']);
	assert.ok(target.querySelector('option[value="ratio"]') && target.querySelector('option[value="mix"]'));
	assert.equal(panelOf(d).querySelector('select[aria-label="Tribe"]'), null);
	feature.destroy();
});

test('Buildings list keeps only the detected tribe\'s own buildings', () => {
  const { d, feature } = harness(`<img class="unit u21">${DIALOG}`);
  feature.init();
  const names = [...panelOf(d).querySelectorAll('select[aria-label="Target"] optgroup')[1].querySelectorAll('option')].map((o) => o.textContent);
  assert.ok(names.includes('Palisade') && names.includes('Trapper') && names.includes('Academy'));
  for (const other of ['City Wall', 'Earth Wall', 'Brewery', 'Horse Drinking Trough', 'Waterworks', 'Command Center', 'Stone Wall', 'Makeshift Wall']) {
    assert.ok(!names.includes(other), other);
  }
  feature.destroy();
});

const tribeShown = (d) => panelOf(d).querySelector('select[aria-label="Target"] optgroup').label;

test('tribe comes from the majority of unit classes on any element', () => {
	const body = `<i class="unit u1"></i><span class="troop u21"></span><i class="unit u22"></i><i class="unit u23"></i>${DIALOG}`;
	const { d, feature } = harness(body);
	feature.init();
	assert.equal(tribeShown(d), 'Gauls');
	feature.destroy();
});

test('detected tribe is remembered per server and used on pages without unit icons', () => {
	const store = {};
	const a = harness(`<i class="unit u21"></i><div></div>`, store);
	a.feature.init();
	a.feature.destroy();
	assert.equal(Object.values(store)[0], 'gauls');
	const b = harness(DIALOG, store);
	b.feature.init();
	assert.equal(tribeShown(b.d), 'Gauls');
	b.feature.destroy();
});

test('collapsed toggle sits on the Distribute button row; expanded it returns above the panel', () => {
	const body = DIALOG.replace('</table>\n</div>', '</table>\n<div class="buttons"><button class="gold">Distribute remaining resources.</button></div>\n</div>');
	const { d, feature } = harness(body);
	feature.init();
	const distribute = d.querySelector('button.gold');
	const toggle = [...d.querySelectorAll('button')].find((b) => /^NPC split/.test(b.textContent));
	assert.equal(toggle.nextElementSibling, distribute);
	assert.equal(toggle.style.float, 'left');
	toggle.click();
	assert.equal(toggle.parentNode, panelOf(d));
	toggle.click();
	assert.equal(toggle.nextElementSibling, distribute);
	feature.destroy();
	assert.equal(d.querySelectorAll('button').length, 2, 'toggle removed on destroy');
});
