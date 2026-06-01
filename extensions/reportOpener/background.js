// Receives a list of report URLs from the content script and opens each one
// in a new background tab (active: false keeps focus on the report list, so
// the player can keep skimming without being yanked into each report).
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
	if (request.action === "open_tabs") {
		request.urls.forEach((url) => {
			chrome.tabs.create({ url: url, active: false });
		});
	}
});
