// Farm list start reorder + bag % sort tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const scripts = JSON.parse(
	fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'),
).content_scripts[0].js;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FORMAT_KEY = 'travianQoL.startApiFormat.v3';
const LEGACY_FORMAT_KEY = 'travianQoL.startApiFormat.v2';
const SEND_URL = 'https://ts1.x1.europe.travian.com/api/v1/farm-list/send';
const sendFormat = (extra = {}) => ({
	url: SEND_URL,
	bodyTemplate: { action: 'farmList' },
	listTemplate: {},
	headers: { 'X-Version': '1.2.3' },
	...extra,
});

/** Minimal slot row with a data-slot-id and data-farm-list-id. */
const slot = ({ id = '100', listId = '1', disabled = false, checked = true, bounty = 50, units = [[3, 4, 2]], dist = '5.0' } = {}) =>
	`<tr class="slot${disabled ? ' disabled' : ''}">
	<td class="selection"><label class="checkbox"><input data-farm-list-id="${listId}" data-slot-id="${id}" type="checkbox"${checked ? ' checked' : ''}></label></td>
	<td class="target"><a><span>T (0|0)</span></a></td>
	<td class="troops"><div>${units.map(([tribe, t, n]) => `<span><i class="unit_small tribe${tribe} t${t}"></i><span class="value">${n}</span></span>`).join('')}</div></td>
	<td class="lastRaid"><div class="lastRaidWrapper"><a class="lastRaidReport " href="/report?id=r${id}&amp;s=1"><i class="lastRaidState"></i><span class="value">04:38:03</span></a>
	<div class="lastRaidBounty"><i class="bounty_full_small"></i><span class="value">${bounty}</span></div>
	<div class="averageRaidBounty"><svg viewBox="0 0 82 100"></svg><span class="value">300</span></div></div></td>
	<td class="distance"><span class="value">${dist}</span></td>
	<td class="population"><span class="value">100</span></td></tr>`;

const list = (rows) =>
	`<div class="buildRallyPointFarmList"><div class="farmListWrapper"><table class="slots"><thead><tr><th class="state"></th><th class="lastRaid"></th></tr></thead><tbody>${rows}</tbody></table><button class="startFarmList">Start</button></div></div>`;

function harness(body, stored = {}, response = { ok: true, redirected: false, json: true, data: {} }) {
	const dom = new JSDOM(
		`<html><body><div id="content">${body}</div></body></html>`,
		{
			url: 'https://ts1.x1.europe.travian.com/building?tt=99&id=16',
			runScripts: 'outside-only',
		},
	);
	const w = dom.window;
	const local = { ...stored };
	const messages = [];
	const fetches = [];
	Object.defineProperty(w.HTMLElement.prototype, 'innerText', {
		get() { return this.textContent; },
	});
	const get = (keys, cb) => {
		const keyList = Array.isArray(keys) ? keys : [keys];
		const out = Object.fromEntries(
			keyList.filter((k) => k in local).map((k) => [k, local[k]]),
		);
		return cb ? cb(out) : Promise.resolve(out);
	};
	w.chrome = {
		storage: {
			sync: { get: (k, cb) => cb({}) },
			local: {
				get,
				set: (o, cb) => {
					Object.assign(local, o);
					cb?.();
					return Promise.resolve();
				},
				remove: (keys, cb) => {
					for (const k of [].concat(keys)) delete local[k];
					cb?.();
					return Promise.resolve();
				},
			},
			onChanged: { addListener() {}, removeListener() {} },
		},
		runtime: {
			onMessage: { addListener() {} },
			sendMessage(msg) { messages.push(msg); },
			id: 'test-extension',
		},
	};
	w.browser = w.chrome;
	// Mock fetch for sendRaid.
	w.fetch = async (url, opts) => {
		fetches.push({ url, opts });
		return {
			ok: response.ok,
			redirected: response.redirected,
			headers: { get: () => (response.json ? 'application/json' : 'text/html') },
			json: async () => response.data ?? {},
		};
	};
	const ctx = dom.getInternalVMContext();
	for (const f of scripts) {
		vm.runInContext(
			fs.readFileSync(path.join(dir, f), 'utf8'),
			ctx,
			{ filename: f },
		);
	}
	return { w, doc: w.document, local, messages, fetches, close: () => w.close() };
}

