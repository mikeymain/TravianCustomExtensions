// Farm list start timer: a real click on Start or Start all records when each
// list was sent. While a list is not due again (its Every (min) setting on the
// Troops needed tab, default 10), its Start button shows the time left.
// Start all shows the time until the first list is due. Once due, the time
// counts on as a negative overdue time. Lists with every target deactivated
// (disabled Start) show no timer. A start also restarts travAlarm's sidebar
// Farm List cards that use the same period, so both timers match.
//
// Compliance note: reads trusted clicks only, never blocks or sends them. No
// fetches. Adds one text span inside each waiting Start button.
(function () {
	const STARTS_KEY = 'travianQoL.farmStarts';
	const SETTINGS_KEY = 'travianQoL.troopsNeeded';
	const ONE = 'button.startFarmList:not(.startAllFarmLists)';
	// Start all has its own class, without startFarmList.
	const ANY = 'button.startFarmList, button.startAllFarmLists';

	let starts = {};
	let settings = {};
	let timer = null;
	let clickHandler = null;
	let storageListener = null;
	// While the game sends, timers stay hidden until its Start buttons settle.
	let sending = false;
	let settleTimer = null;
	let sendObserver = null;
	const SETTLE_MS = 300;
	const SEND_TIMEOUT_MS = 30000;
	let sendStartedAt = 0;

	const core = () => window.TravianQoLStartTimer;
	const host = () => location.hostname;
	const isFarmListPage = () =>
		/^\/(build\.php|building)$/.test(location.pathname) && /\btt=99\b/.test(location.search);

	function listIdOf(button) {
		const input = button.closest('.farmListWrapper')?.querySelector('input[data-farm-list-id]');
		return input ? String(input.dataset.farmListId) : null;
	}

	/** Active lists on the page: their key and Start button. */
	function activeLists() {
		return [...document.querySelectorAll(`.farmListWrapper ${ONE}:not(.disabled)`)]
			.map((button) => ({ button, id: listIdOf(button) }))
			.filter((l) => l.id !== null)
			.map((l) => ({ ...l, key: `${host()}|${l.id}` }));
	}

	function leftFor(key, now) {
		return core().remainingMs(starts[key], core().intervalMs(settings, key), now);
	}

	function paintButton(button, left) {
		let label = button.querySelector(':scope > .qol-fl-left');
		if (left === null) {
			label?.remove();
			button.classList.remove('qol-fl-wait', 'qol-fl-late');
			return;
		}
		if (!label) {
			label = document.createElement('span');
			label.className = 'qol-fl-left';
			button.appendChild(label);
		}
		button.classList.toggle('qol-fl-wait', left > -1000);
		button.classList.toggle('qol-fl-late', left <= -1000);
		const text = core().formatLeft(left);
		if (label.textContent !== text) label.textContent = text;
	}

	function clearAll() {
		for (const button of document.querySelectorAll(ANY)) paintButton(button, null);
	}

	function endSending() {
		sending = false;
		clearTimeout(settleTimer);
		sendObserver?.disconnect();
		sendObserver = null;
		paint();
	}

	const hasStart = (nodes) => [...nodes].some((n) => n.nodeType === 1 && (n.matches(ANY) || n.querySelector(ANY)));

	/** A game change to a Start button: not our own label, not other page ticks. */
	function isStartChange(m) {
		const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
		if (!el || el.closest('.qol-fl-left')) return false;
		if ([...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && n.classList.contains('qol-fl-left'))) return false;
		if (m.type === 'attributes' && m.attributeName === 'class' && el.matches(ANY)) {
			// Our own wait class toggling is not the game.
			const before = new Set(String(m.oldValue || '').split(/\s+/));
			const after = new Set(el.classList);
			before.delete('qol-fl-wait');
			after.delete('qol-fl-wait');
			if (before.size === after.size && [...after].every((c) => before.has(c))) return false;
		}
		return !!el.closest(ANY) || hasStart(m.addedNodes) || hasStart(m.removedNodes);
	}

	/** Hide timers until the game's Start buttons stop changing after a Start. */
	function startSending() {
		sending = true;
		sendStartedAt = Date.now();
		clearAll();
		const settle = () => {
			clearTimeout(settleTimer);
			settleTimer = setTimeout(endSending, SETTLE_MS);
		};
		if (!sendObserver) {
			sendObserver = new MutationObserver((mutations) => {
				if (Date.now() - sendStartedAt > SEND_TIMEOUT_MS) return endSending();
				if (!mutations.some(isStartChange)) return;
				clearAll();
				settle();
			});
			const root = document.getElementById('content') || document.body;
			sendObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'disabled'] });
		}
		settle();
	}

	function paint() {
		if (document.hidden || sending) return;
		const now = Date.now();
		const lists = activeLists();
		for (const { button, key } of lists) paintButton(button, leftFor(key, now));
		for (const button of document.querySelectorAll(`${ONE}.disabled`)) paintButton(button, null);
		// Start all: the soonest list; nothing while any active list was never started here.
		const lefts = lists.map((l) => leftFor(l.key, now));
		const soonest = lefts.length && !lefts.includes(null) ? Math.min(...lefts) : null;
		for (const button of document.querySelectorAll('button.startAllFarmLists')) {
			paintButton(button, button.classList.contains('disabled') ? null : soonest);
		}
	}

	function onClick(ev) {
		if (!ev.isTrusted) return;
		const button = ev.target?.closest?.(ANY);
		if (!button || button.classList.contains('disabled')) return;
		const keys = button.classList.contains('startAllFarmLists')
			? activeLists().map((l) => l.key)
			: [listIdOf(button)].filter((id) => id !== null).map((id) => `${host()}|${id}`);
		if (!keys.length) return;
		const now = Date.now();
		starts = core().recordStarts(starts, keys, now);
		chrome.storage.local.set({ [STARTS_KEY]: starts });
		const intervals = [...new Set(keys.map((key) => core().intervalMs(settings, key)))];
		try {
			chrome.runtime?.sendMessage?.({ action: 'qol_farm_started', intervals, at: now })?.catch?.(() => {});
		} catch {
			// Extension reloaded: the page keeps working, the sidebar is not restarted.
		}
		startSending();
	}

	window.TravianQoL.register({
		id: 'farmlist-start-timer',
		label: 'Farm list start timer',
		description: 'Start buttons show the time left until the list is due again (negative once overdue), from its Every (min) setting on the Troops needed tab. Starting also restarts the matching travAlarm Farm List card.',
		init() {
			if (!isFarmListPage() || clickHandler) return;
			chrome.storage.local.get([STARTS_KEY, SETTINGS_KEY], (res) => {
				starts = res?.[STARTS_KEY] || {};
				settings = res?.[SETTINGS_KEY] || {};
				paint();
			});
			clickHandler = onClick;
			// Window capture: runs before page and other handlers can stop the click.
			window.addEventListener('click', clickHandler, true);
			storageListener = (changes, area) => {
				if (area !== 'local') return;
				if (changes[STARTS_KEY]) starts = changes[STARTS_KEY].newValue || {};
				if (changes[SETTINGS_KEY]) settings = changes[SETTINGS_KEY].newValue || {};
				if (changes[STARTS_KEY] || changes[SETTINGS_KEY]) paint();
			};
			chrome.storage.onChanged.addListener(storageListener);
			timer = setInterval(paint, 1000);
		},
		destroy() {
			if (clickHandler) window.removeEventListener('click', clickHandler, true);
			if (storageListener) chrome.storage.onChanged.removeListener(storageListener);
			clearInterval(timer);
			clearTimeout(settleTimer);
			sendObserver?.disconnect();
			clickHandler = storageListener = timer = sendObserver = null;
			sending = false;
			for (const button of document.querySelectorAll(ANY)) paintButton(button, null);
		},
	});
})();
