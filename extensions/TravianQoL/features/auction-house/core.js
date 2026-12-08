// Auction house core: pure parsing of the hero auction DOM. No DOM globals at load time.
(function (root) {
	if (root.TravianQoLAuction) return;

	const TIER_CLASSES = ['tier1', 'tier2', 'tier3', 'consumable'];
	const SLOT_CLASSES = ['bag', 'inventory', 'rightHand', 'leftHand', 'body', 'shoes', 'helmet', 'horse'];
	const TYPE_CLASS = /^item\d+$/;
	const QTY_PATTERN = /\(\s*x\s*(\d+)\s*\)/i;
	const SOLD_DATE_PATTERN = /^(\d{1,2})\.(\d{1,2}),\s*(\d{1,2}):(\d{2})$/;
	const DAY_MS = 86400000;
	const MINUTE_MS = 60000;
	const SECOND_MS = 1000;

	function text(node) {
		return node ? node.textContent.trim() : null;
	}

	function attrOf(scope, selector, name) {
		const el = scope.querySelector(selector);
		return el ? el.getAttribute(name) : null;
	}

	/** Parses "HH:MM:SS" (hours may exceed 24) or "D:HH:MM:SS". Returns seconds or null. */
	function parseDuration(value) {
		const parts = String(value ?? '').trim().split(':');
		if (parts.length < 3 || parts.length > 4) return null;
		if (parts.some((part) => !/^\d+$/.test(part))) return null;
		const nums = parts.map(Number);
		const [seconds, minutes, hours, days = 0] = nums.slice().reverse();
		if (minutes > 59 || seconds > 59) return null;
		if (nums.length === 4 && hours > 23) return null;
		return days * 86400 + hours * 3600 + minutes * 60 + seconds;
	}

	/** "07.12, 18:45" (DD.MM, HH:MM local). Year of `now`; one year back when that lands over a day ahead. */
	function parseSoldDate(value, now) {
		const match = SOLD_DATE_PATTERN.exec(String(value ?? '').trim());
		if (!match) return null;
		const [day, month, hour, minute] = match.slice(1).map(Number);
		if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
		const build = (year) => new Date(year, month - 1, day, hour, minute).getTime();
		const thisYear = new Date(now).getFullYear();
		const candidate = build(thisYear);
		return candidate > now + DAY_MS ? build(thisYear - 1) : candidate;
	}

	/** Quantity from "(xN)" anywhere in the text. Default 1. */
	function parseQty(value) {
		const match = QTY_PATTERN.exec(String(value ?? ''));
		return match ? Math.max(1, parseInt(match[1], 10)) : 1;
	}

	/** Digits only ("1.556" -> 1556). Null when there are no digits. */
	function num(value) {
		const digits = String(value ?? '').replace(/\D/g, '');
		return digits ? parseInt(digits, 10) : null;
	}

	/** Item type id ("item106") from the inner .item of .heroItem, or null. */
	function rowType(tr) {
		for (const el of tr.querySelectorAll('.heroItem .item')) {
			const cls = Array.from(el.classList).find((name) => TYPE_CLASS.test(name));
			if (cls) return cls;
		}
		return null;
	}

	/** Tier and slot from the .heroItem classes. Either may be null. */
	function rowSlot(tr) {
		const hero = tr.querySelector('.heroItem');
		if (!hero) return { tier: null, slot: null };
		const find = (names) => names.find((name) => hero.classList.contains(name)) ?? null;
		return { tier: find(TIER_CLASSES), slot: find(SLOT_CLASSES) };
	}

	function nameOf(tr) {
		return text(tr.querySelector('td.itemInformation strong')) || '';
	}

	/** Seconds shown in the timer under `cellSelector`, or null when no timer parses. */
	function timerSeconds(tr, cellSelector) {
		return parseDuration(text(tr.querySelector(`${cellSelector} .timerReact`)));
	}

	function bidderOf(tr) {
		const badge = tr.querySelector('.highestBidderBadge');
		if (!badge) return null;
		return badge.classList.contains('self') ? 'self' : 'other';
	}

	function parseListRow(tr, now) {
		const type = rowType(tr);
		const price = num(text(tr.querySelector('td.itemInformation .valueWrapper span')));
		if (!type || price === null) return null;
		const qty = parseQty(text(tr.querySelector('td.itemInformation span')));
		const seconds = timerSeconds(tr, 'td.finishedAt');
		// A row is finished only when the game marks it, or shows no timer at all: a timer that
		// does not parse (mid-render) must not turn a live price into a final one.
		const finished = tr.classList.contains('finished') || !tr.querySelector('td.finishedAt .timerReact');
		return {
			type,
			name: nameOf(tr),
			qty,
			price,
			unit: Math.round(price / qty),
			bids: num(text(tr.querySelector('td.bidCount'))),
			bidder: bidderOf(tr),
			finished,
			endsAt: finished || seconds === null ? null : now + seconds * SECOND_MS,
			nextBid: num(attrOf(tr, 'input[name="bidAmount"]', 'placeholder')),
			...rowSlot(tr),
		};
	}

	function parseGroupRow(tr, now) {
		const type = rowType(tr);
		const nextPrice = num(text(tr.querySelector('td.nextPrice .valueWrapper')));
		if (!type || nextPrice === null) return null;
		const seconds = timerSeconds(tr, 'td.nextFinishAt');
		return {
			type,
			name: nameOf(tr),
			meta: text(tr.querySelector('td.itemInformation .itemMeta')),
			count: num(text(tr.querySelector('td.auctionsCount'))),
			nextEndsAt: seconds === null ? null : now + seconds * SECOND_MS,
			nextPrice,
			...rowSlot(tr),
		};
	}

	function parseSoldRow(tr, now) {
		const type = rowType(tr);
		const payout = num(text(tr.querySelector('td.payout .valueWrapper span')));
		const at = parseSoldDate(text(tr.querySelector('td.finishedAt')), now);
		if (!type || payout === null || at === null) return null;
		return {
			type,
			name: nameOf(tr),
			qty: parseQty(text(tr.querySelector('td.itemInformation span'))),
			bids: num(text(tr.querySelector('td.bidCount'))),
			payout,
			at,
		};
	}

	/** "sold" (th.payout), "group" (th.auctionsCount), "list" (th.maximumBid) or null. */
	function tableKind(table) {
		if (!table) return null;
		if (table.querySelector('th.payout')) return 'sold';
		if (table.querySelector('th.auctionsCount')) return 'group';
		if (table.querySelector('th.maximumBid')) return 'list';
		return null;
	}

	function parseTable(table, parseRow, now) {
		if (!table) return [];
		return Array.from(table.querySelectorAll('tr'))
			.filter((tr) => tr.querySelector('td'))
			.map((tr) => parseRow(tr, now))
			.filter((row) => row !== null);
	}

	function emptyPage() {
		return { view: null, list: [], groups: [], mine: [], sold: [] };
	}

	function readBuyPage(tables, now) {
		const group = tables.find((table) => tableKind(table) === 'group');
		const list = tables.find((table) => tableKind(table) === 'list');
		const view = group ? 'buy-group' : list ? 'buy-list' : null;
		return {
			view,
			list: group ? [] : parseTable(list, parseListRow, now),
			groups: parseTable(group, parseGroupRow, now),
			mine: [],
			sold: [],
		};
	}

	function readOverviewPage(tables, now) {
		const list = tables.find((table) => tableKind(table) === 'list');
		const sold = tables.find((table) => tableKind(table) === 'sold');
		return {
			view: 'overview',
			list: [],
			groups: [],
			mine: parseTable(list, parseListRow, now),
			sold: parseTable(sold, parseSoldRow, now),
		};
	}

	/** Reads the open auction page. `root` is #auctions (or null). */
	function readPage(root, path, now) {
		if (!root) return emptyPage();
		const tables = Array.from(root.querySelectorAll('table'));
		const pathName = String(path ?? '');
		if (pathName.startsWith('/auctions/buy')) return readBuyPage(tables, now);
		if (pathName.startsWith('/auctions/overview')) return readOverviewPage(tables, now);
		return emptyPage();
	}

	/** Key that matches one live auction across re-renders. Null for finished rows or rows with no timer. */
	function auctionKey(row) {
		if (!row || row.finished || row.endsAt === null || row.endsAt === undefined) return null;
		return `${row.type}|${row.qty}|${Math.round(row.endsAt / MINUTE_MS)}`;
	}

	root.TravianQoLAuction = {
		parseDuration,
		parseSoldDate,
		parseQty,
		num,
		rowType,
		rowSlot,
		parseListRow,
		parseGroupRow,
		parseSoldRow,
		tableKind,
		readPage,
		auctionKey,
	};
})(typeof globalThis !== 'undefined' ? globalThis : window);
