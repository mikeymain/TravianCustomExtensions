// Shared server choice for the settings tabs. The server of the open Travian
// tab wins; otherwise the last choice is reused. Every tab follows one choice,
// and only game-world hosts are listed (lobby, www and support are not servers).
(function () {
	const KEY = 'travianQoL.optionsServer';
	const GAME_HOST = /^(?:ts\d+|[^.]+\.x\d+)\.(?:[^.]+\.)*travian\.[a-z.]+$/i;
	const TRAVIAN_URL = /^https?:\/\/[^/]*\.travian\.[a-z.]+(\/|$)/i;
	const listeners = new Set();
	let chosen = null;
	let detected = null;

	const isGameHost = (host) => typeof host === 'string' && GAME_HOST.test(host);

	// Needs no "tabs" permission: tab.url is filled in for hosts the extension
	// already has access to, which are the Travian domains.
	async function detect() {
		try {
			const tabs = await chrome.tabs.query({});
			const hosts = tabs.filter((t) => t.url && TRAVIAN_URL.test(t.url))
				.sort((a, b) => Number(b.active) - Number(a.active))
				.map((t) => new URL(t.url).hostname)
				.filter(isGameHost);
			return hosts[0] || null;
		} catch {
			return null;
		}
	}

	function notify() {
		for (const fn of listeners) fn(chosen);
	}

	function set(host) {
		if (!isGameHost(host) || host === chosen) return;
		chosen = host;
		chrome.storage.local.set({ [KEY]: host });
		notify();
	}

	const ready = (async () => {
		detected = await detect();
		if (detected) {
			chosen = detected;
			chrome.storage.local.set({ [KEY]: detected });
		} else {
			const saved = (await chrome.storage.local.get(KEY))[KEY];
			chosen = isGameHost(saved) ? saved : null;
		}
	})();

	// Another settings window changed the choice.
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area !== 'local' || !changes[KEY]) return;
		const host = changes[KEY].newValue;
		if (!isGameHost(host) || host === chosen) return;
		chosen = host;
		notify();
	});

	window.TravianQoLServer = {
		ready,
		isGameHost,
		get: () => chosen,
		detected: () => detected,
		set,
		/** The chosen server if listed, else the first listed one. Does not change the choice. */
		pick: (hosts) => (hosts.includes(chosen) ? chosen : hosts[0] || ''),
		onChange: (fn) => listeners.add(fn),
	};
})();
