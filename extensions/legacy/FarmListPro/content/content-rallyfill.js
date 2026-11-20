// Runs on /build.php*. When the URL has x, y, and eventType prefilled (by us),
// we look up the matching raid instruction in chrome.storage.session and fill
// the appropriate troop[tN] input. We never click Send — the user does that.

(async () => {
	const params = new URLSearchParams(location.search);
	if (params.get('gid') !== '16' || params.get('tt') !== '2') return;
	const x = params.get('x'), y = params.get('y');
	if (!x || !y) return;

	const key = `flp_pending_${x}|${y}`;
	console.log('[FLP rallyfill] looking up', key);

	// Read from session storage (requires TRUSTED_AND_UNTRUSTED access level set in background)
	let instr = null;
	try {
		const stash = await chrome.storage.session.get(key);
		instr = stash[key];
	} catch (e) {
		console.warn('[FLP rallyfill] session read failed, falling back to local:', e);
	}

	// Fallback: dashboard may mirror the stash into local storage
	if (!instr) {
		const local = await chrome.storage.local.get(key);
		instr = local[key];
	}

	console.log('[FLP rallyfill] instr:', instr);
	if (!instr) return;

	// Consume
	try { await chrome.storage.session.remove(key); } catch {}
	await chrome.storage.local.remove(key);

	// Give Travian's scripts a tick to settle
	await new Promise(r => setTimeout(r, 200));

	const units = Array.isArray(instr.units) ? instr.units : [{ unitType: instr.unitType, count: instr.count, tIndex: instr.tIndex }];
	let filled = 0;
	for (const { count, tIndex } of units) {
		if (!tIndex || !count) continue;
		const input = document.querySelector(`input[name="troop[t${tIndex}]"]`);
		if (!input) { console.log('[FLP rallyfill] no input for t' + tIndex); continue; }
		if (input.disabled) { console.log('[FLP rallyfill] input t' + tIndex + ' disabled'); continue; }
		input.value = String(count);
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
		filled++;
	}
	console.log('[FLP rallyfill] filled ' + filled + ' inputs');

	chrome.runtime.sendMessage({
		type: 'flp:raidArmed',
		targetId: `${x}|${y}`,
		raidId: instr.raidId,
		sentAt: Date.now(),
	}).catch(() => {});
})();
