// Farm list start timer: Start buttons show the time left until a list is due.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'farmlist-start-timer');
const core = require(path.join(dir, 'core.js'));
const MIN = 60000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOST = 'ts8.x1.europe.travian.com';

test('intervalMs uses the Every (min) setting, default 10', () => {
	assert.equal(core.intervalMs({ intervals: { a: 5 } }, 'a'), 5 * MIN);
	assert.equal(core.intervalMs({ intervals: {} }, 'a'), 10 * MIN);
	assert.equal(core.intervalMs(null, 'a'), 10 * MIN);
});

test('recordStarts stamps keys without mutating input', () => {
	const before = { a: 1 };
	assert.deepEqual(core.recordStarts(before, ['a', 'b'], 9), { a: 9, b: 9 });
	assert.deepEqual(before, { a: 1 });
});

test('remainingMs and formatLeft', () => {
	assert.equal(core.remainingMs(0, 10 * MIN, 4 * MIN), 6 * MIN);
	assert.equal(core.remainingMs(undefined, 10 * MIN, 0), null);
	assert.equal(core.remainingMs(0, MIN, 5 * MIN), -4 * MIN);
	assert.equal(core.formatLeft(-65500), '-1:05');
	assert.equal(core.formatLeft(-400), '0:00');
	assert.equal(core.formatLeft(65000), '1:05');
	assert.equal(core.formatLeft(3723000), '1:02:03');
});

function harness(stored) {
	const dom = new JSDOM(
		`<button class="startAllFarmLists">Start all</button>
		<div class="farmListWrapper"><input data-farm-list-id="1"><button class="startFarmList">Start (2)</button></div>
		<div class="farmListWrapper"><input data-farm-list-id="2"><button class="startFarmList">Start (4)</button></div>
		<div class="farmListWrapper"><input data-farm-list-id="3"><button class="startFarmList disabled">Start</button></div>`,
		{ url: `https://${HOST}/build.php?gid=16&tt=99`, runScripts: 'outside-only' },
	);
	const w = dom.window;
	const local = { ...stored };
	let feature = null;
	let onClick = null;
	const sent = [];
	w.TravianQoLStartTimer = core;
	w.TravianQoL = { register: (f) => { feature = f; } };
	w.chrome = {
		runtime: { sendMessage: (m) => { sent.push(m); return Promise.resolve(); } },
		storage: {
			local: { get: (keys, cb) => cb({ ...local }), set: (v) => Object.assign(local, v) },
			onChanged: { addListener: () => {}, removeListener: () => {} },
		},
	};
	const add = w.addEventListener.bind(w);
	// jsdom adds its own click listeners; the feature's is the capture-phase one.
	w.addEventListener = (type, fn, opt) => { if (type === 'click' && opt === true) onClick = fn; else add(type, fn, opt); };
	w.setInterval = () => 0;
	Object.defineProperty(w.document, 'hidden', { value: false });
	w.eval(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'));
	feature.init();
	return { doc: w.document, local, sent, click: (el, trusted = true) => onClick({ isTrusted: trusted, target: el }) };
}

test('no timers before any start', () => {
	const h = harness({});
	assert.equal(h.doc.querySelectorAll('.qol-fl-wait').length, 0);
});

test('Start records its list and shows its timer only once sending settles', async () => {
	const h = harness({ 'travianQoL.troopsNeeded': { intervals: { [`${HOST}|1`]: 5 } } });
	const [all, one, two] = h.doc.querySelectorAll('button');
	h.click(one, false);
	assert.equal(h.local['travianQoL.farmStarts'], undefined, 'untrusted click ignored');
	h.click(one);
	assert.deepEqual(Object.keys(h.local['travianQoL.farmStarts']), [`${HOST}|1`]);
	assert.equal(h.doc.querySelectorAll('.qol-fl-left').length, 0, 'hidden while sending');
	// The game re-renders its button while sending: the timer stays hidden.
	await wait(200);
	one.className = 'startFarmList loading';
	await wait(200);
	assert.equal(h.doc.querySelectorAll('.qol-fl-left').length, 0, 'still sending');
	one.className = 'startFarmList';
	await wait(400);
	assert.ok(one.classList.contains('qol-fl-wait'));
	assert.match(one.querySelector('.qol-fl-left').textContent, /^[45]:\d\d$/);
	assert.ok(!two.classList.contains('qol-fl-wait'));
	assert.ok(!all.classList.contains('qol-fl-wait'), 'list 2 is due, so Start all is too');
});

test('Start all records every active list; disabled lists show no timer', async () => {
	const h = harness({});
	const [all, , , off] = h.doc.querySelectorAll('button');
	h.click(all);
	assert.deepEqual(Object.keys(h.local['travianQoL.farmStarts']).sort(), [`${HOST}|1`, `${HOST}|2`]);
	await wait(400);
	assert.ok(all.classList.contains('qol-fl-wait'));
	assert.match(all.querySelector('.qol-fl-left').textContent, /^(9|10):\d\d$/);
	assert.ok(!off.classList.contains('qol-fl-wait'));
	h.click(off);
	assert.equal(Object.keys(h.local['travianQoL.farmStarts']).length, 2, 'disabled Start not recorded');
});

test('an overdue list counts on as a negative time', () => {
	const late = Date.now() - 12 * MIN - 5000;
	const h = harness({ 'travianQoL.farmStarts': { [`${HOST}|1`]: late, [`${HOST}|2`]: late } });
	const [all, one] = h.doc.querySelectorAll('button');
	assert.match(one.querySelector('.qol-fl-left').textContent, /^-2:0[45]$/);
	assert.ok(one.classList.contains('qol-fl-late'));
	assert.ok(!one.classList.contains('qol-fl-wait'));
	assert.match(all.querySelector('.qol-fl-left').textContent, /^-2:0[45]$/);
});

test('a start tells the background the list periods for the sidebar timers', () => {
	const h = harness({ 'travianQoL.troopsNeeded': { intervals: { [`${HOST}|1`]: 5 } } });
	const [all] = h.doc.querySelectorAll('button');
	h.click(all);
	assert.equal(h.sent.length, 1);
	assert.equal(h.sent[0].action, 'qol_farm_started');
	assert.deepEqual([...h.sent[0].intervals].sort(), [5 * MIN, 10 * MIN]);
	assert.equal(h.sent[0].at, h.local['travianQoL.farmStarts'][`${HOST}|1`]);
});
