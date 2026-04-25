// Fetches tile-details for a coord via Travian's internal API.
// Returns { name, population, tribe, owner, isOasis, isInactive, wallLevel } or null.
// Service-worker safe — no DOMParser.

const BIDI = /[‎‏‪-‮⁦-⁩]/g;
// Travian sometimes HTML-encodes the same bidi characters we normally strip.
const BIDI_ENTITIES = /&#x(200e|200f|202a|202b|202c|202d|202e|2066|2067|2068|2069);/gi;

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

// Strip HTML tags → text. Regex-only; service-worker safe.
function stripTags(s) {
	return s.replace(/<script[\s\S]*?<\/script>/gi, '')
		.replace(/<style[\s\S]*?<\/style>/gi, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&minus;|&#8722;|−/g, '-')
		.replace(/\s+/g, ' ')
		.trim();
}

// Regex-based parsing (no DOMParser in service workers).
function parseTileHtml(html) {
	if (!html) return null;
	// Strip both raw bidi chars AND their HTML-entity encoded form
	const cleaned = html.replace(BIDI, '').replace(BIDI_ENTITIES, '');
	const text = stripTags(cleaned);

	const out = {
		name: null,
		population: null,
		tribe: null,
		owner: null,
		alliance: null,
		isOasis: false,
		isInactive: false,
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
		const bpDate = decoded.match(/beginner[’'`]?s?\s+protection[\s\S]{0,60}?until\s+(\d{1,2})[\.\/-](\d{1,2})[\.\/-](\d{2,4})(?:[\s,]+(\d{1,2}):(\d{2}))?/i);
		if (bpDate) {
			let [, dd, mm, yy, hh, mn] = bpDate;
			let year = parseInt(yy, 10);
			if (year < 100) year += 2000; // "26" → 2026
			const month = parseInt(mm, 10) - 1;
			const day = parseInt(dd, 10);
			const hour = hh ? parseInt(hh, 10) : 0;
			const minute = mn ? parseInt(mn, 10) : 0;
			const ts = new Date(year, month, day, hour, minute).getTime();
			if (Number.isFinite(ts)) out.bpEndsAt = ts;
		}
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

	return out;
}

// Exported for debugging from the dashboard
export function _debugParse(html) { return parseTileHtml(html); }