// --- farmlist-start-reorder tests ---

test('first click without stored format lets through and sends learn message', async () => {
	const h = harness(list(slot({ id: '100' }) + slot({ id: '200' })));
	try {
		await wait(20);
		const btn = h.doc.querySelector('button.startFarmList');
		const ev = new h.w.MouseEvent('click', { bubbles: true });
		let propagated = false;
		h.doc.addEventListener('click', () => { propagated = true; });
		btn.dispatchEvent(ev);
		const learn = h.messages.find((m) => m.action === 'qol_start_learn');
		assert.ok(learn, 'sends learn message');
		assert.deepEqual(JSON.parse(JSON.stringify(learn.lists)), [{ listId: '1', slotIds: ['100', '200'] }], 'learn message carries list and slot IDs');
		// The click was NOT intercepted (no stopPropagation), so it propagates.
		assert.ok(propagated, 'click propagated through');
		assert.equal(h.fetches.length, 0, 'no fetch sent');
	} finally {
		h.close();
	}
});

test('with stored format, click is intercepted and fetch sends slot IDs in DOM order', async () => {
	const h = harness(
		list(slot({ id: '300' }) + slot({ id: '100' }) + slot({ id: '200' })),
		{ [FORMAT_KEY]: sendFormat() },
	);
	try {
		await wait(20);
		const btn = h.doc.querySelector('button.startFarmList');
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		btn.dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 1, 'one fetch sent');
		assert.equal(h.fetches[0].url, SEND_URL);
		const body = JSON.parse(h.fetches[0].opts.body);
		assert.deepEqual(body, { action: 'farmList', lists: [{ id: 1, targets: [300, 100, 200] }] });
		assert.equal(h.fetches[0].opts.headers['X-Version'], '1.2.3', 'learned headers replayed');
		assert.ok(ev.defaultPrevented, 'native click blocked');
	} finally {
		h.close();
	}
});

test('bag % sort order is the order sent', async () => {
	const fillData = {
		'ts1.x1.europe.travian.com|100': [{ key: 'a', fill: 0.5, t: 1 }],
		'ts1.x1.europe.travian.com|200': [{ key: 'b', fill: 0.9, t: 1 }],
		'ts1.x1.europe.travian.com|300': [{ key: 'c', fill: 0.1, t: 1 }],
	};
	const h = harness(
		list(slot({ id: '100' }) + slot({ id: '200' }) + slot({ id: '300' })),
		{ [FORMAT_KEY]: sendFormat(), 'travianQoL.raidFill': fillData, 'travianQoL.bagSort.active': true },
	);
	try {
		await wait(50);
		h.doc.querySelector('button.startFarmList')
			.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
		await wait(10);
		const body = JSON.parse(h.fetches[0].opts.body);
		assert.deepEqual(body.lists[0].targets, [200, 100, 300]);
	} finally {
		h.close();
	}
});

test('collapsed list (no rows) is left to the game', async () => {
	const body = '<div class="buildRallyPointFarmList"><div class="farmListWrapper"><table class="slots"><tbody></tbody></table><button class="startFarmList">Start</button></div></div>';
	const h = harness(body, { [FORMAT_KEY]: sendFormat() });
	try {
		await wait(20);
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		h.doc.querySelector('button.startFarmList').dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 0);
		assert.ok(!ev.defaultPrevented, 'native click not blocked');
	} finally {
		h.close();
	}
});

