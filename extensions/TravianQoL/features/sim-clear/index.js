// Combat simulator Clear all.
// Adds a "Clear all" button next to "Play as defender" on the rally point
// combat simulator. A trusted click empties every troop count box (attacker
// and defender). Smithy levels, hero, buildings and village stay as they are.
//
// Compliance note: reads trusted clicks only. Writes input values with the
// native setter and dispatches input so the game's own form state updates.
// No clicks on game controls, no submit, no network calls. The button uses the
// game's own button class and carries no extension class, id or attribute; it
// is tracked in this closure and removed on destroy.
(function () {
	const UNIT_INPUTS = '#combatSimulator tr.troopUnits input[name^="unit"]';
	const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

	let button = null;
	let observer = null;

	function clearUnits() {
		for (const input of document.querySelectorAll(UNIT_INPUTS)) {
			if (!/^unit\d+$/.test(input.name) || input.value === '') continue;
			nativeValue.set.call(input, '');
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
	}

	function makeButton() {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'textButtonV1 grey';
		b.textContent = 'Clear all';
		b.style.marginLeft = '8px';
		b.addEventListener('click', (e) => {
			e.preventDefault();
			if (!e.isTrusted) return;
			clearUnits();
		});
		return b;
	}

	/** Keeps the button beside the role switch while the simulator re-renders. */
	function place() {
		const wrapper = document.querySelector('#combatSimulator #switchRoleWrapper');
		if (!wrapper) return;
		if (button && button.parentElement === wrapper) return;
		button ||= makeButton();
		wrapper.appendChild(button);
	}

	window.TravianQoL.register({
		id: 'sim-clear',
		label: 'Combat simulator Clear all',
		description: 'Adds a Clear all button to the combat simulator that empties every unit count.',
		init() {
			if (!/^\/(build\.php|building)$/.test(location.pathname) || !/\btt=3\b/.test(location.search)) return;
			place();
			observer = new MutationObserver(place);
			observer.observe(document.getElementById('content') || document.body, { childList: true, subtree: true });
		},
		destroy() {
			observer?.disconnect();
			button?.remove();
			observer = button = null;
		},
	});
})();
