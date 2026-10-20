// background.js

// Chrome/Firefox cross-browser shim: Chrome lacks the `browser` global
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

// 1. Setup Right-Click Menu
browser.runtime.onInstalled.addListener(() => {
	browser.contextMenus.create({
		id: "calc-troops",
		title: "Calculate Troops Needed",
		contexts: ["selection"],
	});
});

// 2. Handle Right-Click
browser.contextMenus.onClicked.addListener((info, tab) => {
	if (info.menuItemId === "calc-troops") {
		if (!tab?.id) return;
		browser.tabs
			.sendMessage(tab.id, {
				type: "OPEN_CALCULATOR",
				selection: info.selectionText,
			})
			.catch(() => {
				console.log("Loot Wizard: Cannot open on this page.");
			});
	}
});

// 3. Handle Toolbar Icon Click (New)
browser.action.onClicked.addListener((tab) => {
	// Send message to open the overlay with "0" as default value
	browser.tabs
		.sendMessage(tab.id, {
			type: "OPEN_CALCULATOR",
			selection: "0",
		})
		.catch(() => {
			// Fallback: If content script isn't loaded (e.g. on a new tab page), ignore
			console.log("Loot Wizard: Cannot open on this page.");
		});
});
