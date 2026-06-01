// Runs on /report* (T4.6). Two modes:
//  1) Inbox/category page (e.g. /report or /report/overview, /report/offensive, etc.)
//     → scrape visible report-id rows, filter out adventures/oasis/defensive/animal-killed,
//     POST flp:reportSeen with new IDs.
//  2) Single-report page (/report?id=NNNN%7Cxxxxxx&...) → read #reportWrapper.outerHTML
//     and POST flp:reportScraped.

(() => {
	const path = location.pathname || '';
	const search = location.search || '';

	// --- Single report mode ---------------------------------------------------
	// Both URL shapes must work: with hash (`?id=NNN%7Cabcd&s=1`, used by the
	// inbox link path) and without (`?id=NNN&s=1`, used by manual navigation
	// and our bulk-rescrape opener). The hash is optional metadata; the report
	// renders identically either way.
	const idHashMatch = search.match(/[?&]id=(\d+)(?:%7C|\|)([0-9a-f]+)/i);
	const idOnlyMatch = idHashMatch ? null : search.match(/[?&]id=(\d+)\b/);
	const idMatch = idHashMatch || idOnlyMatch;
	const wrapper = document.querySelector('#reportWrapper');
	if (idMatch && wrapper) {
		// Skip hero adventures opened by the user — they share the /report?id=
		// URL shape but have no raid pipeline. Inbox-mode filters these too;
		// this catches the manual-open path where the inbox filter never ran.
		const subj = (wrapper.querySelector('.subject')?.innerText || '').toLowerCase();
		if (subj.includes('adventure')) return;
		try {
			chrome.runtime.sendMessage({
				type: 'flp:reportScraped',
				reportId: idMatch[1],
				hash: idHashMatch ? idHashMatch[2] : null,
				html: wrapper.outerHTML,
				url: location.href,
			});
		} catch (e) {
			console.warn('[FLP reports] could not POST single report:', e);
		}
		return;
	}

	// --- Inbox / category mode ------------------------------------------------
	// Defensive category — never scrape (per user requirement).
	if (/^\/report\/defensive\b/.test(path)) return;

	// Find all report rows. The inbox renders a table where each row links to
	// /build.php?id=39&tt=2&reportId=NNNN&readReport=1; we can read the reportId
	// from the href without opening the row.
	const rows = [];
	const rowEls = document.querySelectorAll('tr, .reportRow, [class*=report]');
	for (const el of rowEls) {
		const link = el.querySelector ? el.querySelector('a[href*="reportId="]') : null;
		if (!link) continue;
		const href = link.getAttribute('href') || '';
		const m = href.match(/reportId=(\d+)/);
		if (!m) continue;
		const reportId = m[1];

		const subjectText = (el.innerText || el.textContent || '').slice(0, 200).toLowerCase();
		// Hard skip: hero adventures (separate event type, no raid pipeline).
		// Oasis raids ARE first-class — they drive per-village oasis lists.
		if (subjectText.includes('adventure')) continue;

		// Detect verb hint for the background's match logic.
		let kindHint = null;
		if (/\bscouts\b/.test(subjectText)) kindHint = 'scout';
		else if (/\braids\b/.test(subjectText)) kindHint = 'raid';

		rows.push({ reportId, kindHint });
		if (rows.length >= 50) break; // page cap; alarm will catch the rest next tick
	}

	if (rows.length === 0) return;

	try {
		chrome.runtime.sendMessage({
			type: 'flp:reportSeen',
			rows,
			category: path,
			url: location.href,
		});
	} catch (e) {
		console.warn('[FLP reports] could not POST inbox rows:', e);
	}
})();
