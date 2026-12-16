// Report opener (ex-reportOpener).
// Injects an "Open Unread" button left of "Delete all reports" on the report
// list page. Clicking it collects every unread report's URL and asks the
// background worker to open each one in a background tab.
//
// Compliance note: opens tabs only in direct response to a user click on
// our injected button. No timers, no automated openers, no fetches.
(function () {
	let observer = null;
	let frameId = null;
	const GAP_PX = 4;
	const PLACEMENT_PROPS = [
		'float', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
		'justifySelf', 'alignSelf', 'gridColumn', 'gridRow', 'order', 'verticalAlign',
	];

	function openAllUnread() {
		const links = [];

		document.querySelectorAll('tr').forEach((row) => {
			// 1. Only look at rows with the unread indicator.
			if (!row.querySelector('.messageStatusUnread')) return;

			// 2. Find the report link in this row.
			//    A row also holds links to villages, the rally point, etc.
			//    Accept only a link whose path is /report and has an id param.
			const reportLink = Array.from(row.querySelectorAll('a')).find((a) => {
				try {
					const url = new URL(a.href, location.href);
					return /\/report\/?$/.test(url.pathname) && url.searchParams.has('id');
				} catch {
					return false;
				}
			});

			if (reportLink) links.push(reportLink.href);
		});

		// Dedupe — a single report can appear twice on filtered views.
		const uniqueLinks = [...new Set(links)];
		if (uniqueLinks.length === 0) return;

		chrome.runtime.sendMessage({ action: 'qol_open_tabs', urls: uniqueLinks });
	}

	// The game's "Delete all reports" button: matched by class or label.
	function findDeleteAll() {
		const archiveBtn = document.querySelector('button.archive');
		const root = (archiveBtn && archiveBtn.closest('form')) || document;
		return Array.from(root.querySelectorAll('button')).find((b) =>
			b.id !== '_ro-btn' &&
			(/\bdelete/i.test(b.className) || /delete all/i.test(b.textContent || '')));
	}

	// Put the button directly left of "Delete all reports" without moving it.
	// Delete all goes into a span that copies its own placement (float, grid
	// cell, margins), so the span sits exactly where Delete all sat. Our button
	// is absolutely positioned inside that span, out of the layout flow, so no
	// game button shifts, stretches or wraps.
	function placeBeforeDelete(btn, del) {
		const cs = getComputedStyle(del);
		const span = document.createElement('span');
		span.id = '_ro-group';
		span.style.cssText = 'position:relative;display:' +
			(cs.display === 'block' ? 'block' : 'inline-block');
		for (const p of PLACEMENT_PROPS) span.style[p] = cs[p];
		btn.style.position = 'absolute';
		btn.style.right = '100%';
		btn.style.top = '0';
		btn.style.marginRight = GAP_PX + 'px';
		del.before(span);
		span.append(btn, del);
	}

	// Undo placeBeforeDelete: Delete all back to its own spot, span removed.
	function ungroup() {
		const span = document.getElementById('_ro-group');
		if (!span) return;
		const del = span.querySelector('button:not(#_ro-btn)');
		if (del) span.before(del);
		span.remove();
	}

	// Insert an "Open Unread" button left of "Delete all reports"; fall back to
	// after Archive. Safe to call repeatedly: the id guard prevents duplicates.
	function injectButton() {
		if (document.getElementById('_ro-btn')) return;

		const del = findDeleteAll();
		const archiveBtn = document.querySelector('button.archive');
		if (!del && !archiveBtn) return;
		// While parsing, Delete all may not exist yet: wait instead of falling back.
		if (!del && document.readyState === 'loading') return;

		const btn = document.createElement('button');
		btn.id = '_ro-btn';
		btn.type = 'button';
		btn.className = 'textButtonV1 green'; // Reuse Travian's own button styling.
		btn.innerText = 'Open Unread';
		btn.style.cssText = 'width:auto;padding:0 10px;margin:0 2px;height:25px;white-space:nowrap';
		btn.addEventListener('click', (e) => {
			e.preventDefault();
			openAllUnread();
		});

		if (del) placeBeforeDelete(btn, del);
		else archiveBtn.after(btn);
	}

	function start() {
		// Travian re-renders the report list when the player changes pages or
		// filters, which drops our injected button. A MutationObserver re-injects
		// it on the next frame (no trailing delay) so it appears with the list.
		observer = new MutationObserver(() => {
			if (frameId) return;
			frameId = requestAnimationFrame(() => {
				frameId = null;
				injectButton();
			});
		});
		// Observe the whole document so the button can appear while the page is
		// still parsing (early.js starts this at document_start).
		observer.observe(document, { childList: true, subtree: true });
		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', injectButton, { once: true });
		}
		injectButton();
	}

	window.TravianQoL.register({
		id: 'report-opener',
		label: 'Open all unread reports button',
		description: 'Adds an "Open Unread" button left of Delete all reports on the reports page; one click opens every unread report in a background tab.',
		init() {
			// Page-scope guard: only run on the reports page.
			if (!/\/report/.test(location.pathname)) return;

			start();
		},
		destroy() {
			if (observer) {
				observer.disconnect();
				observer = null;
			}
			if (frameId) cancelAnimationFrame(frameId);
			frameId = null;
			const btn = document.getElementById('_ro-btn');
			if (btn) btn.remove();
			ungroup();
		},
	});
})();
