// Runs on /build.php*. When the URL has x, y, and eventType prefilled (by us),
// we look up the matching raid instruction in chrome.storage.session and fill
// the appropriate troop[tN] input. We never click Send — the user does that.

(async () => {
	const params = new URLSearchParams(location.search);
	if (params.get('gid') !== '16' || params.get('tt') !== '2') return;
	const x = params.get('x'), y = params.get('y');
	if (!x || !y) return;

	// Retrieve the raid instruction for this target
	const key = `flp_pending_${x}|${y}`;
	const stash = await chrome.storage.session.get(key);
	const instr = stash[key];
	if (!instr) return;

	// Mark this entry consumed so reload doesn't re-fire
	chrome.storage.session.remove(key);

	// Give Travian's scripts a tick to settle
	await new Promise(r => setTimeout(r, 150));

	// Fill the troop count input for the templated unit(s). Supports single-unit
	// and multi-unit (oasis rainbow) templates.
	const units = Array.isArray(instr.units) ? instr.units : [{ unitType: instr.unitType, count: instr.count }];
	for (const { unitType, count, tIndex } of units) {
		// Prefer explicit tIndex; otherwise look it up via the UNIT_T_INDEX table baked into the instruction
		if (!tIndex || !count) continue;
		const input = document.querySelector(`input[name="troop[t${tIndex}]"]`);
		if (!input) continue;
		if (input.disabled) continue; // tribe doesn't have this unit or none available in village
		input.value = String(count);
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}

	// Record the sentAt on our side via message back to service worker
	chrome.runtime.sendMessage({
		type: 'flp:raidArmed',
		targetId: `${x}|${y}`,
		raidId: instr.raidId,
		sentAt: Date.now(),
	});
})();
