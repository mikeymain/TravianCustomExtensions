// Combat simulator Clear all: empties every unit count box on a trusted click.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const file = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'sim-clear', 'index.js');

function harness(url = 'https://ts8.x1.europe.travian.com/building?id=16&tt=3') {
	const dom = new JSDOM(
		`<div id="content"><div id="combatSimulator"><form>
			<div id="switchRoleWrapper"><button class="switch textButtonV1">Play as defender</button></div>
			<div class="role attacker"><table>
				<tr class="troopUnits"><td><input name="unit1" value="343"></td><td><input name="unit10" value="1"></td></tr>
				<tr class="troopLevels"><td class="t1"><input name="unit1" value="7"></td></tr>
			</table><input type="checkbox" name="hero" checked></div>
			<div class="role defender"><table><tr class="troopUnits"><td><input name="unit1" value="5"></td></tr></table><input name="wall" value="20"></div>
		</form></div></div>`,
		{ url, runScripts: 'outside-only' },
	);
	const w = dom.window;
	let feature = null;
	w.TravianQoL = { register: (f) => { feature = f; } };
	// isTrusted cannot be faked: capture the button's click listener instead.
	const add = w.HTMLButtonElement.prototype.addEventListener;
	let onClick = null;
	w.HTMLButtonElement.prototype.addEventListener = function (type, fn, opt) { if (type === 'click') onClick = fn; return add.call(this, type, fn, opt); };
	w.eval(fs.readFileSync(file, 'utf8'));
	feature.init();
	return { w, doc: w.document, feature, trustedClick: () => onClick({ isTrusted: true, preventDefault() {} }) };
}

const clearButton = (doc) => [...doc.querySelectorAll('#switchRoleWrapper button')].find((b) => b.textContent === 'Clear all');

test('adds Clear all beside the role switch', () => {
	const { doc } = harness();
	const b = clearButton(doc);
	assert.ok(b);
	assert.equal(b.className, 'textButtonV1 grey');
	assert.equal(b.type, 'button');
});

test('trusted click empties troop counts only, not smithy levels', () => {
	const { doc, trustedClick } = harness();
	let inputs = 0;
	doc.addEventListener('input', () => inputs++);
	const b = clearButton(doc);
	// jsdom marks dispatched clicks untrusted: they must change nothing.
	b.click();
	assert.equal(doc.querySelector('.attacker [name=unit1]').value, '343');
	trustedClick();
	for (const el of doc.querySelectorAll('.troopUnits [name^=unit]')) assert.equal(el.value, '');
	assert.equal(doc.querySelector('.troopLevels [name=unit1]').value, '7', 'smithy level kept');
	assert.equal(inputs, 3);
	assert.equal(doc.querySelector('[name=wall]').value, '20');
	assert.ok(doc.querySelector('[name=hero]').checked);
});

test('does nothing off the simulator; destroy removes the button', () => {
	assert.equal(clearButton(harness('https://ts8.x1.europe.travian.com/building?id=16&tt=2').doc), undefined);
	const h = harness();
	h.feature.destroy();
	assert.equal(clearButton(h.doc), undefined);
});
