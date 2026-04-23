// Runs on /build.php*. Watches for:
//  1) Successful send (rally-point step 2 confirmation page) → record raid as sent
//  2) "Beginner's protection" error → flag target for BP list
//  3) "Not enough troops" / other inline errors → mark raid cancelled

(() => {
	const params = new URLSearchParams(location.search);
	if (params.get('gid') !== '16') return;

	// Step 2 page: after clicking "Send" on step 1, Travian routes to /build.php?id=rallyId&tt=2
	// with a confirm page showing the outgoing troops summary. Detect it by the confirm button.
	const confirmBtn = document.querySelector('button[value="ok"], input[name="s1"][value="ok"]');
	if (confirmBtn) {
		// User is on the "confirm send" step — nothing to do yet.
	}

	// Scan for error text and BP text
	const text = document.body.innerText || '';
	const bpMatch = text.match(/beginner[’']?s protection until ([0-9\/\.: ]+)/i);
	if (bpMatch) {
		// Target is BP'd; extract coords from URL and notify service worker
		const x = params.get('x'), y = params.get('y');
		if (x && y) {
			chrome.runtime.sendMessage({
				type: 'flp:bpDetected',
				targetId: `${x}|${y}`,
				untilText: bpMatch[1],
			});
		}
	}
})();
