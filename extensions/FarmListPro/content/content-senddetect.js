// Runs on /build.php*. Watches for:
//  1) Successful send (rally-point step 2 confirmation page) → record raid as sent
//  2) "Beginner's protection" error → flag target for BP list
//  3) "Not enough troops" / other inline errors → mark raid cancelled

(() => {
	const params = new URLSearchParams(location.search);
	if (params.get('gid') !== '16') return;

	// Scan for error text and BP text
	const text = document.body.innerText || '';
	// The comma is kept: "29.04.26, 04:51" would otherwise lose its time.
	const bpMatch = text.match(/beginner[’']?s protection until ([0-9\/\.,: ]+)/i);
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
