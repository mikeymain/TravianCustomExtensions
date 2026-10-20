// Fetches tile-details for a coord via Travian's internal API.
// Returns { name, population, tribe, owner, isOasis, isInactive, wallLevel } or null.
// Service-worker safe — no DOMParser.

import { stripTags, stripBidi } from './html-utils.js';

// Travian dates read "29.04.26, 04:51" (DD.MM.YY, HH:MM; "/" or "-" also
// accepted). Returns a local-time timestamp, or null when it doesn't parse.
// Date.parse() can't read this format, so it is parsed by hand.
export function parseTravianDate(text) {
	const m = String(text || '').match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})(?:[\s,]+(\d{1,2}):(\d{2}))?/);
	if (!m) return null;
	const [, dd, mm, yy, hh, mn] = m;
	let year = parseInt(yy, 10);
	if (year < 100) year += 2000; // "26" → 2026
	const ts = new Date(year, parseInt(mm, 10) - 1, parseInt(dd, 10), hh ? parseInt(hh, 10) : 0, mn ? parseInt(mn, 10) : 0).getTime();
	return Number.isFinite(ts) ? ts : null;
}

export async function fetchTileDetails(origin, x, y) {
	try {
		const res = await fetch(`${origin}/api/v1/map/tile-details`, {
			method: 'POST',
			credentials: 'include',
			headers: {
				'Content-Type': 'application/json',
				'X-Requested-With': 'XMLHttpRequest',
			},
			body: JSON.stringify({ x, y }),
		});
		if (!res.ok) return null;
		const data = await res.json();
		const html = (data && data.html) || '';
		const parsed = parseTileHtml(html);
		if (!parsed?.name) {
			// Debug: print the first 2000 chars of HTML so we can see what we're missing
			console.log(`[FLP tile-details] no name parsed for (${x}|${y}). Raw HTML head:`, html.slice(0, 2000));
		} else {
			console.log(`[FLP tile-details] (${x}|${y}) →`, parsed.name);
		}
		return parsed;
	} catch (e) {
		console.warn('[FLP tile-details] fetch error:', e);
		return null;
	}
}

