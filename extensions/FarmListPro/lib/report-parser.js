// Parse a Travian T4.6 single-report HTML (#reportWrapper.outerHTML) into a structured object.
// Regex-based, service-worker safe (no DOMParser).
// See test/fixtures/*.html for the canonical inputs this targets.

import { stripBidi, stripTags, parseNum } from './html-utils.js';

// Slice s between the first occurrence of `startMarker` and the next of `endMarker`.
// Returns '' if either is missing. Uses indexOf — safer than non-greedy regex across nested DOM.
function sliceBetween(s, startMarker, endMarker) {
	const a = s.indexOf(startMarker);
	if (a < 0) return '';
	const b = s.indexOf(endMarker, a + startMarker.length);
	return b < 0 ? s.slice(a) : s.slice(a, b);
}

// Parse "DD.MM.YY, HH:MM:SS" → epoch ms (local time). Year 26 → 2026.
function parseReportTime(text) {
	const m = text && text.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4}),\s*(\d{1,2}):(\d{2}):(\d{2})/);
	if (!m) return null;
	let [, dd, mm, yy, hh, mn, ss] = m;
	let year = parseInt(yy, 10);
	if (year < 100) year += 2000;
	const ts = new Date(year, parseInt(mm, 10) - 1, parseInt(dd, 10), parseInt(hh, 10), parseInt(mn, 10), parseInt(ss, 10)).getTime();
	return Number.isFinite(ts) ? ts : null;
}

// Extract the unit-id mapping for a role block by reading the header `<img class="unit u21" alt="Phalanx">`.
// Returns array of unit ids in column order. The trailing column is `unit uhero` → we map it as 'hero'.
function parseUnitColumns(roleBlock) {
	const headerSlice = sliceBetween(roleBlock, '<th class="coords"></th>', '</tr>');
	const cols = [];
	const re = /class="unit\s+u(\w+)"/g;
	let m;
	while ((m = re.exec(headerSlice)) !== null) {
		cols.push(m[1] === 'hero' ? 'hero' : parseInt(m[1], 10));
	}
	return cols;
}

// Extract the troop-count row values from a role block by tbody marker.
// markerClass is 'troopCount_small' or 'troopDead_small'.
// Returns array of values aligned to the header columns. Cell value can be number or '?'.
function parseTroopRow(roleBlock, markerClass) {
	const idx = roleBlock.indexOf(markerClass);
	if (idx < 0) return [];
	// Find the enclosing <tr> opener before idx, then the closing </tr> after.
	const trOpen = roleBlock.lastIndexOf('<tr', idx);
	if (trOpen < 0) return [];
	const trClose = roleBlock.indexOf('</tr>', idx);
	if (trClose < 0) return [];
	const row = roleBlock.slice(trOpen, trClose);
	const out = [];
	const re = /<td class="unit(?:\s+last)?">([^<]*)<\/td>/g;
	let m;
	while ((m = re.exec(row)) !== null) {
		const raw = m[1].trim();
		if (raw === '?' || raw === '') out.push(raw === '?' ? '?' : 0);
		else out.push(parseNum(raw));
	}
	return out;
}

// Build a sparse {unitId: count} map from column ids + value array. Skips zeros and '?'.
function rowToMap(cols, values) {
	const out = {};
	for (let i = 0; i < cols.length && i < values.length; i++) {
		const v = values[i];
		if (typeof v === 'number' && v > 0) out[cols[i]] = v;
	}
	return out;
}

function sumNumbers(values) {
	let s = 0;
	for (const v of values) if (typeof v === 'number') s += v;
	return s;
}

// Find first karte.php?d=NNN inside a slice → numeric villageId or null.
function findVillageId(slice) {
	const m = slice && slice.match(/karte\.php\?d=(\d+)/);
	return m ? parseInt(m[1], 10) : null;
}