test('disabled slots are excluded from the reordered raid', async () => {
	const format = sendFormat();
	const h = harness(
		list(
			slot({ id: '1' }) +
			slot({ id: '2', disabled: true }) +
			slot({ id: '3' }),
		),
		{ [FORMAT_KEY]: format },
	);
	try {
		await wait(20);
		const btn = h.doc.querySelector('button.startFarmList');
		btn.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
		await wait(10);
		const body = JSON.parse(h.fetches[0].opts.body);
		assert.deepEqual(body.lists[0].targets, [1, 3], 'disabled slot excluded');
	} finally {
		h.close();
	}
});

const listN = (listId, rows, { disabled = false } = {}) =>
	`<div class="farmListWrapper"><input data-farm-list-id="${listId}" type="hidden"><table class="slots"><tbody>${rows}</tbody></table><button class="startFarmList${disabled ? ' disabled' : ''}">Start</button></div>`;
const startAll = (lists) =>
	`<div class="buildRallyPointFarmList"><button class="startFarmList startAllFarmLists">Start all</button>${lists}</div>`;

test('Start all sends every list with slots in display order', async () => {
	const h = harness(
		startAll(
			listN('1', slot({ id: '30', listId: '1' }) + slot({ id: '10', listId: '1' })) +
			listN('2', slot({ id: '50', listId: '2' }) + slot({ id: '40', listId: '2', disabled: true }) + slot({ id: '20', listId: '2' })) +
			listN('3', slot({ id: '60', listId: '3' }), { disabled: true }),
		),
		{ [FORMAT_KEY]: sendFormat() },
	);
	try {
		await wait(20);
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		h.doc.querySelector('button.startAllFarmLists').dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 1, 'one request for all lists');
		assert.deepEqual(JSON.parse(h.fetches[0].opts.body), {
			action: 'farmList',
			lists: [{ id: 1, targets: [30, 10] }, { id: 2, targets: [50, 20] }],
		});
		assert.ok(ev.defaultPrevented, 'native click blocked');
	} finally {
		h.close();
	}
});

test('Start all with a collapsed list is left to the game', async () => {
	const h = harness(
		startAll(listN('1', slot({ id: '10', listId: '1' })) + listN('2', '')),
		{ [FORMAT_KEY]: sendFormat() },
	);
	try {
		await wait(20);
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		h.doc.querySelector('button.startAllFarmLists').dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 0);
		assert.ok(!ev.defaultPrevented, 'native click not blocked');
	} finally {
		h.close();
	}
});

test('Start all without stored format learns from every list', async () => {
	const h = harness(startAll(
		listN('1', slot({ id: '10', listId: '1' })) + listN('2', slot({ id: '20', listId: '2' })),
	));
	try {
		await wait(20);
		h.doc.querySelector('button.startAllFarmLists')
			.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
		const learn = h.messages.find((m) => m.action === 'qol_start_learn');
		assert.deepEqual(JSON.parse(JSON.stringify(learn.lists)), [
			{ listId: '1', slotIds: ['10'] },
			{ listId: '2', slotIds: ['20'] },
		]);
		assert.equal(h.fetches.length, 0);
	} finally {
		h.close();
	}
});

test('legacy and invalid stored formats are removed or ignored', async () => {
	const format = { url: 'https://example.com/api', bodyTemplate: {}, slotIdField: 'ids' };
	const h = harness(list(slot({ id: '100' })), { [LEGACY_FORMAT_KEY]: format, [FORMAT_KEY]: format });
	try {
		await wait(20);
		assert.ok(!(LEGACY_FORMAT_KEY in h.local), 'legacy key removed');
		const btn = h.doc.querySelector('button.startFarmList');
		btn.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
		await wait(10);
		assert.equal(h.fetches.length, 0, 'legacy format not used');
	} finally {
		h.close();
	}
});

