// Resource full-at clock time.
// The stock-bar tooltips ("Full in: 3:54:46" / "Empty in: ...") show a
// countdown that Travian renders once, at page load. This feature appends the
// matching clock time, e.g. "Full in: 3:54:46 (at 18:42)".
//
// Tooltips are tippy.js popups. When one opens, tippy sets aria-describedby
// on the hovered stock-bar button, pointing at the popup's id. We watch that
// attribute and annotate the popup text.
//
// With trade routes stored (trade-route-production), the countdown itself is
// recomputed from the net production: the resources page table value when it
// shows net values, otherwise the game's rate plus the route balance.
//
// Compliance note: read-only DOM work on our own tooltip text. No clicks,
// no network calls.
(function () {
	const MARK_CLASS = 'tqol-full-at';
	const DURATION_RE = /(\d+):(\d{2}):(\d{2})/;
	const NEVER = 'never';
	// A countdown we may have written: a duration or "never".
	const COUNTDOWN_RE = /\d+:\d{2}:\d{2}|never/;
	const ENABLED_KEY = 'travianQoL.enabled';
	const ROUTES_FEATURE = 'trade-route-production';
	const RESOURCE_COUNT = 4;
	const SECONDS_PER_HOUR = 3600;

	let observer = null;
	// Travian re-renders open tooltips, which drops our span; this watches the
	// open popup and re-annotates it.
	let popupObserver = null;
	// Set once the countdown is seen counting down live; the clock is then
	// relative to now rather than to page load.
	let ticking = false;
	let lastSample = null;
	// Stored trade routes for this server, or null when none / feature off.
	let routes = null;
	let routesEnabled = true;
	let storageListener = null;
	// Countdown texts we wrote, per key, so they are not read back as the game's.
	const written = new Map();
	// Game production per hour per key, derived from the game's countdown.
	const gameRates = new Map();
	// "Full in" / "Empty in" label: the texts we wrote, and the game's direction.
	const LABEL_RE = /\b(full|empty)\s+in\b/i;
	const writtenLabels = new Map();
	const gameEmptying = new Map();

	function formatClock(date) {
		const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
		const now = new Date();
		if (date.toDateString() === now.toDateString()) return time;
		const tomorrow = new Date(now);
		tomorrow.setDate(now.getDate() + 1);
		if (date.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
		return `${date.toLocaleDateString([], { weekday: 'short' })} ${time}`;
	}

	// A static countdown is relative to page load; a live one to now.
	function clockFor(textNode, key) {
		const m = textNode.nodeValue.match(DURATION_RE);
		if (!m) return null;
		const seconds = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
		const now = Date.now();
		if (lastSample && lastSample.key === key && lastSample.seconds !== seconds) {
			const elapsed = (now - lastSample.at) / 1000;
			if (Math.abs(lastSample.seconds - seconds - elapsed) < 3) ticking = true;
		}
		if (!lastSample || lastSample.key !== key || lastSample.seconds !== seconds) {
			lastSample = { key, seconds, at: now };
		}
		const base = ticking ? now : performance.timeOrigin;
		return formatClock(new Date(base + seconds * 1000));
	}

	const pad = (n) => String(n).padStart(2, '0');

	function formatDuration(seconds) {
		const s = Math.max(0, Math.round(seconds));
		return `${Math.floor(s / SECONDS_PER_HOUR)}:${pad(Math.floor((s % SECONDS_PER_HOUR) / 60))}:${pad(s % 60)}`;
	}

	function durationSeconds(text) {
		const m = String(text).match(DURATION_RE);
		return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
	}

	/** Resource index 0-3 of a stock-bar button, from its value id (l1-l4). */
	function resourceIndexOf(button) {
		const id = button?.querySelector('.value[id^="l"]')?.id || '';
		const idx = parseInt(id.slice(1), 10) - 1;
		return idx >= 0 && idx < RESOURCE_COUNT ? idx : -1;
	}

	function readNum(el) {
		return window.TravianQoLTradeRoutes?.parseNum(el?.textContent) ?? null;
	}

	/** Net production per hour for resource `idx`, or null to keep the game's countdown. */
	function netRate(idx, gameRate) {
		const core = window.TravianQoLTradeRoutes;
		if (!core || !routesEnabled || !routes) return null;
		// The resources page table already shows net values when routes apply.
		if (core.isResourcesPage() && core.isApplied()) {
			const cell = document.querySelectorAll('#production tbody tr td.num')[idx];
			return readNum(cell);
		}
		const did = core.activeVillageId();
		if (!did || gameRate === null) return null;
		const delta = core.balancePerHour(routes, did)[idx];
		return delta ? gameRate + delta : null;
	}

	/** The tooltip text node holding the "Full in" / "Empty in" label, or null. */
	function findLabel(box) {
		const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			if (LABEL_RE.test(n.nodeValue)) return n;
		}
		return null;
	}

	/**
	 * Whether the game's own countdown is "Empty in". Read from the label
	 * unless the label is one we rewrote; then the stored game direction is kept.
	 */
	function gameIsEmptying(label, key, node) {
		if (!label) return /empty/i.test(node.parentNode?.textContent || node.nodeValue);
		const word = label.nodeValue.match(LABEL_RE)[1].toLowerCase();
		if (writtenLabels.get(key) !== word) gameEmptying.set(key, word === 'empty');
		return gameEmptying.get(key) === true;
	}

	/** Rewrites the label to "Full in" or "Empty in"; the game's styling stays. */
	function setLabel(label, key, emptying) {
		if (!label) return;
		const target = emptying ? 'Empty' : 'Full';
		const next = label.nodeValue.replace(LABEL_RE, (m, word) =>
			m.replace(word, word[0] === word[0].toLowerCase() ? target.toLowerCase() : target));
		writtenLabels.set(key, target.toLowerCase());
		if (next !== label.nodeValue) label.nodeValue = next;
	}

	/**
	 * Replaces the duration in `node` with the trade-route-adjusted one, and
	 * the label with the direction of the net production.
	 * Returns seconds from now, null when not adjusted, or Infinity for never.
	 */
	function adjustCountdown(node, key, button, box) {
		const idx = resourceIndexOf(button);
		if (idx < 0) return null;
		const stock = readNum(document.getElementById(`l${idx + 1}`));
		const store = button.closest('.warehouseWrapper, .granaryWrapper, .warehouse, .granary')
			?.querySelector('.capacity .value')
			|| document.querySelector(`#stockBar .${idx === 3 ? 'granary' : 'warehouse'} .capacity .value`);
		const capacity = readNum(store);
		if (stock === null || capacity === null) return null;
		const label = box ? findLabel(box) : null;
		const gameEmpty = gameIsEmptying(label, key, node);
		const shown = node.nodeValue.match(DURATION_RE)?.[0];
		if (shown && shown !== written.get(key)) {
			const secs = durationSeconds(shown);
			if (secs > 0) {
				const left = gameEmpty ? -stock : capacity - stock;
				gameRates.set(key, (left / secs) * SECONDS_PER_HOUR);
			}
		}
		const rate = netRate(idx, gameRates.get(key) ?? null);
		if (rate === null) return null;
		// Direction follows the net rate, not the game's label.
		const emptying = label ? rate < 0 : gameEmpty;
		let seconds = Infinity;
		if (emptying ? rate < 0 : rate > 0) {
			const left = emptying ? stock : capacity - stock;
			seconds = (left / Math.abs(rate)) * SECONDS_PER_HOUR;
		}
		setLabel(label, key, emptying);
		const text = Number.isFinite(seconds) ? formatDuration(seconds) : NEVER;
		written.set(key, text);
		const next = node.nodeValue.replace(COUNTDOWN_RE, text);
		if (next !== node.nodeValue) node.nodeValue = next;
		return seconds;
	}

	function annotate(popup, key, button) {
		const box = popup.querySelector('.tippy-content');
		if (!box) return;
		const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (node.parentNode.classList?.contains(MARK_CLASS)) continue;
			const ours = written.get(key) === NEVER && node.nodeValue.includes(NEVER);
			if (!DURATION_RE.test(node.nodeValue) && !ours) continue;
			const adjusted = button ? adjustCountdown(node, key, button, box) : null;
			let clock = null;
			if (adjusted === null) clock = clockFor(node, key);
			else if (Number.isFinite(adjusted)) clock = formatClock(new Date(Date.now() + adjusted * 1000));
			const text = clock ? ` (at ${clock})` : '';
			const next = node.nextSibling;
			const span = next?.classList?.contains(MARK_CLASS) ? next : document.createElement('span');
			box.querySelectorAll(`.${MARK_CLASS}`).forEach((el) => el !== span && el.remove());
			if (span.textContent !== text) span.textContent = text;
			if (span !== next) {
				span.className = MARK_CLASS;
				node.parentNode.insertBefore(span, next);
			}
			return;
		}
	}

	function watchPopup(popup, key, button) {
		popupObserver?.disconnect();
		popupObserver = new MutationObserver(() => {
			if (!popup.isConnected) {
				popupObserver?.disconnect();
				popupObserver = null;
				return;
			}
			annotate(popup, key, button);
		});
		popupObserver.observe(popup, { childList: true, subtree: true, characterData: true });
	}

	function handleButton(button) {
		const id = button.getAttribute('aria-describedby');
		if (!id) {
			popupObserver?.disconnect();
			popupObserver = null;
			return;
		}
		const idx = resourceIndexOf(button);
		const key = idx >= 0 ? `r${idx}` : button.closest('.warehouse, .granary')?.className || id;
		// Tippy fills the popup content right after setting the attribute.
		requestAnimationFrame(() => {
			const popup = document.getElementById(id);
			if (!popup) return;
			annotate(popup, key, button);
			watchPopup(popup, key, button);
		});
	}

	function loadRoutes() {
		const core = window.TravianQoLTradeRoutes;
		if (!core) return;
		const key = core.storageKey();
		chrome.storage.sync.get(ENABLED_KEY, (sync) => {
			if (chrome.runtime?.lastError) return;
			routesEnabled = sync?.[ENABLED_KEY]?.[ROUTES_FEATURE] !== false;
		});
		chrome.storage.local.get(key, (res) => {
			if (chrome.runtime?.lastError) return;
			const all = res?.[key];
			routes = all && Object.keys(all).length ? all : null;
		});
		storageListener = (changes, area) => {
			if (area === 'local' && changes[key]) routes = changes[key].newValue || null;
			if (area === 'sync' && changes[ENABLED_KEY]) {
				routesEnabled = changes[ENABLED_KEY].newValue?.[ROUTES_FEATURE] !== false;
			}
		};
		chrome.storage.onChanged?.addListener(storageListener);
	}

	function start() {
		const bar = document.getElementById('stockBar');
		if (!bar) return;
		observer = new MutationObserver((mutations) => {
			for (const m of mutations) {
				if (m.target.classList?.contains('stockBarButton')) handleButton(m.target);
			}
		});
		observer.observe(bar, {
			subtree: true,
			attributes: true,
			attributeFilter: ['aria-describedby'],
		});
	}

	window.TravianQoL.register({
		id: 'resource-full-time',
		label: 'Resource full-at time',
		description: 'Adds the clock time to the "Full in" / "Empty in" countdown in the resource bar tooltips; the countdown includes stored trade routes.',
		init() {
			loadRoutes();
			if (document.body) start();
			else window.addEventListener('DOMContentLoaded', start, { once: true });
		},
		destroy() {
			observer?.disconnect();
			observer = null;
			popupObserver?.disconnect();
			popupObserver = null;
			if (storageListener) chrome.storage.onChanged?.removeListener(storageListener);
			storageListener = null;
			written.clear();
			gameRates.clear();
			writtenLabels.clear();
			gameEmptying.clear();
			document.querySelectorAll(`.${MARK_CLASS}`).forEach((el) => el.remove());
		},
	});
})();
