chrome.action.onClicked.addListener(async () => {
	const url = chrome.runtime.getURL('dashboard/dashboard.html');
	const existing = await chrome.tabs.query({ url });
	if (existing.length > 0) {
		await chrome.tabs.update(existing[0].id, { active: true });
		await chrome.windows.update(existing[0].windowId, { focused: true });
		return;
	}
	await chrome.tabs.create({ url });
});

chrome.runtime.onInstalled.addListener(() => {
	console.log('[FarmListPro] installed');
});
