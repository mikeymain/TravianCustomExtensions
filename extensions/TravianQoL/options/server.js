// Shared server choice for the settings tabs. The server of the open Travian
// tab wins; otherwise the last choice is reused. Every tab follows one choice,
// and only game-world hosts are listed (lobby, www and support are not servers).
// Every tab lists the same servers: each one QoL has stored data for.
// Removed servers are hidden from every server list; their data is kept, and a
// removed server comes back when a Travian tab on it is open.
(function () {
	const KEY = 'travianQoL.optionsServer';
	const HIDDEN_KEY = 'travianQoL.hiddenServers';
	const GAME_HOST = /^(?:ts\d+|[^.]+\.x\d+)\.(?:[^.]+\.)*travian\.[a-z.]+$/i;
	const TRAVIAN_URL = /^https?:\/\/[^/]*\.travian\.[a-z.]+(\/|$)/i;
	// Stores keyed by `<host>|<id>` rather than by a host suffix.
	const HOST_ID_KEYS = ['travianQoL.farmTargets', 'travianQoL.raidFill', 'travianQoL.oasisKills', 'travianQoL.farmSlots'];
	const HOST_SUFFIX = /[._]((?:ts\d+|[^._]+\.x\d+)\.(?:[^.]+\.)*travian\.[a-z.]+)$/i;
	const listeners = new Set();
	let chosen = null;
	let detected = null;
	let hidden = new Set();
	let known = new Set();

	const isGameHost = (host) => typeof host === 'string' && GAME_HOST.test(host);

	/** Game hosts a stored entry belongs to, from its key suffix or its `<host>|<id>` keys. */
	function hostsOf(key, value) {
		const hosts = [];
		const suffix = key.match(HOST_SUFFIX)?.[1];
		if (suffix) hosts.push(suffix);
		if (HOST_ID_KEYS.includes(key) && value && typeof value === 'object') {
			for (const id of Object.keys(value)) hosts.push(id.split('|')[0]);
		}
		return hosts.filter(isGameHost);
	}

	/** Adds hosts to the shared list; true when one was new. */
	function learn(hosts) {
		const fresh = hosts.filter((h) => isGameHost(h) && !known.has(h));
		if (fresh.length) known = new Set([...known, ...fresh]);
		return fresh.length > 0;
	}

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
		const stored = await chrome.storage.local.get(null);
		hidden = new Set((stored[HIDDEN_KEY] || []).filter(isGameHost));
		learn(Object.entries(stored).flatMap(([key, value]) => hostsOf(key, value)));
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
		learn([detected, chosen]);
	})();

	// Another settings window changed the choice or the removed servers.
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area !== 'local') return;
		let changed = learn(Object.entries(changes).flatMap(([key, change]) => hostsOf(key, change.newValue)));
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
		/** Every server with stored data, minus removed ones; the same for every tab. */
		list: () => visible([...known]).sort(),
		remove,
		addRemoveButton,
		/** The chosen server if listed, else the first listed one. Does not change the choice. */
		pick: (hosts) => (hosts.includes(chosen) ? chosen : hosts[0] || ''),
		onChange: (fn) => listeners.add(fn),
	};
})();
