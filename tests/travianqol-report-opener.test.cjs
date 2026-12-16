// Report opener: "Open Unread" sits directly left of "Delete all reports".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const file = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'report-opener', 'index.js');

function harness(buttons, deleteStyle = '') {
	const dom = new JSDOM(
		`<form><div class="buttonWrapper">${buttons}</div></form>
		<style>.delete{${deleteStyle}}</style>`,
		{ url: 'https://ts1.x1.europe.travian.com/report', runScripts: 'outside-only' },
	);
	const w = dom.window;
	let feature = null;
	w.TravianQoL = { register: (f) => { feature = f; } };
	w.requestAnimationFrame = (fn) => setTimeout(fn, 0);
	w.cancelAnimationFrame = (id) => clearTimeout(id);
	w.eval(fs.readFileSync(file, 'utf8'));
	feature.init();
	return { doc: w.document, feature };
}

const GAME_BUTTONS = '<button class="markAllAsRead">Mark all as read</button>' +
	'<button class="archive">Archive</button>' +
	'<button class="delete">Delete all reports</button>';

const order = (doc) => [...doc.querySelectorAll('.buttonWrapper button')].map((b) => b.id || b.className);

test('Open Unread sits in a span with Delete all, out of the layout flow', () => {
	const { doc } = harness(GAME_BUTTONS);
	assert.deepEqual(order(doc), ['markAllAsRead', 'archive', '_ro-btn', 'delete']);
	const btn = doc.getElementById('_ro-btn');
	assert.equal(btn.parentElement.id, '_ro-group');
	assert.equal(btn.style.position, 'absolute');
	assert.equal(btn.style.right, '100%');
});

test('span copies Delete all placement (float right)', () => {
	const { doc } = harness(GAME_BUTTONS, 'float:right');
	assert.equal(doc.getElementById('_ro-group').style.float, 'right');
});

test('no Delete all button: falls back to after Archive once parsed', async () => {
	const { doc } = harness('<button class="archive">Archive</button><button class="x">Other</button>');
	if (doc.readyState === 'loading') {
		await new Promise((r) => doc.addEventListener('DOMContentLoaded', r, { once: true }));
	}
	assert.deepEqual(order(doc), ['archive', '_ro-btn', 'x']);
});

test('does not change the wrapper layout and destroy removes the button', () => {
	const { doc, feature } = harness(GAME_BUTTONS);
	assert.equal(doc.querySelector('.buttonWrapper').style.display, '');
	feature.destroy();
	assert.equal(doc.getElementById('_ro-btn'), null);
	assert.equal(doc.getElementById('_ro-group'), null);
	assert.deepEqual(order(doc), ['markAllAsRead', 'archive', 'delete']);
});
