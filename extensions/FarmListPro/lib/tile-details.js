// Fetches tile-details for a coord via Travian's internal API.
// Returns { name, population, tribe, owner, isOasis, isInactive, wallLevel } or null.
// Service-worker safe — no DOMParser.

const BIDI = /[‎‏‪-‮⁦-⁩]/g;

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
		return parseTileHtml(html);
	} catch {
		return null;
	}
}

// Regex-based parsing (no DOMParser in service workers).
function parseTileHtml(html) {
	if (!html) return null;
	const cleaned = html.replace(BIDI, '');

	const out = {
		name: null,
		population: null,
		tribe: null,
		owner: null,
		alliance: null,
		isOasis: false,
		isInactive: false,
		wallLevel: null,
	};

	// Oasis detection: tile-details for oases contain "oasis" / "unoccupied oasis"
	if (/unoccupied[^<]*oasis/i.test(cleaned) || /class="[^"]*oasis/i.test(cleaned)) {
		out.isOasis = true;
	}

	// Village name usually in <h1 class="titleInHeader"> or first <h3>
	let nameMatch =
		cleaned.match(/<h1[^>]*class="[^"]*titleInHeader[^"]*"[^>]*>([^<]+)<\/h1>/i) ||
		cleaned.match(/<h3[^>]*>([^<]+)<\/h3>/i) ||
		cleaned.match(/<h1[^>]*>([^<]+)<\/h1>/i);
	if (nameMatch) out.name = nameMatch[1].trim();

	// Owner (player name)
	const ownerMatch = cleaned.match(/Player|Tribe[\s\S]{0,80}?<a[^>]*>([^<]+)<\/a>/i)
		|| cleaned.match(/owner[\s\S]{0,120}?<a[^>]*>([^<]+)<\/a>/i);
	if (ownerMatch) out.owner = ownerMatch[1].trim();

	// Population: "Population\s*[:\n]\s*<i>123</i>" or similar
	const popMatch = cleaned.match(/Population[^\d]*([\d,\.]+)/i);
	if (popMatch) {
		const n = parseInt(popMatch[1].replace(/[^\d]/g, ''), 10);
		if (Number.isFinite(n)) out.population = n;
	}

	// Tribe: icon class "tribe1" through "tribe8"
	const tribeMatch = cleaned.match(/class="[^"]*\btribe(\d)\b/);
	if (tribeMatch) {
		const map = { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun' };
		out.tribe = map[parseInt(tribeMatch[1], 10)] || null;
	}

	// Alliance
	const allianceMatch = cleaned.match(/alliance[\s\S]{0,120}?<a[^>]*>([^<]+)<\/a>/i);
	if (allianceMatch) out.alliance = allianceMatch[1].trim();

	// Inactive / natars indicators (vary by server version)
	if (/inactive|natar/i.test(cleaned)) out.isInactive = true;

	return out;
}
