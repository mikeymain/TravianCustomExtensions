// Namespaced storage + host guard shared by every QoL Max module.
// Loaded in content scripts, the options page and the service worker.
//
//   const store = TravianQoL.createStore('nightMode');          // chrome.storage.local
//   const sync  = TravianQoL.createStore('nightMode', 'sync');  // chrome.storage.sync
//   await store.set({ enabled: true });   // writes key "nightMode.enabled"
//   await store.get(['enabled']);         // -> { enabled: true }
//
// Every module owns exactly one prefix; never touch another module's keys.
(function (root) {
	const ns = (root.TravianQoL = root.TravianQoL || {});

	function createStore(prefix, areaName) {
		if (!prefix || /[^\w-]/.test(prefix)) throw new Error('createStore: bad prefix');
		const dot = `${prefix}.`;
		const area = () => chrome.storage[areaName || 'local'];
		const full = (key) => dot + key;
		const strip = (obj) => {
			const out = {};
			for (const k of Object.keys(obj || {})) {
				if (k.startsWith(dot)) out[k.slice(dot.length)] = obj[k];
			}
			return out;
		};
		return {
			prefix: dot,
			// keys: string | string[] | { key: default } | null (all keys of this prefix)
			async get(keys) {
				if (keys == null) return strip(await area().get(null));
				if (typeof keys === 'string') keys = [keys];
				if (Array.isArray(keys)) return strip(await area().get(keys.map(full)));
				const defaults = {};
				for (const k of Object.keys(keys)) defaults[full(k)] = keys[k];
				return strip(await area().get(defaults));
			},
			async set(values) {
				const out = {};
				for (const k of Object.keys(values)) out[full(k)] = values[k];
				await area().set(out);
			},
			async remove(keys) {
				await area().remove([].concat(keys).map(full));
			},
			// fn(changesWithPrefixStripped). Returns an unsubscribe function.
			onChange(fn) {
				const listener = (changes, name) => {
					if (name !== (areaName || 'local')) return;
					const hit = {};
					for (const k of Object.keys(changes)) {
						if (k.startsWith(dot)) hit[k.slice(dot.length)] = changes[k];
					}
					if (Object.keys(hit).length) fn(hit);
				};
				chrome.storage.onChanged.addListener(listener);
				return () => chrome.storage.onChanged.removeListener(listener);
			},
		};
	}

	// feature.hosts: undefined = every Travian host; otherwise an array of host
	// suffixes, e.g. ['travian.com'] matches travian.com and *.travian.com.
	function hostAllowed(feature, hostname) {
		const hosts = feature && feature.hosts;
		if (!hosts || !hosts.length) return true;
		const h = String(hostname || (root.location && root.location.hostname) || '').toLowerCase();
		return hosts.some((s) => h === s || h.endsWith(`.${s}`));
	}

	ns.createStore = createStore;
	ns.hostAllowed = hostAllowed;
})(globalThis);
