// Farm list start timer: a real click on Start or Start all records when each
// list was sent. While a list is not due again (its Every (min) setting on the
// Troops needed tab, default 10), its Start button shows the time left.
// Start all shows the time until the first list is due. Lists with every
// target deactivated (disabled Start) show no timer.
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
		if (left <= 0) {
			label?.remove();
			button.classList.remove('qol-fl-wait');
			return;
		}
		if (!label) {
			label = document.createElement('span');
			label.className = 'qol-fl-left';
			button.appendChild(label);
		}
		button.classList.add('qol-fl-wait');
		const text = core().formatLeft(left);
		if (label.textContent !== text) label.textContent = text;
	}

	function paint() {
		if (document.hidden) return;
		const now = Date.now();
		const lists = activeLists();
		for (const { button, key } of lists) paintButton(button, leftFor(key, now));
		for (const button of document.querySelectorAll(`${ONE}.disabled`)) paintButton(button, 0);
		const soonest = lists.length ? Math.min(...lists.map((l) => leftFor(l.key, now))) : 0;
		for (const button of document.querySelectorAll('button.startAllFarmLists')) {
			paintButton(button, button.classList.contains('disabled') ? 0 : soonest);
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
		starts = core().recordStarts(starts, keys, Date.now());
		chrome.storage.local.set({ [STARTS_KEY]: starts });
		paint();
	}

	window.TravianQoL.register({
		id: 'farmlist-start-timer',
		label: 'Farm list start timer',
		description: 'Start buttons show the time left until the list is due again, from its Every (min) setting on the Troops needed tab.',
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
			clickHandler = storageListener = timer = null;
			for (const button of document.querySelectorAll(ANY)) paintButton(button, 0);
		},
	});
})();