// Parse the bounty row (raid attacker block).
// Returns {res:[w,c,i,crop], sum, capacity, hauledFraction} or null.
function parseBounty(attackerBlock) {
	const idx = attackerBlock.indexOf('<th>Bounty</th>');
	if (idx < 0) return null;
	const tail = attackerBlock.slice(idx);
	const trClose = tail.indexOf('</tr>');
	const block = trClose < 0 ? tail : tail.slice(0, trClose);

	const res = [0, 0, 0, 0];
	const order = ['lumber', 'clay', 'iron', 'crop'];
	for (let i = 0; i < 4; i++) {
		const re = new RegExp(`<i class="${order[i]}"></i><span class="value\\s*">([^<]*)</span>`);
		const m = block.match(re);
		if (m) res[i] = parseNum(m[1]);
	}
	const sum = res[0] + res[1] + res[2] + res[3];

	// Capacity: <i class="carry (empty|half|full)"></i><span class="value ">N/M</span>
	let capacity = 0;
	const cap = block.match(/<i class="carry\s+(empty|half|full)"><\/i><span class="value\s*">([^<]+)<\/span>/);
	if (cap) {
		const parts = stripBidi(cap[2]).split('/');
		if (parts.length === 2) capacity = parseNum(parts[1]);
	}
	const hauledFraction = capacity > 0 ? sum / capacity : 0;
	return { res, sum, capacity, hauledFraction };
}

// Parse the scout-resources row (scoutSuccess attacker block).
// Returns {res:[w,c,i,crop], crannyCapacity, totalCarry} or null.
function parseScoutResources(attackerBlock) {
	const idx = attackerBlock.indexOf('<th>Resources</th>');
	if (idx < 0) return null;
	const tail = attackerBlock.slice(idx);
	const trClose = tail.indexOf('</tr>');
	const block = trClose < 0 ? tail : tail.slice(0, trClose);

	const res = [0, 0, 0, 0];
	const order = ['lumber', 'clay', 'iron', 'crop'];
	for (let i = 0; i < 4; i++) {
		const re = new RegExp(`<i class="${order[i]}"></i><span class="value\\s*">([^<]*)</span>`);
		const m = block.match(re);
		if (m) res[i] = parseNum(m[1]);
	}

	// Cranny capacity: <i class="building_small tribeN type23"></i><span class="value">M</span>
	let crannyCapacity = 0;
	const cr = block.match(/<i class="building_small[^"]*type23"><\/i><span class="value\s*">([^<]+)<\/span>/);
	if (cr) crannyCapacity = parseNum(cr[1]);

	// Total carry-able: <i class="carry full"></i><span class="value">N</span>
	let totalCarry = 0;
	const tc = block.match(/<i class="carry\s+(?:empty|half|full)"><\/i><span class="value\s*">([^<]+)<\/span>/);
	if (tc) totalCarry = parseNum(tc[1]);

	return { res, crannyCapacity, totalCarry };
}

// Parse "Resources lost" from the combatStatistics block — first <td> = attacker.
// Travian renders `<tr><th>Resources lost</th><td>…<span class="value">N</span>…</td><td>…defender…</td></tr>`.
function parseAttackerResourcesLost(combatStatsBlock) {
	if (!combatStatsBlock) return null;
	const idx = combatStatsBlock.indexOf('Resources lost');
	if (idx < 0) return null;
	const tail = combatStatsBlock.slice(idx);
	const trClose = tail.indexOf('</tr>');
	const row = trClose < 0 ? tail : tail.slice(0, trClose);
	const m = row.match(/<td[^>]*>[\s\S]*?<span class="value\s*">([^<]+)<\/span>/);
	return m ? parseNum(m[1]) : null;
}

function parseInfoText(attackerBlock) {
	const idx = attackerBlock.indexOf('<th>Information</th>');
	if (idx < 0) return null;
	const tail = attackerBlock.slice(idx);
	const trClose = tail.indexOf('</tr>');
	const block = trClose < 0 ? tail : tail.slice(0, trClose);
	const m = block.match(/<div>([^<]+)<\/div>/);
	return m ? stripTags(m[1]) : null;
}

