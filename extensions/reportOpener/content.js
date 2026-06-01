// Collect every unread report on the current page and hand the URLs
// off to the background worker, which opens them in background tabs.
function openAllUnread() {
	const links = [];

	document.querySelectorAll("tr").forEach((row) => {
		// 1. Only look at rows with the unread indicator.
		if (!row.querySelector(".messageStatusUnread")) return;

		// 2. Find the report link in this row.
		//    Each unread row contains an 'id=' link to the report itself
		//    AND a separate 'build.php' link to the attacker's/defender's village.
		//    We want only the report link.
		const reportLink = Array.from(row.querySelectorAll("a")).find(
			(a) => a.href.includes("id=") && !a.href.includes("build.php"),
		);

		if (reportLink) links.push(reportLink.href);
	});

	// Dedupe — a single report can appear twice on filtered views.
	const uniqueLinks = [...new Set(links)];
	if (uniqueLinks.length === 0) return;

	chrome.runtime.sendMessage({ action: "open_tabs", urls: uniqueLinks });
}

// Insert an "Open Unread" button next to the existing Archive button.
// Safe to call repeatedly — the id guard prevents duplicates.
function injectButton() {
	if (document.getElementById("_ro-btn")) return;

	const wrapper = document.querySelector(".buttonWrapper");
	const archiveBtn = document.querySelector("button.archive");
	if (!wrapper || !archiveBtn) return;

	const btn = document.createElement("button");
	btn.id = "_ro-btn";
	btn.type = "button";
	btn.className = "textButtonV1 green"; // Reuse Travian's own button styling.
	btn.innerText = "Open Unread";
	btn.style.cssText =
		"flex:0 1 auto;width:auto;padding:0 10px;margin:0 2px;height:25px";
	btn.addEventListener("click", (e) => {
		e.preventDefault();
		openAllUnread();
	});

	// Wrapper defaults to inline; flex makes the new button line up cleanly.
	wrapper.style.display = "flex";
	archiveBtn.after(btn);
}

// Travian re-renders the report list when the player changes pages or filters,
// which drops our injected button. A debounced MutationObserver re-injects it
// after each render burst settles.
let debounceTimer = null;
const observer = new MutationObserver(() => {
	clearTimeout(debounceTimer);
	debounceTimer = setTimeout(injectButton, 100);
});

function start() {
	observer.observe(document.body, { childList: true, subtree: true });
	injectButton();
}

// At document_idle the body almost always exists, but guard anyway.
if (document.body) {
	start();
} else {
	window.addEventListener("DOMContentLoaded", start);
}

// Clean up on navigation away so we don't leave timers/observers around.
window.addEventListener("pagehide", () => {
	observer.disconnect();
	clearTimeout(debounceTimer);
});
