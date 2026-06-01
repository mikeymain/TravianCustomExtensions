// Shared HTML/text helpers. Service-worker safe — no DOMParser, no DOM APIs.
// Used by lib/tile-details.js and lib/report-parser.js.

const BIDI = /[‎‏‪-‮⁦-⁩]/g;
const BIDI_ENTITIES = /&#x(200e|200f|202a|202b|202c|202d|202e|2066|2067|2068|2069);/gi;

export function stripBidi(s) {
	return s.replace(BIDI, '').replace(BIDI_ENTITIES, '');
}

export function stripTags(s) {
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

// Parse a Travian numeric value that may contain BIDI marks and thousands separators.
// "‭‭1,090‬‬" → 1090, "59" → 59, "" → 0
export function parseNum(s) {
	if (s == null) return 0;
	const cleaned = stripBidi(String(s)).replace(/[^\d-]/g, '');
	if (!cleaned) return 0;
	const n = parseInt(cleaned, 10);
	return Number.isFinite(n) ? n : 0;
}