export function parseReport(html) {
	if (!html || typeof html !== 'string') return null;
	const cleaned = stripBidi(html);

	// reportId — appears in processDeleteIds(['NNNN']) onclick on the toolbar.
	const idMatch = cleaned.match(/processDeleteIds\(\['(\d+)'\]\)/);
	const reportId = idMatch ? idMatch[1] : null;

	// Non-greedy [\s\S]*? lets the subject span over inline children
	// (e.g. <span class="coordinatesWrapper">…</span> for oasis raids).
	// The outer </div> is the first </div> that follows since the children
	// are spans, not nested divs.
	const subjectMatch = cleaned.match(/<div class="subject">([\s\S]*?)<\/div>/);
	const subject = subjectMatch ? stripTags(subjectMatch[1]).trim() : '';

	const timeMatch = cleaned.match(/<div class="time">\s*<div class="text">([^<]+)<\/div>/);
	const when = timeMatch ? parseReportTime(timeMatch[1]) : null;

	const victoryMatch = cleaned.match(/<img[^>]*class="reportImage outcome (\w+)"/);
	const victoryClass = victoryMatch ? victoryMatch[1] : null;

	// Slice the attacker / defender role blocks. The defender block runs from `class="role defender"`
	// to the end of #reportWrapper or the start of the combatStatistics div, whichever comes first.
	const attackerStart = cleaned.indexOf('class="role attacker"');
	const defenderStart = cleaned.indexOf('class="role defender"');
	const attackerBlock = attackerStart >= 0 && defenderStart > attackerStart
		? cleaned.slice(attackerStart, defenderStart)
		: '';
	const combatStatsStart = cleaned.indexOf('combatStatistics', defenderStart);
	const stopAfterDefender = combatStatsStart > 0 ? combatStatsStart : cleaned.length;
	const defenderBlock = defenderStart >= 0 ? cleaned.slice(defenderStart, stopAfterDefender) : '';
	const combatStatsBlock = combatStatsStart > 0 ? cleaned.slice(combatStatsStart) : '';

	const attackerVillageId = findVillageId(attackerBlock);
	const defenderVillageId = findVillageId(defenderBlock);

	const attackerCols = parseUnitColumns(attackerBlock);
	const defenderCols = parseUnitColumns(defenderBlock);

	const attackerCountRow = parseTroopRow(attackerBlock, 'troopCount_small');
	const attackerDeadRow = parseTroopRow(attackerBlock, 'troopDead_small');
	const defenderCountRow = parseTroopRow(defenderBlock, 'troopCount_small');
	const defenderDeadRow = parseTroopRow(defenderBlock, 'troopDead_small');

	const attackerCount = rowToMap(attackerCols, attackerCountRow);
	const attackerDead = rowToMap(attackerCols, attackerDeadRow);
	const defenderCount = rowToMap(defenderCols, defenderCountRow);
	const defenderDead = rowToMap(defenderCols, defenderDeadRow);

	const attackerCountSum = sumNumbers(attackerCountRow);
	const attackerDeadSum = sumNumbers(attackerDeadRow);

	// Travian hides defender data with "?" cells when the attacker has no
	// surviving troops to bring back the recon. We use this flag downstream to
	// fall back to a unit-cost estimate for "resources lost" (no combat
	// statistics block is rendered in that case either).
	const defenderObscured = defenderCountRow.some(v => v === '?');

	// Hero-only attack: every non-zero attacker column is 'hero'.
	const heroOnly = attackerCountSum > 0
		&& Object.keys(attackerCount).length > 0
		&& Object.keys(attackerCount).every(k => k === 'hero');

	const lootIconMatch = attackerBlock.match(/<svg class="loot\s+(lootEmpty|lootHalf|lootFull)"/);
	const lootIcon = lootIconMatch ? lootIconMatch[1] : null;

	const lossesIconMatch = attackerBlock.match(/<svg class="losses\s+(attack|attackLost|defend|defendLost)"/);
	const lossesIcon = lossesIconMatch ? lossesIconMatch[1] : null;

	const hasSkull = /<svg class="skull"/.test(attackerBlock);

	// Subject verb: 'raids' or 'scouts' (lowercased).
	const verb = /(?:^|\s)scouts(?:\s|$)/i.test(subject) ? 'scouts'
		: /(?:^|\s)raids(?:\s|$)/i.test(subject) ? 'raids'
		: null;
	const kind = verb === 'scouts' ? 'scout' : verb === 'raids' ? 'raid' : 'unknown';

	const bounty = kind === 'raid' ? parseBounty(attackerBlock) : null;
	const scoutResources = kind === 'scout' && attackerDeadSum === 0 ? parseScoutResources(attackerBlock) : null;
	const infoText = parseInfoText(attackerBlock);
	const attackerResourcesLost = parseAttackerResourcesLost(combatStatsBlock);

	return {
		reportId,
		when,
		kind,
		subject,
		verb,
		victoryClass,
		lootIcon,
		lossesIcon,
		hasSkull,
		attackerVillageId,
		defenderVillageId,
		attackerCols,
		defenderCols,
		attackerCount,
		attackerDead,
		defenderCount,
		defenderDead,
		attackerCountSum,
		attackerDeadSum,
		heroOnly,
		defenderObscured,
		bounty,
		scoutResources,
		infoText,
		attackerResourcesLost,
	};
}
