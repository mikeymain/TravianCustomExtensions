// Travian Night Mode — popup controller.
// Single toggle: load current state on open, persist & broadcast on change.

const toggle = document.getElementById("toggleNight");

// All Travian TLDs we target. Kept in sync with manifest.content_scripts.matches.
const TRAVIAN_URL_PATTERNS = [
	"*://*.travian.com/*",
	"*://*.travian.de/*",
	"*://*.travian.us/*",
	"*://*.travian.fr/*",
	"*://*.travian.it/*",
	"*://*.travian.cz/*",
	"*://*.travian.pl/*",
	"*://*.travian.ru/*",
	"*://*.travian.tr/*",
	"*://*.travian.ae/*",
	"*://*.travian.net/*",
	"*://*.travian.co.uk/*",
];

// Default to ON when no preference is stored yet — that's the whole point of the extension.
chrome.storage.local.get({ nightMode: true }).then((res) => {
	toggle.checked = res.nightMode;
});

toggle.addEventListener("change", () => {
	const isNight = toggle.checked;
	chrome.storage.local.set({ nightMode: isNight });

	// Tell every open Travian tab to apply/remove the theme immediately,
	// so the player doesn't have to refresh.
	chrome.tabs.query({ url: TRAVIAN_URL_PATTERNS }).then((tabs) => {
		for (const tab of tabs) {
			chrome.tabs.sendMessage(tab.id, { nightMode: isNight }).catch(() => {
				// Tab may not have the content script loaded yet (e.g. just opened).
				// The new tab will pick up the stored preference on its own init.
			});
		}
	});
});
