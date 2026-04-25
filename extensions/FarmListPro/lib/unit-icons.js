// Renders a Travian unit icon using bundled CSS-sprite PNGs at
// icons/units/<tribe>_small.png. Each sprite is 16px wide, units stacked
// vertically with row 1 = tIndex 1, etc. (matches Travian's gpack format).
//
// No runtime fetching, no chrome.storage cache — works offline forever.

import { UNIT_T_INDEX, UNITS } from './troop-data.js';

export function iconHtmlFor(unitType) {
	const u = UNITS[unitType];
	if (!u) return '';
	const tIndex = UNIT_T_INDEX[unitType];
	if (!tIndex) return '';
	const tribe = u.tribe;
	// Resolve relative to the dashboard page; the file lives at
	// /icons/units/<tribe>_small.png in the extension package.
	const url = chrome.runtime.getURL(`icons/units/${tribe}_small.png`);
	const yOffset = -(tIndex - 1) * 16;
	return `<i class="flp-unit-icon" style="background-image:url('${url}');background-position:0 ${yOffset}px" title="${unitType}"></i>`;
}

// Kept for callers that still pass a cache argument; cache is unused now.
export async function loadIconCache() { return null; }
export function invalidateIconCache() {}