for (const [name, response] of [
	['HTTP error', { ok: false, redirected: false, json: true }],
	['redirect', { ok: true, redirected: true, json: true }],
	['HTML response', { ok: true, redirected: false, json: false }],
	['game error', { ok: true, redirected: false, json: true, data: { error: 'raidList.error' } }],
]) {
	test(`failed replay (${name}) forgets the format and re-enables Start`, async () => {
		const h = harness(list(slot({ id: '100' })), { [FORMAT_KEY]: sendFormat() }, response);
		try {
			await wait(20);
			const btn = h.doc.querySelector('button.startFarmList');
			btn.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
			await wait(10);
			assert.equal(h.fetches.length, 1, 'replay attempted');
			assert.ok(!(FORMAT_KEY in h.local), 'format forgotten');
			assert.ok(!btn.classList.contains('disabled'), 'button re-enabled');
			// Next click passes through natively (learning mode).
			btn.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
			await wait(10);
			assert.equal(h.fetches.length, 1, 'no second replay');
			assert.ok(h.messages.some((m) => m.action === 'qol_start_learn'), 'back to learning');
		} finally {
			h.close();
		}
	});
}

// --- bag % sort tests ---

test('bag sort toggle appears in th.lastRaid', async () => {
	const h = harness(list(slot()));
	try {
		await wait(20);
		const toggle = h.doc.querySelector('th.lastRaid .tqol-bag-sort');
		assert.ok(toggle, 'bag sort toggle exists');
		assert.equal(toggle.textContent, '%');
	} finally {
		h.close();
	}
});

test('clicking bag toggle activates bag sort and sorts by fill descending', async () => {
	// Slot 100: cap 2*75=150, bounty 75 -> fill 0.5
	// Slot 200: cap 2*75=150, bounty 120 -> fill 0.8
	// Slot 300: cap 2*75=150, bounty 30 -> fill 0.2
	const fillData = {
		'ts1.x1.europe.travian.com|100': [{ key: 'a', fill: 0.5, t: 1 }],
		'ts1.x1.europe.travian.com|200': [{ key: 'b', fill: 0.8, t: 1 }],
		'ts1.x1.europe.travian.com|300': [{ key: 'c', fill: 0.2, t: 1 }],
	};
	const h = harness(
		list(slot({ id: '100', bounty: 75 }) + slot({ id: '200', bounty: 120 }) + slot({ id: '300', bounty: 30 })),
		{ 'travianQoL.raidFill': fillData },
	);
	try {
		await wait(20);
		const toggle = h.doc.querySelector('th.lastRaid .tqol-bag-sort');
		assert.ok(toggle, 'toggle exists');
		toggle.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true }));
		await wait(50);
		const ids = [...h.doc.querySelectorAll('tr.slot input[data-slot-id]')].map(
			(el) => el.dataset.slotId,
		);
		assert.deepEqual(ids, ['200', '100', '300'], 'sorted by fill desc');
		assert.ok(h.local['travianQoL.bagSort.active'], 'bag sort active');
	} finally {
		h.close();
	}
});

test('bag sort and bounty sort are mutually exclusive', async () => {
	const h = harness(list(slot()), { 'travianQoL.bountySort.active': true });
	try {
		await wait(20);
		// Bounty sort is on from stored state; activate bag sort.
		const toggle = h.doc.querySelector('th.lastRaid .tqol-bag-sort');
		toggle.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true }));
		await wait(20);
		assert.ok(h.local['travianQoL.bagSort.active'], 'bag sort on');
		assert.ok(!h.local['travianQoL.bountySort.active'], 'bounty sort off');
	} finally {
		h.close();
	}
});

// --- background learner tests ---

