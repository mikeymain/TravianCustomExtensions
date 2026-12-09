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
const FORMAT_KEY = 'travianQoL.startApiFormat.v2';
const LEGACY_FORMAT_KEY = 'travianQoL.startApiFormat';

/** Minimal slot row with a data-slot-id and data-farm-list-id. */
const slot = ({ id = '100', listId = '1', disabled = false, bounty = 50, units = [[3, 4, 2]], dist = '5.0' } = {}) =>
	`<tr class="slot${disabled ? ' disabled' : ''}">
	<td class="selection"><label class="checkbox"><input data-farm-list-id="${listId}" data-slot-id="${id}" type="checkbox"></label></td>
	<td class="target"><a><span>T (0|0)</span></a></td>
	<td class="troops"><div>${units.map(([tribe, t, n]) => `<span><i class="unit_small tribe${tribe} t${t}"></i><span class="value">${n}</span></span>`).join('')}</div></td>
	<td class="lastRaid"><div class="lastRaidWrapper"><a class="lastRaidReport " href="/report?id=r${id}&amp;s=1"><i class="lastRaidState"></i><span class="value">04:38:03</span></a>
	<div class="lastRaidBounty"><i class="bounty_full_small"></i><span class="value">${bounty}</span></div>
	<div class="averageRaidBounty"><svg viewBox="0 0 82 100"></svg><span class="value">300</span></div></div></td>
	<td class="distance"><span class="value">${dist}</span></td>
	<td class="population"><span class="value">100</span></td></tr>`;

const list = (rows) =>
	`<div class="buildRallyPointFarmList"><div class="farmListWrapper"><table class="slots"><thead><tr><th class="state"></th><th class="lastRaid"></th></tr></thead><tbody>${rows}</tbody></table><button class="startFarmList">Start</button></div></div>`;

function harness(body, stored = {}, response = { ok: true, redirected: false, json: true }) {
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
		assert.deepEqual([...learn.slotIds], ['100', '200'], 'learn message carries slot IDs');
		assert.equal(learn.listId, '1', 'learn message carries list ID');
		// The click was NOT intercepted (no stopPropagation), so it propagates.
		assert.ok(propagated, 'click propagated through');
		assert.equal(h.fetches.length, 0, 'no fetch sent');
	} finally {
		h.close();
	}
});

test('with stored format, click is intercepted and fetch sends slot IDs in DOM order', async () => {
	const format = {
		url: 'https://ts1.x1.europe.travian.com/api/v1/farmList/start',
		bodyTemplate: { action: 'startFarmList' },
		slotIdField: 'slotIds',
		listIdField: 'listId',
	};
	const h = harness(
		list(slot({ id: '300' }) + slot({ id: '100' }) + slot({ id: '200' })),
		{ [FORMAT_KEY]: format },
	);
	try {
		await wait(20);
		const btn = h.doc.querySelector('button.startFarmList');
		const ev = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
		btn.dispatchEvent(ev);
		await wait(10);
		assert.equal(h.fetches.length, 1, 'one fetch sent');
		const body = JSON.parse(h.fetches[0].opts.body);
		assert.deepEqual(body.slotIds, [300, 100, 200], 'slot IDs in DOM order');
		assert.equal(body.listId, 1, 'listId included');
		assert.equal(body.action, 'startFarmList', 'template fields preserved');
	} finally {
		h.close();
	}
});

test('disabled slots are excluded from the reordered raid', async () => {
	const format = {
		url: 'https://ts1.x1.europe.travian.com/api/v1/farmList/start',
		bodyTemplate: {},
		slotIdField: 'slots',
	};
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
		assert.deepEqual(body.slots, [1, 3], 'disabled slot excluded');
	} finally {
		h.close();
	}
});

test('Start All button is not intercepted', async () => {
	const format = {
		url: 'https://example.com/api',
		bodyTemplate: {},
		slotIdField: 'ids',
	};
	const body =
		'<div class="buildRallyPointFarmList"><div class="farmListWrapper"><table class="slots"><tbody>' +
		slot() +
		'</tbody></table><button class="startFarmList startAllFarmLists">Start All</button></div></div>';
	const h = harness(body, { [FORMAT_KEY]: format });
	try {
		await wait(20);
		const btn = h.doc.querySelector('button.startAllFarmLists');
		btn.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, cancelable: true }));
		await wait(10);
		assert.equal(h.fetches.length, 0, 'Start All not intercepted');
	} finally {
		h.close();
	}
});

test('legacy stored format is removed and ignored', async () => {
	const format = { url: 'https://example.com/api', bodyTemplate: {}, slotIdField: 'ids' };
	const h = harness(list(slot({ id: '100' })), { [LEGACY_FORMAT_KEY]: format });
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
]) {
	test(`failed replay (${name}) forgets the format and re-enables Start`, async () => {
		const format = { url: 'https://example.com/api', bodyTemplate: {}, slotIdField: 'ids' };
		const h = harness(list(slot({ id: '100' })), { [FORMAT_KEY]: format }, response);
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
