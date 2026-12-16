// Farm list Start buttons drive the Farm List alarm and show the time left.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const FarmStart = require(path.join(__dirname, '..', 'extensions', 'travAlarm', 'farm-start.js'));

const TAG = '[ts1.x1.eu]';
const MIN = 60000;
const alarm = (extra = {}) => ({
	name: `Farm 30m | Village ${TAG}`,
	customType: 'farmlist',
	recurring: 30 * MIN,
	scheduledTime: 1000 + 30 * MIN,
	...extra,
});

test('farmAlarms keeps this server farm alarms, soonest first', () => {
	const list = [
		alarm({ scheduledTime: 5 }),
		alarm({ scheduledTime: 2 }),
		alarm({ name: 'Farm | V [other]', scheduledTime: 1 }),
		alarm({ customType: 'daily', scheduledTime: 0 }),
		alarm({ recurring: 0, scheduledTime: 0 }),
	];
	assert.deepEqual(FarmStart.farmAlarms(list, TAG).map((a) => a.scheduledTime), [2, 5]);
	assert.deepEqual(FarmStart.farmAlarms(null, TAG), []);
});

test('recordStarts stamps lists without touching other servers', () => {
	const before = { '[other]': { 9: 1 }, [TAG]: { 1: 10 } };
	const after = FarmStart.recordStarts(before, TAG, ['1', '2'], 50);
	assert.deepEqual(after[TAG], { 1: 50, 2: 50 });
	assert.deepEqual(after['[other]'], { 9: 1 });
	assert.deepEqual(before[TAG], { 1: 10 }, 'input not mutated');
});

test('remainingMs follows the list start, else the alarm', () => {
	const a = alarm({ scheduledTime: 100000 });
	assert.equal(FarmStart.remainingMs(a, 0, 10 * MIN), 20 * MIN);
	assert.equal(FarmStart.remainingMs(a, NaN, 40000), 60000);
	assert.equal(FarmStart.remainingMs(null, 0, 0), 0);
});

test('formatLeft shows m:ss and h:mm:ss', () => {
	assert.equal(FarmStart.formatLeft(65000), '1:05');
	assert.equal(FarmStart.formatLeft(500), '0:01');
	assert.equal(FarmStart.formatLeft(3723000), '1:02:03');
});

test('paintButton swaps the label for the countdown and back', () => {
	const { document } = new JSDOM('<button class="startFarmList">Start (3)</button>').window;
	const btn = document.querySelector('button');
	FarmStart.paintButton(document, btn, 90000);
	assert.ok(btn.classList.contains('tw-fl-wait'));
	assert.equal(btn.querySelector('.tw-fl-left').textContent, '1:30');
	FarmStart.paintButton(document, btn, 0);
	assert.ok(!btn.classList.contains('tw-fl-wait'));
	assert.equal(btn.querySelector('.tw-fl-left'), null);
	assert.equal(btn.textContent, 'Start (3)');
});

test('real Start clicks record lists and restart the alarm', async (t) => {
	const dom = new JSDOM(
		`<button class="startFarmList startAllFarmLists">Start all</button>
		<div class="farmListWrapper"><input data-farm-list-id="1"><button class="startFarmList">Start (2)</button></div>
		<div class="farmListWrapper"><input data-farm-list-id="2"><button class="startFarmList">Start (4)</button></div>`,
		{ url: 'https://ts1.x1.europe.travian.com/build.php?gid=16&tt=99' },
	);
	const doc = dom.window.document;
	const store = { _w4a: [alarm({ scheduledTime: Date.now() + 10 * MIN })] };
	const sent = [];
	const api = {
		storage: {
			local: { get: async () => ({ ...store }), set: async (v) => Object.assign(store, v) },
			onChanged: { addListener: () => {} },
		},
		runtime: { sendMessage: async (m) => sent.push(m) },
	};
	let onClick = null;
	global.window = { addEventListener: (type, fn) => { if (type === 'click') onClick = fn; } };
	const realSetInterval = global.setInterval;
	global.setInterval = () => 0;
	t.after(() => { delete global.window; global.setInterval = realSetInterval; });

	assert.ok(FarmStart.isFarmListPage(doc, dom.window.location));
	FarmStart.init({ api, doc, tag: TAG });
	await new Promise((r) => setTimeout(r, 10));

	// The alarm is 10 minutes out: every button shows a countdown.
	for (const b of doc.querySelectorAll('button')) assert.ok(b.classList.contains('tw-fl-wait'));

	const [all, one] = doc.querySelectorAll('button');
	onClick({ isTrusted: false, target: one });
	assert.equal(sent.length, 0, 'untrusted clicks ignored');

	onClick({ isTrusted: true, target: one });
	assert.deepEqual(sent, [{ type: 'FARM_LISTS_STARTED', serverTag: TAG }]);
	assert.deepEqual(Object.keys(store._w4fls[TAG]), ['1']);

	onClick({ isTrusted: true, target: all });
	assert.deepEqual(Object.keys(store._w4fls[TAG]).sort(), ['1', '2']);
	assert.equal(sent.length, 2);
});