function background() {
	const local = {};
	const msgListeners = [];
	const reqListeners = [];
	const hdrListeners = [];
	const noop = { addListener() {} };
	const chrome = {
		runtime: {
			id: 'ext',
			onMessage: { addListener: (f) => msgListeners.push(f) },
			onInstalled: noop,
			onStartup: noop,
		},
		contextMenus: { removeAll() {}, create() {}, onClicked: noop },
		tabs: { create() {}, sendMessage: () => Promise.resolve() },
		storage: {
			sync: { get: (k, cb) => cb({}) },
			local: {
				get: (k, cb) => cb(Object.fromEntries([].concat(k).filter((x) => x in local).map((x) => [x, local[x]]))),
				set: (o) => Object.assign(local, o),
			},
		},
		webRequest: {
			onBeforeRequest: { addListener: (f) => reqListeners.push(f) },
			onBeforeSendHeaders: { addListener: (f) => hdrListeners.push(f) },
		},
	};
	const ctx = vm.createContext({ chrome, TextDecoder, Uint8Array, Date, JSON, console });
	vm.runInContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), ctx);
	const learnLists = (lists) =>
		msgListeners.forEach((f) => f({ action: 'qol_start_learn', lists }, { id: 'ext', tab: { id: 5 } }));
	const learn = (slotIds) => learnLists([{ listId: '7', slotIds }]);
	const post = (url, body, requestId = 'r1') =>
		reqListeners.forEach((f) => f({
			tabId: 5, method: 'POST', url, requestId,
			requestBody: { raw: [{ bytes: new TextEncoder().encode(JSON.stringify(body)).buffer }] },
		}));
	const headers = (url, requestHeaders, requestId = 'r1') =>
		hdrListeners.forEach((f) => f({ url, requestId, requestHeaders }));
	return { local, learn, learnLists, post, headers };
}

test('learner stores the nested farm-list/send format and its API headers', () => {
	const b = background();
	b.learn(['11', '22']);
	b.post(SEND_URL, { action: 'farmList', lists: [{ id: 7, targets: [22, 11] }] });
	b.headers(SEND_URL, [
		{ name: 'X-Version', value: '9.9' },
		{ name: 'Cookie', value: 'secret' },
		{ name: 'Content-Type', value: 'application/json' },
	]);
	assert.deepEqual(JSON.parse(JSON.stringify(b.local[FORMAT_KEY])), {
		url: SEND_URL,
		bodyTemplate: { action: 'farmList' },
		listTemplate: {},
		headers: { 'X-Version': '9.9' },
	});
});

test('learner ignores POSTs whose targets do not match the clicked list', () => {
	const b = background();
	b.learn(['11', '22']);
	b.post(SEND_URL, { action: 'farmList', lists: [{ id: 7, targets: [11] }] });
	b.post(SEND_URL, { ids: [11, 22] });
	assert.ok(!(FORMAT_KEY in b.local));
});

test('learner accepts a Start all request carrying every learned list', () => {
	const b = background();
	b.learnLists([{ listId: '7', slotIds: ['11'] }, { listId: '8', slotIds: ['22', '33'] }]);
	b.post(SEND_URL, { action: 'farmList', lists: [{ id: 8, targets: [33, 22] }] });
	assert.ok(!(FORMAT_KEY in b.local), 'partial request ignored');
	b.post(SEND_URL, { action: 'farmList', lists: [{ id: 7, targets: [11] }, { id: 8, targets: [33, 22] }] });
	assert.deepEqual(JSON.parse(JSON.stringify(b.local[FORMAT_KEY])), {
		url: SEND_URL,
		bodyTemplate: { action: 'farmList' },
		listTemplate: {},
	});
});

test('Start sends only the ticked targets', async () => {
	const h = harness(
		list(slot({ id: '100' }) + slot({ id: '200', checked: false }) + slot({ id: '300' })),
		{ [FORMAT_KEY]: sendFormat() },
	);
	try {
		await wait(20);
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		h.doc.querySelector('button.startFarmList').dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 1);
		const body = JSON.parse(h.fetches[0].opts.body);
		assert.deepEqual(body.lists[0].targets, [100, 300]);
	} finally {
		h.close();
	}
});

test('Start with nothing ticked is left to the game', async () => {
	const h = harness(
		list(slot({ id: '100', checked: false })),
		{ [FORMAT_KEY]: sendFormat() },
	);
	try {
		await wait(20);
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		h.doc.querySelector('button.startFarmList').dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 0);
		assert.ok(!ev.defaultPrevented, 'native click not blocked');
	} finally {
		h.close();
	}
});
