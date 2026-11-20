// Coordinate parsing from any supported input format.
// Supported:
//   (12|-34)
//   12|-34
//   12,-34
//   https://.../karte.php?x=12&y=-34
//   https://.../position_details.php?x=12&y=-34
//   https://.../karte.php?d=<tileId>  (decoded via mapSize)

// Extract {x,y} from a URL's query params.
function coordsFromUrlParams(urlStr) {
	try {
		const u = new URL(urlStr, 'https://example.com');
		const x = u.searchParams.get('x');
		const y = u.searchParams.get('y');
		if (x != null && y != null) {
			const xi = parseInt(x, 10);
			const yi = parseInt(y, 10);
			if (Number.isFinite(xi) && Number.isFinite(yi)) return { x: xi, y: yi };
		}
	} catch { /* not a URL */ }
	return null;
}

// Decode Travian map-tile ID (the `d=` param on /karte.php) back into coords.
// Formula (T4): id = (mapSize - y) * (2*mapSize + 1) + (mapSize + x + 1)
// Inverse:
//   row   = floor((id - 1) / (2*mapSize + 1))
//   col   = (id - 1) - row * (2*mapSize + 1)
//   x     = col - mapSize
//   y     = mapSize - row
function coordsFromTileId(id, mapSize) {
	if (!Number.isFinite(id) || !Number.isFinite(mapSize) || mapSize <= 0) return null;
	const width = 2 * mapSize + 1;
	const row = Math.floor((id - 1) / width);
	const col = (id - 1) - row * width;
	const x = col - mapSize;
	const y = mapSize - row;
	return { x, y };
}

function coordsFromTileUrl(urlStr, mapSize) {
	try {
		const u = new URL(urlStr, 'https://example.com');
		const d = u.searchParams.get('d');
		if (d == null) return null;
		return coordsFromTileId(parseInt(d, 10), mapSize);
	} catch { return null; }
}

// Paren form: (12|-34) or "12|-34" or "12,-34"
function coordsFromPlainText(str) {
	const m = str.match(/\(?\s*(-?\d+)\s*[|,]\s*(-?\d+)\s*\)?/);
	if (!m) return null;
	return { x: parseInt(m[1], 10), y: parseInt(m[2], 10) };
}

// Travian wraps numbers in Unicode bidi isolate chars (U+202A..U+202E, U+2066..U+2069,
// plus U+200E/U+200F). Strip them before parsing.
const BIDI_STRIP = /[‪-‮⁦-⁩‎‏]/g;
// Travian renders negative coords with U+2212 (MINUS SIGN); also handle en/em dashes
// that occasionally show up when users paste from chat or other sources.
const MINUS_NORMALIZE = /[−–—‐‑﹣－]/g;

export function parseCoordInput(line, mapSize) {
	if (!line) return null;
	line = line.replace(BIDI_STRIP, '').replace(MINUS_NORMALIZE, '-').trim();
	if (!line) return null;

	// URL-shaped input
	if (/^https?:\/\//i.test(line) || line.startsWith('/')) {
		return coordsFromUrlParams(line)
			|| coordsFromTileUrl(line, mapSize);
	}

	return coordsFromPlainText(line);
}

// Multi-line paste input → array of {x,y,source}.
// Skips blanks and lines we can't parse; caller gets skippedCount.
export function parseCoordBatch(text, mapSize) {
	const lines = (text || '').split(/\r?\n/);
	const coords = [];
	let skipped = 0;
	for (const raw of lines) {
		const line = raw.trim();
		if (!line) continue;
		const parsed = parseCoordInput(line, mapSize);
		if (parsed) coords.push({ ...parsed, source: line });
		else skipped++;
	}
	return { coords, skipped };
}
