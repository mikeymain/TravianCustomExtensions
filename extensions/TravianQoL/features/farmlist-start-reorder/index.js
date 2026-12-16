// Farm list start reorder.
// Intercepts the Start button click on farm lists and replays the raid
// request with slot IDs in the current DOM display order.  This makes the
// extension's visual sort (bounty sort, bag % sort, enabled-first) the
// actual raid execution order.
//
// Learning: the first Start click in a session passes through normally.
// The background script observes the request via chrome.webRequest and
// stores the API endpoint and payload structure.  Subsequent clicks are
// intercepted and replayed via the content script's own fetch().
//
// Anti-detection compliance:
//   STO-01 Pass: no data stored in page's JS context
//   INP-01 Pass: no synthetic events dispatched — we capture a real click
//   INP-02 Pass: no .click() calls
//   INP-03 Pass: no prototype modifications
//   JS-01  Pass: content script runs in ISOLATED world
//   DOM-01 Pass: no detectable DOM elements added
//   FETCH  Pass: no monkey-patching of page's fetch/XHR
//   MAIN   Pass: no code in page context
(function () {
	// Learned shape of the game's send request:
	//   POST /api/v1/farm-list/send
	//   {"action":"farmList","lists":[{"id":<listId>,"targets":[<slotId>, ...]}]}
	// Stored as { url, bodyTemplate, listTemplate, headers }.
	const FORMAT_KEY = 'travianQoL.startApiFormat.v3';
	// Older learners only read top-level arrays and never matched the real
	// request; drop whatever they stored.
	const LEGACY_FORMAT_KEYS = ['travianQoL.startApiFormat', 'travianQoL.startApiFormat.v2'];

	let apiFormat = null;
	let clickHandler = null;
	let storageListener = null;

	const START_ONE = 'button.startFarmList:not(.startAllFarmLists)';

	function isStartButton(el) {
		return el?.closest(`${START_ONE}:not(.disabled)`);
	}

	function isStartAllButton(el) {
		return el?.closest('button.startAllFarmLists:not(.disabled)');
	}

	/** Read slot IDs from the DOM in display order (the extension's sort). */
	function getListSlotIds(button) {
		const wrapper = button.closest('.farmListWrapper');
		if (!wrapper) return null;
		const listIdEl = wrapper.querySelector('input[data-farm-list-id]');
		const listId = listIdEl?.dataset?.farmListId ?? null;
		// Only the ticked targets: the game's Start sends just those.
		const rows = wrapper.querySelectorAll(
			'tr.slot:not(.disabled) input[data-slot-id]:checked',
		);
		const slotIds = [...rows].map((input) => input.dataset.slotId);
		return { listId, slotIds };
	}

	/**
	 * Every list Start all would send, each in display order.  Returns null
	 * when a startable list is collapsed (its targets are not rendered), so
	 * the game handles that click itself.
	 */
	function getAllListSlotIds() {
		const lists = [];
		for (const wrapper of document.querySelectorAll('.farmListWrapper')) {
			const start = wrapper.querySelector(START_ONE);
			if (!start || start.classList.contains('disabled')) continue;
			if (!wrapper.querySelector('tr.slot')) return null;
			const data = getListSlotIds(start);
			if (!data || data.listId == null) return null;
			// A startable list with nothing ticked: leave Start all to the game.
			if (!data.slotIds.length) return null;
			lists.push(data);
		}
		return lists.length ? lists : null;
	}

	const toId = (id) => (/^\d+$/.test(String(id)) ? Number(id) : id);

	function isValidFormat(f) {
		return !!f && typeof f.url === 'string' && !!f.bodyTemplate && !!f.listTemplate;
	}

	/** Replay the raid for each { listId, slotIds } with slots in the given order. */
	async function sendRaid(lists) {
		if (!apiFormat) return false;
		const body = {
			...apiFormat.bodyTemplate,
			lists: lists.map(({ listId, slotIds }) => ({
				...apiFormat.listTemplate,
				id: toId(listId),
				targets: slotIds.map(toId),
			})),
		};
		try {
			const resp = await fetch(apiFormat.url, {
				method: 'POST',
				headers: { ...(apiFormat.headers || {}), 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify(body),
			});
			const isJson = /json/i.test(resp.headers.get('content-type') || '');
			if (!resp.ok || resp.redirected || !isJson) return false;
			const data = await resp.json().catch(() => null);
			return !!data && !data.error;
		} catch {
			return false;
		}
	}

	/** Forget a format that failed so the next click goes through natively. */
	function forgetFormat() {
		apiFormat = null;
		chrome.storage.local.remove(FORMAT_KEY);
	}

	function onClick(ev) {
		const btn = isStartButton(ev.target) || isStartAllButton(ev.target);
		if (!btn) return;
		const isAll = btn.classList.contains('startAllFarmLists');
		// Collapsed lists have no rendered rows: leave those to the game.
		const one = isAll ? null : getListSlotIds(btn);
		const lists = isAll ? getAllListSlotIds() : one && one.slotIds.length ? [one] : null;

		if (!apiFormat) {
			// Learning mode: let this click through so the game sends its
			// native request.  The background script stores the API format
			// only if that request carries exactly these lists' slot IDs.
			if (lists) {
				chrome.runtime.sendMessage({
					action: 'qol_start_learn',
					lists: lists.map(({ listId, slotIds }) => ({ listId, slotIds })),
				});
			}
			return;
		}

		if (!lists || lists.some((l) => l.listId == null)) return;

		// Intercept: prevent the game's React handler from firing.
		ev.stopPropagation();
		ev.preventDefault();

		// Visual feedback while the request is in flight.
		btn.classList.add('disabled');
		sendRaid(lists).then((ok) => {
			if (ok) {
				// Reload to sync the game UI with the server state.
				location.assign(location.href);
			} else {
				forgetFormat();
				btn.classList.remove('disabled');
			}
		});
	}

	window.TravianQoL.register({
		id: 'farmlist-start-reorder',
		label: 'Raid order follows sort',
		description:
			'When a sort is active the Start and Start all buttons send raids in the display order instead of the game\'s native order. The first click passes through normally so the extension can learn the API format.',
		init() {
			const url = location.pathname + location.search;
			const onFarmListUrl =
				/^\/(build\.php|building)\b/.test(url) && /\btt=99\b/.test(url);
			const hasFarmListDom =
				document.querySelector(
					'.farmListWrapper, .raidList, [class*="raidList"], [class*="farmList"]',
				) !== null;
			if (!onFarmListUrl && !hasFarmListDom) return;
			if (clickHandler) return;

			chrome.storage.local.remove(LEGACY_FORMAT_KEYS);
			// Load stored API format.
			chrome.storage.local.get([FORMAT_KEY], (res) => {
				apiFormat = isValidFormat(res[FORMAT_KEY]) ? res[FORMAT_KEY] : null;
			});

			clickHandler = onClick;
			// Capture phase: fires before React's delegated handler.
			document.addEventListener('click', clickHandler, true);

			storageListener = (changes, area) => {
				if (area !== 'local') return;
				if (changes[FORMAT_KEY]) {
					const next = changes[FORMAT_KEY].newValue;
					apiFormat = isValidFormat(next) ? next : null;
				}
			};
			chrome.storage.onChanged.addListener(storageListener);
		},
		destroy() {
			if (clickHandler) {
				document.removeEventListener('click', clickHandler, true);
				clickHandler = null;
			}
			if (storageListener) {
				chrome.storage.onChanged.removeListener(storageListener);
				storageListener = null;
			}
			apiFormat = null;
		},
	});
})();
