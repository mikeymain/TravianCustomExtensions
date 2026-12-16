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

test('inline layout: Open Unread goes right before Delete all', () => {
	const { doc } = harness(GAME_BUTTONS);
	assert.deepEqual(order(doc), ['markAllAsRead', 'archive', '_ro-btn', 'delete']);
});

test('Delete all floated right: Open Unread floats right after it, showing left of it', () => {
	const { doc } = harness(GAME_BUTTONS, 'float:right');
	assert.deepEqual(order(doc), ['markAllAsRead', 'archive', 'delete', '_ro-btn']);
	assert.equal(doc.getElementById('_ro-btn').style.float, 'right');
});

test('no Delete all button: falls back to after Archive', () => {
	const { doc } = harness('<button class="archive">Archive</button><button class="x">Other</button>');
	assert.deepEqual(order(doc), ['archive', '_ro-btn', 'x']);
});

test('does not change the wrapper layout and destroy removes the button', () => {
	const { doc, feature } = harness(GAME_BUTTONS);
	assert.equal(doc.querySelector('.buttonWrapper').style.display, '');
	feature.destroy();
	assert.equal(doc.getElementById('_ro-btn'), null);
});
