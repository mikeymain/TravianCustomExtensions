// Resolves an internal unit name (e.g. 'phalanx') to its Travian uN id and
// returns a cached data URL from chrome.storage.local. Icons are populated
// by content/content-icon-grabber.js on each Travian page visit.

import { UNIT_T_INDEX, UNITS } from './troop-data.js';

const TRIBE_OFFSET = {
	roman:    0,   // u1 .. u10
	teuton:   10,  // u11 .. u20
	gaul:     20,  // u21 .. u30
	egyptian: 30,  // u31 .. u40
	hun:      40,  // u41 .. u50
	spartan:  50,  // u51 .. u60
};

export function unitUid(unitType) {
	const u = UNITS[unitType];
	if (!u) return null;
	const tIndex = UNIT_T_INDEX[unitType];
	const offset = TRIBE_OFFSET[u.tribe];
	if (offset == null || !tIndex) return null;
	return offset + tIndex;
}

let _iconCache = null;
export async function loadIconCache() {
	if (_iconCache) return _iconCache;
	const stored = await chrome.storage.local.get('flp_unit_icons_v1');
	_iconCache = stored.flp_unit_icons_v1 || {};
	return _iconCache;
}

export function iconHtmlFor(unitType, cache) {
	const uid = unitUid(unitType);
	if (!uid || !cache) {
		console.log('[FLP icon] miss: no uid for', unitType, 'cache?', !!cache);
		return '';
	}
	const dataUrl = cache[uid] || cache[String(uid)];
	if (!dataUrl) {
		console.log('[FLP icon] miss:', unitType, '→ uid', uid, 'cached uids:', Object.keys(cache));
		return '';
	}
	return `<img class="flp-unit-icon" src="${dataUrl}" alt="${unitType}" title="${unitType}"/>`;
}

// Force-refresh from storage (useful after the grabber adds new icons)
export function invalidateIconCache() { _iconCache = null; }