// Regex-based parsing (no DOMParser in service workers).
function parseTileHtml(html) {
	if (!html) return null;
	const cleaned = stripBidi(html);
	const text = stripTags(cleaned);

	const out = {
		name: null,
		population: null,
		tribe: null,
		owner: null,
		alliance: null,
		isOasis: false,
		isInactive: false,
		isNatar: false,
		oasisBonus: null,
		wallLevel: null,
		isBp: false,
		bpEndsAt: null,
	};

	// Beginner's Protection: decode common HTML entities so we match &#39;
	// and look for shield class OR "beginner[ -]?s protection" text.
	const decoded = cleaned
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&');

	if (/\bbeginners?Protection\b|iBeginnersProtection|beginner[’'`]?s?\s+protection/i.test(decoded)) {
		out.isBp = true;
		// Travian shows "until 29.04.26, 04:51" → DD.MM.YY, HH:MM. Parse manually.
		const until = decoded.match(/beginner[’'`]?s?\s+protection[\s\S]{0,60}?until\s+([\d.\/\-,: ]+)/i);
		const ts = until ? parseTravianDate(until[1]) : null;
		if (ts != null) out.bpEndsAt = ts;
	}

	// Banned players / multi-account bans: send buttons are disabled with an
	// explicit "is banned due to a violation" tooltip. Treat un-raidable
	// villages the same way as BP (route to BP list so we don't waste sends).
	if (/is\s+banned\s+due\s+to/i.test(cleaned) || /banned[^<]*(?:rules|violation)/i.test(cleaned)) {
		out.isBp = true;
		out.bannedPlayer = true;
	}

	// Oasis detection
	if (/unoccupied\s*oasis|class="[^"]*\boasis\b/i.test(cleaned)) {
		out.isOasis = true;
	}

	// Oasis resource bonus → human label ("Crop", "Wood + Crop"). Each boosted
	// resource carries an rN tag (r1 wood, r2 clay, r3 iron, r4 crop) next to a
	// percentage. Travian renders this two ways depending on the response:
	//   - icon form:   <i class="r4"></i> … 25%   (rendered tile-details HTML)
	//   - token form:  {a:r4} {a.r4} 25%          (raw map tile template)
	// Collect boosted resources in document order; the percentage confirms the
	// rN is a real bonus (not some unrelated layout class).
	if (out.isOasis) {
		const RES = { 1: 'Wood', 2: 'Clay', 3: 'Iron', 4: 'Crop' };
		const order = [];
		const add = (n) => { const r = RES[n]; if (r && !order.includes(r)) order.push(r); };
		const collect = (re) => {
			for (const m of cleaned.matchAll(re)) add(Number(m[1]));
		};
		// Token form (very specific — no percentage needed to be safe).
		collect(/\{a[:.]r([1-4])\}/g);
		// Icon form: an rN icon class followed within a short window by a percent,
		// allowing the percentage to sit in an adjacent cell/tag.
		collect(/<i[^>]*\br([1-4])\b[^>]*>[\s\S]{0,80}?\d{1,3}\s*%/gi);
		if (order.length) out.oasisBonus = order.join(' + ');
	}

	// --- Name extraction: try many shapes, first hit wins ----------------
	// 1) titleInHeader h1
	// 2) first <h1>/<h2>/<h3>/<h4>
	// 3) <td class="none4"> ... village label
	// 4) td with class="value" following "village"/"name"
	// 5) fallback: the text around "'s village" (e.g. "9v5L1A's village (Capital)")
	const patterns = [
		/<h1[^>]*class="[^"]*titleInHeader[^"]*"[^>]*>([\s\S]*?)<\/h1>/i,
		/<h1[^>]*>([\s\S]*?)<\/h1>/i,
		/<h2[^>]*>([\s\S]*?)<\/h2>/i,
		/<h3[^>]*>([\s\S]*?)<\/h3>/i,
		/<h4[^>]*>([\s\S]*?)<\/h4>/i,
		// tbody with class "detail" → first row often has the village name
		/<tr[^>]*>\s*<td[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>\s*<\/td>/i,
	];
	for (const re of patterns) {
		const m = cleaned.match(re);
		if (m) {
			const candidate = stripTags(m[1]);
			if (candidate && candidate.length < 120) {
				out.name = candidate;
				break;
			}
		}
	}

	// If we still don't have a name, pull from the cleaned full text.
	// Typical shapes:
	//   "9v5L1A's village (Capital) (20|22)"
	//   "9v5L1A`s village (Capital)  (20 | 22)"   (backtick variant + extra ws)
	//   "Unoccupied oasis (20|22)"
	if (!out.name) {
		const m = text.match(/([^\s][^(]{0,100}?(?:village|oasis)[^()]{0,30}?)\s*\(\s*-?\d+\s*\|\s*-?\d+\s*\)/i);
		if (m) {
			// Reject bare "village" / "oasis" with no preceding owner-specific text
			const candidate = m[1].trim();
			if (candidate && !/^(village|oasis)$/i.test(candidate)) {
				out.name = candidate;
			}
		}
	}

	// Travian's Natarian (NPC) villages embed their coordinates in the village
	// name (e.g. "Natars 19|47"). Strip a trailing "x|y" coordinate so the
	// dashboard doesn't render the coords twice (name + its own coord column).
	if (out.name) {
		out.name = out.name.replace(/\s*\(?\s*-?\d+\s*[|/]\s*-?\d+\s*\)?\s*$/, '').trim();
	}

	// Owner (player name) — look for "Player" label followed by an anchor
	const ownerMatch =
		cleaned.match(/<th[^>]*>\s*Player\s*<\/th>\s*<td[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i)
		|| cleaned.match(/class="[^"]*player[^"]*"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
	if (ownerMatch) out.owner = stripTags(ownerMatch[1]);

	// Population
	const popMatch = text.match(/Population[:\s]*([\d,\.]+)/i);
	if (popMatch) {
		const n = parseInt(popMatch[1].replace(/[^\d]/g, ''), 10);
		if (Number.isFinite(n)) out.population = n;
	}

	// Tribe icon
	const tribeMatch = cleaned.match(/class="[^"]*\btribe(\d)\b/);
	if (tribeMatch) {
		const map = { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun', 8: 'spartan' };
		out.tribe = map[parseInt(tribeMatch[1], 10)] || null;
	}

	// Alliance
	const allianceMatch =
		cleaned.match(/<th[^>]*>\s*Alliance\s*<\/th>\s*<td[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
	if (allianceMatch) out.alliance = stripTags(allianceMatch[1]);

	// Inactive / natars
	if (/inactive|natar/i.test(cleaned)) out.isInactive = true;

	// Natarian (NPC) villages — owner/name is "Natars". Routed to the per-village
	// Natars list (sendable, like oases) rather than normal distance buckets.
	if (/^natars?$/i.test((out.owner || '').trim()) || /^\s*natars?\b/i.test(out.name || '')) {
		out.isNatar = true;
	}

	return out;
}
