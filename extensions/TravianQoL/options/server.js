// Shared server choice for the settings tabs. The server of the open Travian
// tab wins; otherwise the last choice is reused. Every tab follows one choice,
// and only game-world hosts are listed (lobby, www and support are not servers).
// Removed servers are hidden from every server list; their data is kept, and a
// removed server comes back when a Travian tab on it is open.
(function () {
	const KEY = 'travianQoL.optionsServer';
	const HIDDEN_KEY = 'travianQoL.hiddenServers';
	const GAME_HOST = /^(?:ts\d+|[^.]+\.x\d+)\.(?:[^.]+\.)*travian\.[a-z.]+$/i;
	const TRAVIAN_URL = /^https?:\/\/[^/]*\.travian\.[a-z.]+(\/|$)/i;
	const listeners = new Set();
	let chosen = null;
	let detected = null;
	let hidden = new Set();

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

	/** Hosts left after dropping removed servers. */
	const visible = (hosts) => hosts.filter((h) => !hidden.has(h));

	function remove(host) {
		if (!isGameHost(host) || hidden.has(host)) return;
		hidden = new Set([...hidden, host]);
		chrome.storage.local.set({ [HIDDEN_KEY]: [...hidden] });
		if (chosen === host) {
			chosen = null;
			chrome.storage.local.remove(KEY);
		}
		notify();
	}

	const ready = (async () => {
		const stored = await chrome.storage.local.get([KEY, HIDDEN_KEY]);
		hidden = new Set((stored[HIDDEN_KEY] || []).filter(isGameHost));
		detected = await detect();
		if (detected) {
			chosen = detected;
			chrome.storage.local.set({ [KEY]: detected });
			if (hidden.has(detected)) {
				hidden = new Set([...hidden].filter((h) => h !== detected));
				chrome.storage.local.set({ [HIDDEN_KEY]: [...hidden] });
			}
		} else {
			const saved = stored[KEY];
			chosen = isGameHost(saved) && !hidden.has(saved) ? saved : null;
		}
	})();

	// Another settings window changed the choice or the removed servers.
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area !== 'local') return;
		let changed = false;
		if (changes[HIDDEN_KEY]) {
			hidden = new Set((changes[HIDDEN_KEY].newValue || []).filter(isGameHost));
			if (hidden.has(chosen)) chosen = null;
			changed = true;
		}
		const host = changes[KEY]?.newValue;
		if (changes[KEY] && isGameHost(host) && host !== chosen && !hidden.has(host)) {
			chosen = host;
			changed = true;
		}
		if (changed) notify();
	});

	/**
	 * Adds a remove button after a server select. It removes the selected
	 * server from every list and is disabled when no server is selected.
	 */
	function addRemoveButton(select) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'btn server-pick__remove';
		button.title = 'Remove server';
		button.setAttribute('aria-label', 'Remove server');
		button.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg>';
		const sync = () => {
			button.disabled = select.disabled || !isGameHost(select.value);
		};
		button.addEventListener('click', () => {
			const host = select.value;
			if (!isGameHost(host)) return;
			if (!confirm(`Remove ${host} from the server lists? Its saved data is kept.`)) return;
			remove(host);
		});
		select.addEventListener('change', sync);
		new MutationObserver(sync).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled'] });
		listeners.add(() => queueMicrotask(sync));
		select.after(button);
		sync();
		return button;
	}

	window.TravianQoLServer = {
		ready,
		isGameHost,
		get: () => chosen,
		detected: () => detected,
		set,
		visible,
		remove,
		addRemoveButton,
		/** The chosen server if listed, else the first listed one. Does not change the choice. */
		pick: (hosts) => (hosts.includes(chosen) ? chosen : hosts[0] || ''),
		onChange: (fn) => listeners.add(fn),
	};
})();
