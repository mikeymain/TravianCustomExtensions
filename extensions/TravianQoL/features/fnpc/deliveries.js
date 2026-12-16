// FNPC - resource income beyond production.
//
// Incoming merchants: read from the marketplace delivery overview for the
// active village, when the user opens it and by a background fetch while an
// FNPC time is shown (at most once per cooldown). Each read replaces that
// village's cached list; FNPC adds the deliveries at their arrival times.
//
// Animal kill rewards: from the oasis raid reports that Animal kill scraping
// (farmlist-oasis-kills) has read. Kills by the active village in the past
// three hours, at each species' reward (ANIMAL_RES), become an hourly income.
// Raid bounty is not counted.
//
// Moved from the NPC Calculator 3.3.1.
(function () {
	const host = window.location.hostname;

	/** Randomises a delay to 70-150% so requests don't follow a fixed rhythm. */
	const jitterMs = (ms) => Math.round(ms * (0.7 + Math.random() * 0.8));
	const isPlayerActive = () => !document.hidden;

	/**
	 * Active village id from a sidebar. `root` may be a parsed DOM (a fetched page).
	 * Fetches here only read the village the user is already on and never send
	 * `newdid=`: that would switch the user's active village on the server.
	 */
	function readDidFromSidebar(root = document) {
		const activeEntry = root.querySelector(
			'.villageList .listEntry.active[data-did], #sidebarBoxVillageList .listEntry.active[data-did]',
		);
		const entryDid = activeEntry?.getAttribute('data-did');
		if (entryDid && /^\d+$/.test(entryDid)) return entryDid;
		const el = root.querySelector(".villageList .listEntry.active a[href*='newdid=']");
		return el?.getAttribute('href')?.match(/newdid=(\d+)/)?.[1] || null;
	}

	const cleanNumber = (text) =>
		parseInt(String(text || '').replace(/[‪-‮‎‏]/g, '').replace(/[−‒–]/g, '-').replace(/[^\d-]/g, ''), 10);

	// Standard worlds span -200..200; a village's map id is
	// (200 - y) * 401 + (x + 201), as in report links (karte.php?d=).
	const WORLD_RADIUS = 200;
	const mapId = (x, y) => (WORLD_RADIUS - y) * (2 * WORLD_RADIUS + 1) + (x + WORLD_RADIUS + 1);

	/** Active village { name, d } from the sidebar, or null. */
	function activeVillage() {
		const entry = document.querySelector('#sidebarBoxVillageList .listEntry.active, .villageList .listEntry.active');
		if (!entry) return null;
		const name = (entry.querySelector('.name')?.textContent || '').trim();
		const x = cleanNumber(entry.querySelector('.coordinatesGrid .coordinateX')?.textContent);
		const y = cleanNumber(entry.querySelector('.coordinatesGrid .coordinateY')?.textContent);
		return { name, d: Number.isFinite(x) && Number.isFinite(y) ? mapId(x, y) : null };
	}

	// Fetch throttle per key: in-page state plus the last fetch time per
	// `${host}|${key}` in storage, so a reload or a second tab does not start
	// the cooldown over.
	const fetchState = {};
	const FETCH_COOLDOWNS_KEY = 'travianQoL.fnpcFetch';
	let fetchCooldowns = {};
	const cooldownId = (key) => `${host}|${key}`;

	/** True if the fetcher may run now; marks it running and records the time. */
	function canFetch(key, cooldownMs) {
		if (!isPlayerActive()) return false;
		const f = (fetchState[key] ??= { isFetching: false, lastTime: 0 });
		const now = Date.now();
		const last = Math.max(f.lastTime, fetchCooldowns[cooldownId(key)] || 0);
		if (f.isFetching || now - last < cooldownMs) return false;
		f.isFetching = true;
		f.lastTime = now;
		fetchCooldowns = { ...fetchCooldowns, [cooldownId(key)]: now };
		chrome.storage.local.set({ [FETCH_COOLDOWNS_KEY]: fetchCooldowns }).catch(() => {});
		return true;
	}

	const DELIVERIES_KEY = 'travianQoL.fnpcDeliveries';
	/** Drop cached deliveries whose arrival is further away than this. */
	const DELIVERY_MAX_AHEAD_MS = 48 * 60 * 60 * 1000;
	const MARKET_RES_ICONS = ['lumber_small', 'clay_small', 'iron_small', 'crop_small'];
	const KILLS_KEY = 'travianQoL.oasisKills';
	// Hero resources per animal killed, Rat..Elephant (as in Oasis history).
	const ANIMAL_RES = [160, 160, 160, 160, 320, 320, 480, 480, 480, 800];
	const ANIMAL_WINDOW_MS = 3 * 60 * 60 * 1000;

	// `${host}_${did}` -> Delivery[], Delivery = { at: epoch ms, res: [w, c, i, cr] }.
	let deliveries = {};
	// farmlist-oasis-kills store: `${host}|${slotId}` -> { kills: [{ t, n, from }] }.
	let oasisKills = {};
	// Writes rebuild the whole stored object, so none may happen before it loads.
	let loaded = false;

	const STORAGE_KEYS = [DELIVERIES_KEY, FETCH_COOLDOWNS_KEY, KILLS_KEY];
	function onStorageChanged(changes, area) {
		if (area !== 'local') return;
		if (changes[DELIVERIES_KEY]) deliveries = changes[DELIVERIES_KEY].newValue || {};
		if (changes[FETCH_COOLDOWNS_KEY]) fetchCooldowns = { ...(changes[FETCH_COOLDOWNS_KEY].newValue || {}) };
		if (changes[KILLS_KEY]) oasisKills = changes[KILLS_KEY].newValue || {};
	}

	/** Loads the cached state; resolves once loaded (also on storage errors). */
	function load() {
		chrome.storage.onChanged.addListener(onStorageChanged);
		return chrome.storage.local.get(STORAGE_KEYS).then((r) => {
			deliveries = r?.[DELIVERIES_KEY] || {};
			oasisKills = r?.[KILLS_KEY] || {};
			const stored = r?.[FETCH_COOLDOWNS_KEY] || {};
			const merged = { ...fetchCooldowns };
			for (const [k, t] of Object.entries(stored)) {
				if (Number.isFinite(t) && !(merged[k] > t)) merged[k] = t;
			}
			fetchCooldowns = merged;
			loaded = true;
		}).catch(() => {});
	}

	function unload() {
		chrome.storage.onChanged.removeListener?.(onStorageChanged);
		loaded = false;
	}

	const digits = (el) => parseInt((el?.textContent || '').replace(/\D/g, ''), 10) || 0;

	/** Resource amounts next to the given icon classes, in [w, c, i, cr] order. */
	function readIconValues(root, icons) {
		return icons.map((cls) => {
			const icon = root.querySelector(`i.${cls}`);
			if (!icon) return 0;
			const next = icon.nextElementSibling;
			return digits(next?.classList.contains('value') ? next : icon.parentElement?.querySelector('.value'));
		});
	}

	/** "01:57:44" -> seconds, or NaN. */
	function clockSeconds(text) {
		const m = (text || '').match(/(\d+):(\d{2}):(\d{2})/);
		return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN;
	}

	/**
	 * Incoming merchant deliveries, from the marketplace delivery overview.
	 * The incoming group is the one with the "Expected total" footer; returning
	 * own merchants (`.delivery.return`) carry nothing into the village.
	 * Returns null when the page has no delivery overview.
	 */
	function parseIncomingMerchants(root, observedAt) {
		const overview = root.querySelector('.deliveriesOverview');
		if (!overview) return null;
		const group = Array.from(overview.querySelectorAll('.group')).find((g) => g.querySelector('.listFooter'));
		const out = [];
		group?.querySelectorAll('.delivery:not(.return)').forEach((d) => {
			const secs = clockSeconds(d.querySelector('.arriveInAt')?.textContent);
			if (!(secs > 0)) return;
			const amounts = readIconValues(d, MARKET_RES_ICONS);
			if (amounts.some((v) => v > 0)) out.push({ at: observedAt + secs * 1000, res: amounts });
		});
		return { list: out, partial: !!group?.querySelector('.showAll') };
	}

	// Arrival times shift by up to a second between scans; compare rounded.
	const deliverySig = (list) => JSON.stringify(list.map((d) => [Math.round(d.at / 10000), d.res]));

	function storeMerchants(key, merchants) {
		const now = Date.now();
		let list = merchants.list;
		if (merchants.partial) {
			// "Show all" hides later deliveries: keep cached ones after the last shown.
			const last = list.reduce((m, d) => Math.max(m, d.at), 0);
			const later = (deliveries[key] || []).filter((d) => d.at > last + 10000);
			list = [...list, ...later];
		}
		const kept = list
			.filter((d) => d.at > now && d.at - now < DELIVERY_MAX_AHEAD_MS)
			.sort((a, b) => a.at - b.at);
		const prev = (deliveries[key] || []).filter((d) => d.at > now);
		if (deliverySig(prev) === deliverySig(kept)) return;
		const pruned = {};
		for (const [k, v] of Object.entries(deliveries)) {
			const upcoming = (Array.isArray(v) ? v : []).filter((d) => d.at > now);
			if (upcoming.length) pruned[k] = upcoming;
		}
		if (kept.length) pruned[key] = kept;
		else delete pruned[key];
		deliveries = pruned;
		chrome.storage.local.set({ [DELIVERIES_KEY]: pruned }).catch(() => {});
	}

	/** Caches merchant deliveries shown on the current page for the active village. */
	function scanDeliveries() {
		if (!loaded) return;
		const did = readDidFromSidebar();
		if (!did) return;
		const merchants = parseIncomingMerchants(document, Date.now());
		if (merchants) storeMerchants(`${host}_${did}`, merchants);
	}

	// Background refresh, so FNPC does not depend on the user opening the
	// marketplace. Reads the active village only (no `newdid=`), at most once
	// per cooldown across tabs, after a randomised wait.
	const DELIVERY_FETCH_COOLDOWN_MS = 5 * 60 * 1000;
	const DELIVERY_FETCH_START_MS = 6000;
	const MARKET_DELIVERIES_URL = '/build.php?gid=17&t=5';
	const waitJittered = (ms) => new Promise((resolve) => setTimeout(resolve, jitterMs(ms)));

	/** Re-reads incoming merchants for the active village; calls onDone after a read. */
	async function fetchDeliveries(onDone) {
		if (!loaded || document.querySelector('.deliveriesOverview')) return;
		const did = readDidFromSidebar();
		if (!did) return;
		const fetchKey = `deliveries_${did}`;
		if (!canFetch(fetchKey, jitterMs(DELIVERY_FETCH_COOLDOWN_MS))) return;
		try {
			await waitJittered(DELIVERY_FETCH_START_MS);
			// Stop if the tab was hidden or the user switched village during the wait.
			if (!loaded || !isPlayerActive() || readDidFromSidebar() !== did) return;
			const res = await fetch(MARKET_DELIVERIES_URL, { credentials: 'include' });
			if (!res.ok) return;
			const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
			if (readDidFromSidebar(doc) !== did) return;
			const merchants = parseIncomingMerchants(doc, Date.now());
			if (merchants) storeMerchants(`${host}_${did}`, merchants);
		} catch {
			/* network errors keep the cached deliveries */
		} finally {
			fetchState[fetchKey].isFetching = false;
		}
		onDone?.();
	}

	/** Upcoming merchant deliveries for the active village as FNPC events. */
	function upcomingDeliveries() {
		const did = readDidFromSidebar();
		if (!did) return [];
		const now = Date.now();
		return (deliveries[`${host}_${did}`] || [])
			.filter((d) => d.at > now && Array.isArray(d.res))
			.map((d) => ({ inHours: (d.at - now) / 3600000, res: d.res }));
	}

	/** Animal reward resources earned by `village` on this server in the window ending at `now`. */
	function animalResources(village, now = Date.now()) {
		let total = 0;
		for (const [id, entry] of Object.entries(oasisKills)) {
			if (!id.startsWith(`${host}|`)) continue;
			for (const k of entry?.kills || []) {
				if (!(now - k.t < ANIMAL_WINDOW_MS) || !k.from) continue;
				const mine = (village.d != null && k.from.d === village.d) || (village.name && k.from.name === village.name);
				if (mine) total += (k.n || []).reduce((s, v, i) => s + (v || 0) * (ANIMAL_RES[i] || 0), 0);
			}
		}
		return total;
	}

	/**
	 * The active village's animal kill rewards as an FNPC income event:
	 * rewards for kills in the past three hours, per hour, split evenly over
	 * the four resources. Null when there were no kills.
	 */
	function animalIncomeEvent() {
		const village = activeVillage();
		if (!village) return null;
		const res = animalResources(village);
		if (res === 0) return null;
		const perResource = res / (ANIMAL_WINDOW_MS / 3600000) / 4;
		return { inHours: 0, prod: [perResource, perResource, perResource, perResource] };
	}

	window.TravianQoLFnpcIncome = {
		load, unload, scanDeliveries, fetchDeliveries, upcomingDeliveries, animalIncomeEvent,
		parseIncomingMerchants, mapId, animalResources,
	};
})();
