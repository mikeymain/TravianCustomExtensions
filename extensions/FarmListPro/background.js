import { fetchTileDetails, parseTravianDate } from './lib/tile-details.js';
import { fetchServerType } from './lib/server-type.js';
import { parseReport } from './lib/report-parser.js';
import { classify } from './lib/report-classifier.js';
import { loadState, mutate, ensureBranchList, routeTargetIntoLists, makeTarget } from './lib/storage.js';
import { estimateResourcesLostFromUnits } from './lib/troop-data.js';
import { BRANCHES } from './lib/branch.js';
import { distance } from './lib/distance.js';

// Travian omits "Resources lost" in the combatStatistics block when the
// attacker brings back nothing (defender data is hidden behind "?" cells).
// In that case we estimate losses as the sum of wood+clay+iron+crop of every
// unit sent — matches the user's mental model of what they spent on the raid.
// Hero deaths are skipped (hero cost is account-specific, not in UNITS).
function fallbackResourcesLost(parsed, serverType) {
	if (parsed.attackerResourcesLost != null) return parsed.attackerResourcesLost;
	if (!parsed.defenderObscured) return null;
	if (!parsed.attackerCountSum || parsed.attackerCountSum !== parsed.attackerDeadSum) return null;
	const est = estimateResourcesLostFromUnits(parsed.attackerCount, serverType);
	return est > 0 ? est : null;
}

// Tunables for the scrape pipeline. Each scrape tab gets WATCHDOG_MS to post
// back its parsed report before we close it; consecutive opens are paced by
// SCRAPE_STAGGER_MS so we don't spawn dozens of tabs simultaneously.
const WATCHDOG_MS = 15_000;
const SCRAPE_STAGGER_MS = 1500;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function hostFromUrl(u) {
	try { return new URL(u).host; } catch { return null; }
}

function originFromUrl(u) {
	try { return new URL(u).origin; } catch { return null; }
}

// Open a background tab pointed at a single report and arm the close-on-timeout
// watchdog. Returns the created tab or null if creation failed.
async function openScrapeTab(origin, reportId, hash = null) {
	const hashPart = hash ? `%7C${hash}` : '';
	const url = `${origin}/report?id=${reportId}${hashPart}&s=1`;
	let tab;
	try {
		tab = await chrome.tabs.create({ url, active: false });
	} catch { return null; }
	const watchdog = setTimeout(() => {
		chrome.tabs.remove(tab.id).catch(() => {});
		scrapeTimers.delete(tab.id);
	}, WATCHDOG_MS);
	scrapeTimers.set(tab.id, watchdog);
	return tab;
}

chrome.action.onClicked.addListener(async () => {
	const url = chrome.runtime.getURL('dashboard/dashboard.html');
	const existing = await chrome.tabs.query({ url });
	if (existing.length > 0) {
		await chrome.tabs.update(existing[0].id, { active: true });
		await chrome.windows.update(existing[0].windowId, { focused: true });
		return;
	}
	await chrome.tabs.create({ url });
});

chrome.runtime.onInstalled.addListener(() => {
	console.log('[FarmListPro] installed');
});

// Allow content scripts to read session storage (needed for the rally-point
// troop-fill stash). Default is TRUSTED_CONTEXTS only → content scripts can't read.
try {
	chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
} catch (e) {
	console.warn('[FarmListPro] could not set session access level:', e);
}

// Hourly BP expiry check — moves targets out of the BP list back into
// whatever routing fits now that protection has ended.
chrome.alarms.create('flp:bpCheck', { periodInMinutes: 60, when: Date.now() + 5000 });

// Report inbox poll — every 2–3 min, and only while the player is actually at
// a Travian tab (see isPlayerActive). An unattended browser sends nothing.
function scheduleNextPoll() {
	const minutes = 2 + Math.random(); // 2–3 min
	chrome.alarms.create('flp:reportPoll', { delayInMinutes: minutes });
}
chrome.alarms.create('flp:reportPoll', { delayInMinutes: 0.5 });

// The player counts as active when a Travian tab is the selected tab of a
// non-minimized window (it may sit unfocused on another monitor) and the
// computer has seen input within the last 10 minutes.
const ACTIVE_IDLE_SECONDS = 600;
async function isPlayerActive() {
	try {
		if ((await chrome.idle.queryState(ACTIVE_IDLE_SECONDS)) !== 'active') return false;
		const tabs = await chrome.tabs.query({ active: true, url: '*://*.travian.com/*' });
		for (const tab of tabs) {
			const win = await chrome.windows.get(tab.windowId);
			if (win.state !== 'minimized') return true;
		}
		return false;
	} catch {
		return false;
	}
}


// The moment we act on a BP expiry: the end of the minute the protection ends
// in. Travian reports BP end at minute precision, so a village ending at 12:01
// is released at 12:02:00 (the end of minute 12:01).
function bpReleaseMomentFor(bpEndsAt) {
	return Math.floor(bpEndsAt / 60000) * 60000 + 60000;
}

async function releaseExpiredBp() {
	const released = await mutate(st => {
		const bpList = Object.values(st.lists).find(
			l => l.scope === 'global' && l.kind === 'beginnersProtection'
		);
		if (!bpList) return [];
		const now = Date.now();
		const mapSize = st.settings?.mapSize || 200;
		const released = [];
		const stillProtected = [];
		for (const tid of bpList.targetIds) {
			const t = st.targets[tid];
			if (!t) continue;
			if (t.bpEndsAt && bpReleaseMomentFor(t.bpEndsAt) <= now) {
				t.bpEndsAt = null;
				t.tags = (t.tags || []).filter(x => x !== 'bp');
				// Re-enter normal rotation: distance/oasis/natar lists per village
				// (and Scout for scouter villages) — the same routing a fresh add gets.
				routeTargetIntoLists(st, t, mapSize);
				released.push(tid);
			} else {
				stillProtected.push(tid);
			}
		}
		if (released.length > 0) {
			bpList.targetIds = stillProtected;
			st.meta = st.meta || {};
			st.meta.bpReleasedTodayBadge = [...(st.meta.bpReleasedTodayBadge || []), ...released];
		}
		return released;
	});
	if (released.length > 0) console.log('[FLP] released from BP:', released);
}

const BP_RELEASE_ALARM = 'flp:bpRelease';

// Arm a one-shot alarm for the soonest upcoming BP release moment (end of the
// minute a village's protection ends), so villages move out of the BP list the
// instant they expire instead of waiting for the hourly sweep. Anything already
// due is released immediately, then we re-arm for the next one. Re-run whenever
// the BP list changes (scan, report, manual) and on service-worker startup.
async function scheduleNextBpRelease() {
	await chrome.alarms.clear(BP_RELEASE_ALARM);
	let state;
	try { state = await loadState(); } catch { return; }
	const bpList = Object.values(state.lists || {}).find(
		l => l.scope === 'global' && l.kind === 'beginnersProtection'
	);
	if (!bpList || bpList.targetIds.length === 0) return;

	const now = Date.now();
	let soonest = Infinity;
	let hasDue = false;
	for (const tid of bpList.targetIds) {
		const t = state.targets[tid];
		if (!t || !t.bpEndsAt) continue;
		const moment = bpReleaseMomentFor(t.bpEndsAt);
		if (moment <= now) hasDue = true;
		else if (moment < soonest) soonest = moment;
	}

	if (hasDue) {
		await releaseExpiredBp();
		return scheduleNextBpRelease(); // re-arm for the next future expiry
	}
	if (soonest !== Infinity) {
		chrome.alarms.create(BP_RELEASE_ALARM, { when: soonest });
	}
}

// Re-arm on startup so a pending release survives service-worker suspension.
scheduleNextBpRelease();

// --- Cross-extension import bridge -------------------------------------------
//
// inactive Opener (InactiveSearch) pushes collected village coords here via the
// externally_connectable allowance in manifest.json. We add each coord as a
// target for the given server profile and route it into the per-village lists
// it belongs to — the same placement a manual add gets.
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:importTargets') {
		(async () => {
			try {
				const host = String(msg.host || '').trim();
				if (!host) { sendResponse({ ok: false, error: 'host is required' }); return; }
				const incoming = Array.isArray(msg.targets) ? msg.targets : [];
				let added = 0;
				let villageCount = 0;
				await mutate(st => {
					villageCount = Object.keys(st.villages || {}).length;
					const mapSize = st.settings?.mapSize || 200;
					for (const c of incoming) {
						const x = parseInt(c?.x, 10);
						const y = parseInt(c?.y, 10);
						if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
						const id = `${x}|${y}`;
						if (!st.targets[id]) {
							st.targets[id] = makeTarget({ x, y, type: 'village', sourceUrl: 'inactivesearch' });
							if (!st.targets[id].tags.includes('inactive')) st.targets[id].tags.push('inactive');
							added++;
						}
						routeTargetIntoLists(st, st.targets[id], mapSize);
					}
				}, host);
				sendResponse({ ok: true, added, total: incoming.length, host, villageCount });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
});

chrome.alarms.onAlarm.addListener(alarm => {
	if (alarm.name === BP_RELEASE_ALARM) scheduleNextBpRelease();
	if (alarm.name === 'flp:bpCheck') releaseExpiredBp().then(scheduleNextBpRelease);
	if (alarm.name === 'flp:reportPoll') {
		openInboxScrape();
		scheduleNextPoll();
	}
});

// --- Report scraping ---------------------------------------------------------
//
// Tab-based scraper. Single concurrent scrape, 15s watchdog per tab, 2-10s
// jitter between consecutive scrapes. Inbox poll self-reschedules every 2-3
// min, runs only while the player is active, and skips quiet hours (02:00-07:00 local).

let scrapeInProgress = false; // user-initiated requeue queue gate
let autoFetchInProgress = false; // auto-poll inbox-walk overlap guard
const scrapeQueue = []; // { reportId, hash, raidId?, host? }
const scrapeTimers = new Map(); // tabId → setTimeout handle

// In-flight bulk operation tracker (so we can cancel a Fetch all mid-walk)
let activeBulkOp = null; // { type, cancel: () => void } or null

// Walk the inbox via executeScript, harvesting reportIds across multiple pages.
// Returns { ids: string[], cutoffHit: boolean, pagesWalked: number }.
// Stops early when a page returns no new IDs OR (with cutoff respected) hits an
// id <= lastSeen. Caller decides what to do with the harvest.
async function walkInbox(inboxTab, origin, { maxPages = 10, lastSeen = null, isCancelled = () => false }) {
	const allIds = [];
	const seenSet = new Set();
	let cutoffHit = false;
	let pagesWalked = 0;
	for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
		if (isCancelled()) break;
		if (pageNum > 1) {
			try { await chrome.tabs.update(inboxTab.id, { url: `${origin}/report?page=${pageNum}` }); }
			catch { break; }
		}
		await new Promise(r => setTimeout(r, 2500));
		if (isCancelled()) break;
		let scraped = [];
		try {
			const [{ result }] = await chrome.scripting.executeScript({
				target: { tabId: inboxTab.id },
				func: () => {
					const out = [];
					const seen = new Set();
					for (const a of document.querySelectorAll('a[href*="reportId="]')) {
						const m = (a.getAttribute('href') || '').match(/reportId=(\d+)/);
						if (!m) continue;
						const id = m[1];
						if (seen.has(id)) continue;
						const row = a.closest('tr, .reportRow, [class*=report]');
						const subject = (row?.innerText || '').slice(0, 200).toLowerCase();
						if (subject.includes('adventure')) continue;
						seen.add(id);
						out.push(id);
					}
					return out;
				},
			});
			scraped = result || [];
		} catch (e) {
			console.warn('[FLP walkInbox] executeScript failed:', e);
			break;
		}
		pagesWalked++;
		let addedThisPage = 0;
		for (const id of scraped) {
			if (lastSeen != null && parseInt(id, 10) <= lastSeen) {
				cutoffHit = true;
				break;
			}
			if (!seenSet.has(id)) { seenSet.add(id); allIds.push(id); addedThisPage++; }
		}
		if (cutoffHit) break;
		if (addedThisPage === 0) break; // no new ids on this page → end of inbox
	}
	return { ids: allIds, cutoffHit, pagesWalked };
}

async function openInboxScrape() {
	const hour = new Date().getHours();
	if (hour >= 2 && hour < 7) return;
	if (autoFetchInProgress) return; // overlap guard, not the scrapeInProgress queue gate
	if (!(await isPlayerActive())) return;
	const tab = await findGameTab();
	if (!tab) return; // no Travian tab open → user is offline; skip
	const origin = new URL(tab.url).origin;
	const host = new URL(tab.url).host;
	// Honor the "stop scanning reports" setting (per active profile). Checked
	// before opening any tab so a disabled scan is a cheap no-op.
	const gateState = await loadState(host);
	if (gateState.settings?.reportScanningEnabled === false) return;
	autoFetchInProgress = true;
	let inboxTab = null;
	try {
		inboxTab = await chrome.tabs.create({ url: `${origin}/report`, active: false });
		const st = await loadState(host);
		const lastSeen = st.meta?.lastSeenReportId ? parseInt(st.meta.lastSeenReportId, 10) : null;
		// Walk every page until we hit a known id (cutoff) or pages run out.
		// In steady state this stops on page 1; on a fresh install or after a
		// long offline gap it keeps walking to backfill the history.
		const { ids, cutoffHit } = await walkInbox(inboxTab, origin, { maxPages: 20, lastSeen });

		// Always close the inbox tab before opening scrape tabs.
		if (inboxTab) { chrome.tabs.remove(inboxTab.id).catch(() => {}); inboxTab = null; }

		if (ids.length === 0) return;

		// Only scrape ids we don't already have. Oldest first so the Reports view
		// fills in chronological order.
		const known = new Set(Object.keys(st.reports || {}));
		const newIds = ids
			.filter(id => !known.has(id))
			.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

		// Advance lastSeenReportId only when we covered everything (cutoff hit).
		// Leaving it stale on partial walks lets the next poll keep harvesting
		// older history instead of skipping past it.
		if (cutoffHit) {
			let highestSeen = lastSeen || 0;
			for (const id of ids) {
				const n = parseInt(id, 10);
				if (n > highestSeen) highestSeen = n;
			}
			await mutate(s => { s.meta.lastSeenReportId = String(highestSeen); }, host);
		}

		// Same opener as Fetch all — direct tab creation, no scrapeQueue /
		// scrapeInProgress gating. Each tab gets a watchdog via openScrapeTab.
		for (const id of newIds) {
			await openScrapeTab(origin, id);
			await sleep(SCRAPE_STAGGER_MS);
		}
	} catch (e) {
		console.warn('[FLP reports] auto-fetch failed:', e);
	} finally {
		if (inboxTab) chrome.tabs.remove(inboxTab.id).catch(() => {});
		autoFetchInProgress = false;
	}
}

async function processScrapeQueue() {
	if (scrapeInProgress) return;
	const next = scrapeQueue.shift();
	if (!next) return;

	scrapeInProgress = true;
	const tab = await findGameTab();
	if (!tab) { scrapeInProgress = false; return; }
	const origin = new URL(tab.url).origin;
	const hashPart = next.hash ? `%7C${next.hash}` : '';
	const url = `${origin}/report?id=${next.reportId}${hashPart}&s=1`;

	// This watchdog has retry bookkeeping that the simple openScrapeTab helper
	// doesn't — on timeout we increment pendingRaid attempts so the raid can be
	// abandoned after N failures. Don't replace this with openScrapeTab.
	let scrapeTab = null;
	try {
		scrapeTab = await chrome.tabs.create({ url, active: false });
		const watchdog = setTimeout(async () => {
			if (scrapeTab) chrome.tabs.remove(scrapeTab.id).catch(() => {});
			await markScrapeAttempt(next.reportId, next.raidId, next.host);
			scrapeInProgress = false;
			scheduleJitteredNext();
		}, WATCHDOG_MS);
		scrapeTimers.set(scrapeTab.id, watchdog);
	} catch (e) {
		console.warn('[FLP reports] single-report open failed:', e);
		scrapeInProgress = false;
	}
}

function scheduleJitteredNext() {
	const wait = 2000 + Math.random() * 8000;
	setTimeout(() => processScrapeQueue(), wait);
}

async function markScrapeAttempt(reportId, raidId, host = null) {
	if (!raidId) return;
	await mutate(st => {
		const pr = st.pendingRaids?.[raidId];
		if (!pr) return;
		pr.attempts = (pr.attempts || 0) + 1;
		if (pr.attempts >= (st.settings.reportFetchMaxRetries || 3)) {
			const raid = st.raids?.[raidId];
			if (raid) raid.outcome = 'lostReport';
			delete st.pendingRaids[raidId];
		}
	}, host);
}

// Total troop count in a raid's stored template — used to disambiguate which
// pending raid a report belongs to (inf vs cav sends to the same target).
function templateTotalCount(tpl) {
	if (!tpl) return null;
	const units = Array.isArray(tpl) ? tpl
		: Array.isArray(tpl.units) ? tpl.units
		: tpl.unitType ? [tpl] : null;
	if (!units) return null;
	let sum = 0;
	for (const u of units) sum += Number(u.count) || 0;
	return sum;
}

// Match a scraped report to a pendingRaid by sentAt window + troop composition.
// Returns the raidId (string) or null. Mutates pendingRaids/raids on success.
function backfillPendingRaid(st, parsed, classified) {
	// Note: parsed.defenderVillageId may be null for oasis raids (the defender
	// block links to a tile, not a village). The match below uses sentAt window
	// only, so we shouldn't gate on defenderVillageId being present.
	const reportTime = parsed.when || Date.now();
	const reportTroops = parsed.attackerCountSum || 0;
	let bestId = null;
	let bestScore = Infinity;
	for (const [rid, pr] of Object.entries(st.pendingRaids || {})) {
		if (!pr.targetId) continue;
		// Require: pending raid exists and reportTime is within (sentAt, sentAt + 24h).
		if (reportTime < pr.sentAt) continue;
		const delta = reportTime - pr.sentAt;
		if (delta > 86_400_000) continue;
		// Disambiguate inf vs cav raids sent to the same target ~1s apart: prefer
		// the pending raid whose template troop count matches the report's attacker
		// count. Troop mismatch dominates the score; time delta is the tiebreak
		// (and the sole signal when no template count is available).
		const tmplCount = templateTotalCount(st.raids?.[rid]?.troopsSent);
		const troopDelta = (tmplCount != null && reportTroops > 0)
			? Math.abs(tmplCount - reportTroops)
			: 0;
		const score = troopDelta * 1e9 + delta;
		if (score < bestScore) { bestScore = score; bestId = rid; }
	}
	if (!bestId) return null;

	const raid = st.raids?.[bestId];
	if (raid) applyReportToRaid(raid, parsed, classified, st.settings.unitCosts, st.settings.serverType);
	delete st.pendingRaids[bestId];
	return bestId;
}

// Apply a parsed/classified report's outcome to a raid record. Used by both
// the pending-raid backfill path and the re-scrape path. Profit prefers the
// in-report "Resources lost" value (ground truth from Travian) and falls back
// to a unit-cost estimate when it's missing.
function applyReportToRaid(raid, parsed, classified, unitCosts, serverType) {
	raid.reportId = parsed.reportId;
	raid.outcome = classified.kind;
	raid.loot = parsed.bounty?.res || null;
	raid.lootTotal = parsed.bounty?.sum || 0;
	raid.troopsLost = { ...(parsed.attackerDead || {}) };
	raid.resourcesLost = fallbackResourcesLost(parsed, serverType);
	// Without a "Resources lost" figure, estimate the losses from the dead
	// troops. troopsLost is keyed by unit id; the old name-keyed unitCosts
	// lookup never matched one, so losses were always counted as 0.
	raid.profit = raid.resourcesLost != null
		? (raid.lootTotal - raid.resourcesLost)
		: raid.lootTotal - estimateResourcesLostFromUnits(raid.troopsLost, serverType);
	raid.heroOnly = !!parsed.heroOnly;
}

// Listen for messages from content/content-reports.js.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:reportSeen') {
		(async () => {
			const host = hostFromUrl(sender.tab?.url || msg.url);
			const st = await loadState(host);
			if (!st) { sendResponse({ ok: false, error: 'no state' }); return; }
			const known = new Set(Object.keys(st.reports || {}));
			const newRows = (msg.rows || []).filter(r => !known.has(r.reportId));

			const lastSeen = st.meta?.lastSeenReportId;
			let cutoffHit = false;
			for (const r of newRows) {
				if (lastSeen && parseInt(r.reportId, 10) <= parseInt(lastSeen, 10)) {
					cutoffHit = true;
					break;
				}
				scrapeQueue.push({ reportId: r.reportId, hash: null, host });
			}
			if (newRows.length > 0) {
				// Through mutate(), not a save of the snapshot loaded above, so a
				// report scraped meanwhile isn't overwritten by stale state.
				await mutate((s) => { s.meta.lastSeenReportId = newRows[0].reportId; }, host);
			}

			// Only manage the tab/queue if WE opened it. A user manually browsing
			// /report/overview must not have their tab closed or reset our queue state.
			if (sender.tab?.id && scrapeTimers.has(sender.tab.id)) {
				const w = scrapeTimers.get(sender.tab.id);
				clearTimeout(w);
				scrapeTimers.delete(sender.tab.id);
				chrome.tabs.remove(sender.tab.id).catch(() => {});
				scrapeInProgress = false;
				scheduleJitteredNext();
			}
			sendResponse({ ok: true, queued: scrapeQueue.length, cutoffHit });
		})();
		return true;
	}

	if (msg?.type === 'flp:reportScraped') {
		(async () => {
			try {
				const parsed = parseReport(msg.html);
				if (!parsed?.reportId) { sendResponse({ ok: false, error: 'parse failed' }); return; }
				// Hero adventures don't drive the raid pipeline. Reject them here
				// so they never enter st.reports even if the content script's
				// pre-filter is bypassed (e.g. legacy queued IDs).
				if ((parsed.subject || '').toLowerCase().includes('adventure')) {
					sendResponse({ ok: true, skipped: 'adventure' });
					return;
				}
				const classified = classify(parsed);
				const host = hostFromUrl(sender.tab?.url || msg.url);

				const result = await mutate(st => {
					st.reports = st.reports || {};
					// Preserve fields that survive re-scrape (raid linkage, read state).
					const prev = st.reports[parsed.reportId] || {};

					// Derive a coord-keyed target id when the subject identifies one.
					// parseReport returns defenderVillageId from the karte.php?d= tile id,
					// but our targets are keyed "x|y" — using a tile id leaves the report
					// orphaned in the UI. For oasis raids we extract (x|y) straight from
					// the subject and auto-create/auto-tag the target as 'oasis'.
					let resolvedTargetId = parsed.defenderVillageId;
					const isOasisRaid = /\b(?:unoccupied|occupied)\s+oasis\b/i.test(parsed.subject || '');
					if (isOasisRaid) {
						const cleanSubject = (parsed.subject || '').replace(/[−–—‐‑﹣－]/g, '-');
						const cm = cleanSubject.match(/\(\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)/);
						if (cm) {
							const x = parseInt(cm[1], 10);
							const y = parseInt(cm[2], 10);
							if (Number.isFinite(x) && Number.isFinite(y)) {
								resolvedTargetId = `${x}|${y}`;
								if (!st.targets[resolvedTargetId]) {
									st.targets[resolvedTargetId] = {
										id: resolvedTargetId, x, y,
										type: 'oasis',
										name: null, tribe: null,
										population: null, populationHistory: [],
										tags: ['oasis'], wallLevel: null, bpEndsAt: null,
										sourceUrl: 'report', addedAt: Date.now(), notes: '',
									};
								} else {
									const t = st.targets[resolvedTargetId];
									if (t.type !== 'oasis') t.type = 'oasis';
									t.tags = t.tags || [];
									if (!t.tags.includes('oasis')) t.tags.push('oasis');
								}
								// Make sure this oasis is in some village's oasis list. Pick
								// the closest village (torus distance) and add it there.
								// Skips if already present in any oasis list.
								const alreadyInOasisList = Object.values(st.lists || {}).some(l =>
									l.kind === 'oasis' && (l.targetIds || []).includes(resolvedTargetId)
								);
								if (!alreadyInOasisList) {
									const mapSize = st.settings?.mapSize || 200;
									let closest = null, bestDist = Infinity;
									for (const v of Object.values(st.villages || {})) {
										const d = distance(v, {x, y}, mapSize);
										if (d < bestDist) { bestDist = d; closest = v; }
									}
									if (closest) {
										// Drop from the closest village's distance lists, then
										// add to its (lazily-created) oasis lists for both branches.
										for (const l of Object.values(st.lists || {})) {
											if (l.scope === 'village' && l.villageId === closest.id &&
												l.kind === 'distance' && l.targetIds.includes(resolvedTargetId)) {
												l.targetIds = l.targetIds.filter(id => id !== resolvedTargetId);
											}
										}
										for (const branch of BRANCHES) {
											const oasisList = ensureBranchList(st, { villageId: closest.id, kind: 'oasis', branch });
											if (!oasisList.targetIds.includes(resolvedTargetId)) {
												oasisList.targetIds.push(resolvedTargetId);
											}
										}
									}
								}
							}
						}
					}

					st.reports[parsed.reportId] = {
						reportId: parsed.reportId,
						when: parsed.when,
						raidId: prev.raidId ?? null,
						targetId: resolvedTargetId,
						attackerVillageId: parsed.attackerVillageId,
						listId: prev.listId ?? null,
						kind: classified.kind,
						heroOnly: !!parsed.heroOnly,
						bounty: parsed.bounty || null,
						troopsSent: parsed.attackerCount || {},
						losses: parsed.attackerDead || {},
						resourcesLost: fallbackResourcesLost(parsed, st.settings.serverType),
						scout: classified.kind === 'scoutSuccess' ? {
							res: parsed.scoutResources?.res || [0, 0, 0, 0],
							crannyCapacity: parsed.scoutResources?.crannyCapacity || 0,
							totalCarry: parsed.scoutResources?.totalCarry || 0,
							crannyProtected: !!classified.crannyProtected,
						} : null,
						subject: parsed.subject,
						scrapedAt: Date.now(),
						seenAt: prev.seenAt ?? null,
					};
					// Re-scrape path first: a report already linked to a raid updates that
					// raid. Backfilling first let an old report claim (and delete) a newer
					// pending raid sent to another target.
					let matchedRaidId = null;
					if (prev.raidId && st.raids?.[prev.raidId]) {
						applyReportToRaid(st.raids[prev.raidId], parsed, classified, st.settings.unitCosts, st.settings.serverType);
						matchedRaidId = prev.raidId;
					} else {
						matchedRaidId = backfillPendingRaid(st, parsed, classified);
					}
					if (matchedRaidId) st.reports[parsed.reportId].raidId = matchedRaidId;
					return { matchedRaidId };
				}, host);

				sendResponse({ ok: true, kind: classified.kind, matched: !!result.matchedRaidId });
			} catch (e) {
				console.warn('[FLP reports] parse error:', e);
				sendResponse({ ok: false, error: e.message });
			} finally {
				// Only manage the tab/queue if WE opened it. A user manually viewing
				// a report must not have their tab closed or reset our queue state.
				if (sender.tab?.id && scrapeTimers.has(sender.tab.id)) {
					const w = scrapeTimers.get(sender.tab.id);
					clearTimeout(w);
					scrapeTimers.delete(sender.tab.id);
					chrome.tabs.remove(sender.tab.id).catch(() => {});
					scrapeInProgress = false;
					scheduleJitteredNext();
				}
			}
		})();
		return true;
	}
});

// Injected into a live Travian tab. Reads the sidebar village list from the DOM
// the same way OasisCalc does. Must be a self-contained function (serialized across).
function readSidebarVillagesFromDOM() {
	const BIDI = /[‎‏‪-‮⁦-⁩]/g;
	// Travian renders negative coords with U+2212 (MINUS SIGN) and sometimes
	// with en/em dashes — normalize them to ASCII '-' so the coord regex sees them.
	const normMinus = (s) => s.replace(/[−–—‐‑﹣－]/g, '-');

	// Detect the player's tribe by scanning inline scripts for the village's tribeId.
	// Pattern borrowed from OasisCalc/utils.js — scoped to the `"village"` object so
	// we don't accidentally pick up the player's tribeId.
	let tribeId = null;
	for (const script of document.querySelectorAll('script:not([src])')) {
		const text = script.textContent;
		const idx = text.indexOf('"village"');
		if (idx === -1) continue;
		const slice = text.substring(idx, idx + 200);
		const m = slice.match(/["']?tribeId["']?\s*[:=]\s*([1-8])/);
		if (m) { tribeId = Number(m[1]); break; }
	}
	const TRIBE_MAP = { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun', 8: 'spartan' };
	const tribe = tribeId ? (TRIBE_MAP[tribeId] || null) : null;

	const villages = [];
	const items = document.querySelectorAll(
		'#sidebarBoxVillagelist .listEntry, .villageList .listEntry'
	);
	for (const item of items) {
		const nameEl = item.querySelector('.name') || item;
		let name = (nameEl.innerText || '').trim().split('\n')[0].trim();

		let coordText = item.innerText || '';
		const grid = item.querySelector('.coordinatesGrid');
		if (grid) {
			const x = grid.querySelector('.coordinateX')?.innerText;
			const y = grid.querySelector('.coordinateY')?.innerText;
			if (x && y) coordText = `(${x}|${y})`;
		}
		coordText = normMinus(coordText.replace(BIDI, ''));
		const m = coordText.match(/\(?\s*(-?\d+)\s*[|/]\s*(-?\d+)\s*\)?/);
		if (!m) continue;

		let did = item.getAttribute('data-did')
			|| item.closest('[data-did]')?.getAttribute('data-did');
		if (!did) {
			const href = item.querySelector('a[href]')?.getAttribute('href') || '';
			const hm = href.match(/newdid=(\d+)|\/village\/(\d+)/);
			if (hm) did = hm[1] || hm[2];
		}
		if (!did) continue;

		villages.push({
			id: did,
			name: name.replace(BIDI, '') || `village ${did}`,
			x: parseInt(m[1], 10),
			y: parseInt(m[2], 10),
			active: item.classList.contains('active'),
			tribe,
		});
	}
	return villages;
}

async function findGameTab() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	return tabs[0] || null;
}

async function fetchOasesFromOasisCalc(extensionId, host) {
	if (!extensionId) throw new Error('OasisCalc extension ID is not configured (Settings → OasisCalc bridge).');
	if (!host) throw new Error('No Travian host detected — open a Travian tab first.');
	return await new Promise((resolve, reject) => {
		try {
			chrome.runtime.sendMessage(extensionId, { type: 'oasiscalc:exportOases', host }, (res) => {
				const err = chrome.runtime.lastError;
				if (err) return reject(new Error(`OasisCalc bridge: ${err.message}`));
				if (!res?.ok) return reject(new Error(res?.error || 'OasisCalc returned no data'));
				resolve(res.oases || []);
			});
		} catch (e) {
			reject(e);
		}
	});
}

// Pull scan data ({x, y, animals: [{id, count}]}) from OasisCalc. Empty array
// for unscanned tiles is normal — the user has to walk the map in OasisCalc
// first to populate scan results.
async function fetchOasisScanFromCalc(extensionId, host) {
	if (!extensionId) throw new Error('OasisCalc extension ID is not configured (Settings → OasisCalc bridge).');
	if (!host) throw new Error('No Travian host detected — open a Travian tab first.');
	return await new Promise((resolve, reject) => {
		try {
			chrome.runtime.sendMessage(extensionId, { type: 'oasiscalc:exportScan', host }, (res) => {
				const err = chrome.runtime.lastError;
				if (err) return reject(new Error(`OasisCalc bridge: ${err.message}`));
				if (!res?.ok) return reject(new Error(res?.error || 'OasisCalc returned no scan data'));
				resolve(res.oases || []);
			});
		} catch (e) {
			reject(e);
		}
	});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:importOasesFromCalc') {
		(async () => {
			try {
				const tab = await findGameTab();
				const host = (tab ? new URL(tab.url).host : null) || msg.host || null;
				const st = await loadState(host);
				const extensionId = st.settings?.bridge?.oasisCalcId;
				const village = st.villages[msg.villageId];
				if (!village) { sendResponse({ ok: false, error: 'Village not found.' }); return; }
				const list = st.lists[msg.listId];
				if (!list || list.kind !== 'oasis' || list.villageId !== village.id) {
					sendResponse({ ok: false, error: 'Target list is not the village oasis list.' });
					return;
				}
				const radius = Number(msg.radius);
				if (!Number.isFinite(radius) || radius <= 0) {
					sendResponse({ ok: false, error: 'Radius must be a positive number.' });
					return;
				}

				const oases = await fetchOasesFromOasisCalc(extensionId, host);
				const mapSize = st.settings.mapSize || 200;
				const inRange = oases.filter(o => distance(village, o, mapSize) <= radius);

				let added = 0;
				let alreadyListed = 0;
				let alreadyTarget = 0;
				await mutate(s => {
					const v = s.villages[village.id];
					if (!v) return;
					// Imported oases go into both branch oasis lists for the village.
					const oasisLists = BRANCHES.map(branch =>
						ensureBranchList(s, { villageId: v.id, kind: 'oasis', branch }));
					for (const o of inRange) {
						const id = `${o.x}|${o.y}`;
						if (!s.targets[id]) {
							s.targets[id] = {
								id, x: o.x, y: o.y,
								type: 'oasis',
								name: null, tribe: null,
								population: null, populationHistory: [],
								tags: ['oasis'], wallLevel: null, bpEndsAt: null,
								sourceUrl: 'oasiscalc',
								addedAt: Date.now(),
								notes: '',
							};
						} else {
							const t = s.targets[id];
							if (t.type !== 'oasis') t.type = 'oasis';
							t.tags = t.tags || [];
							if (!t.tags.includes('oasis')) t.tags.push('oasis');
							alreadyTarget++;
						}
						let addedToAny = false;
						for (const l of oasisLists) {
							if (l.targetIds.includes(id)) continue;
							l.targetIds.push(id);
							addedToAny = true;
						}
						if (addedToAny) added++;
						else alreadyListed++;
					}
					for (const l of oasisLists) {
						l.targetIds.sort((a, b) => {
							const ta = s.targets[a], tb = s.targets[b];
							return distance(v, ta, mapSize) - distance(v, tb, mapSize);
						});
					}
				}, host);

				sendResponse({
					ok: true,
					totalFromCalc: oases.length,
					inRange: inRange.length,
					added,
					alreadyListed,
					alreadyTarget,
				});
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
	if (msg?.type === 'flp:refreshOasisAnimals') {
		// Pull scan results from OasisCalc and write animal arrays onto every
		// oasis target referenced by the given list. Display-only — used by
		// the Animals column on the oasis list view. Unscanned oases are left
		// with `animals: null` (renders as "—") so the user can tell which
		// ones still need an OasisCalc walk.
		(async () => {
			try {
				const tab = await findGameTab();
				const host = (tab ? new URL(tab.url).host : null) || msg.host || null;
				const st = await loadState(host);
				const extensionId = st.settings?.bridge?.oasisCalcId;
				const list = st.lists[msg.listId];
				if (!list) { sendResponse({ ok: false, error: 'List not found.' }); return; }
				const scanned = await fetchOasisScanFromCalc(extensionId, host);
				// Index by "x|y" coord string for O(1) lookup against target ids.
				const byKey = new Map();
				for (const o of scanned) byKey.set(`${o.x}|${o.y}`, o.animals || []);
				let updated = 0;
				let unscanned = 0;
				const now = Date.now();
				await mutate(s => {
					for (const tid of (s.lists[msg.listId]?.targetIds || [])) {
						const t = s.targets[tid];
						if (!t || t.type !== 'oasis') continue;
						const key = `${t.x}|${t.y}`;
						if (byKey.has(key)) {
							t.animals = byKey.get(key);
							t.animalsUpdatedAt = now;
							updated++;
						} else if (t.animalsUpdatedAt) {
							// Previously scanned but missing from the fresh scan: OasisCalc
							// drops empty oases from its resultsMap. Render as "—" (same as
							// never-scanned) rather than "empty".
							t.animals = null;
							t.animalsUpdatedAt = now;
							updated++;
						} else {
							unscanned++;
						}
					}
				}, host);
				sendResponse({ ok: true, updated, unscanned, totalScanned: scanned.length });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
	if (msg?.type === 'flp:requeueReport') {
		(async () => {
			const reportId = String(msg.reportId || '').trim();
			if (!reportId) { sendResponse({ ok: false, error: 'no reportId' }); return; }
			const tab = await findGameTab();
			const host = tab ? new URL(tab.url).host : null;
			scrapeQueue.push({ reportId, hash: null, host });
			scheduleJitteredNext();
			sendResponse({ ok: true, queued: scrapeQueue.length });
		})();
		return true;
	}
	if (msg?.type === 'flp:fetchAllReports') {
		// User-initiated: open the inbox, walk up to N pages via shared walker,
		// then open scrape tabs for every new id. Cancellable via flp:cancelBulkOp.
		(async () => {
			if (activeBulkOp) { sendResponse({ ok: false, error: 'Another bulk operation is already running. Stop it first.' }); return; }
			const tab = await findGameTab();
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open — open the game first' }); return; }
			const origin = new URL(tab.url).origin;
			const host = new URL(tab.url).host;
			let cancelled = false;
			activeBulkOp = { type: 'fetchAll', cancel: () => { cancelled = true; } };
			// Any error must still clear the lock and answer the dashboard, or every
			// later "Fetch all" reports a bulk operation already running.
			try {
				let inboxTab = null;
				let allIds = [];
				try {
					inboxTab = await chrome.tabs.create({ url: `${origin}/report`, active: false });
					const walked = await walkInbox(inboxTab, origin, {
						maxPages: 10,
						lastSeen: null,
						isCancelled: () => cancelled,
					});
					allIds = walked.ids;
				} finally {
					if (inboxTab) chrome.tabs.remove(inboxTab.id).catch(() => {});
				}

				if (cancelled) {
					sendResponse({ ok: true, cancelled: true, found: allIds.length, newIds: 0, opened: 0 });
					return;
				}

				const st = await loadState(host);
				const known = new Set(Object.keys(st?.reports || {}));
				const newIds = allIds.filter(id => !known.has(id));

				if (newIds.length === 0) {
					sendResponse({ ok: true, found: allIds.length, newIds: 0, opened: 0 });
					return;
				}

				let opened = 0;
				for (const id of newIds) {
					if (cancelled) break;
					if (await openScrapeTab(origin, id)) opened++;
					await sleep(SCRAPE_STAGGER_MS);
				}
				sendResponse({ ok: true, cancelled, found: allIds.length, newIds: newIds.length, opened });
			} catch (e) {
				console.warn('[FLP] Fetch all failed', e);
				sendResponse({ ok: false, error: e?.message || String(e) });
			} finally {
				activeBulkOp = null;
			}
		})();
		return true;
	}
	if (msg?.type === 'flp:fetchActiveTroops') {
		// Reads the user's currently-active village's troop counts by fetching
		// /dorf1.php with credentials. Same path Travian itself uses on every
		// village switch — no extra/exotic endpoint signature.
		(async () => {
			try {
				const tab = await findGameTab();
				if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open' }); return; }
				const origin = new URL(tab.url).origin;
				const res = await fetch(`${origin}/dorf1.php`, { credentials: 'include' });
				const html = await res.text();

				// Village name from the top breadcrumb / active sidebar entry.
				let villageName = '';
				const nm = html.match(/<title>([^<]*)<\/title>/);
				if (nm) villageName = nm[1].replace(/\|.*$/, '').trim();

				// Troop counts: Travian renders the residence/training table with
				// rows that pair an icon (img.unit.uN) with a numeric count cell.
				// Match each unit-icon image and capture the closest preceding
				// numeric td.num value.
				const troops = [];
				const seenUid = new Set();
				const tbody = html.match(/<tbody[^>]*id="troops"[\s\S]*?<\/tbody>/);
				const block = tbody ? tbody[0] : html;
				const re = /<td[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>\s*([\d,.\s]+?)\s*<\/td>[\s\S]{0,400}?class="unit\s+u(\d+)"/g;
				let m;
				while ((m = re.exec(block)) !== null) {
					const count = parseInt(m[1].replace(/[^\d]/g, ''), 10);
					const uid = parseInt(m[2], 10);
					if (!Number.isFinite(count) || count <= 0) continue;
					if (seenUid.has(uid)) continue;
					seenUid.add(uid);
					troops.push({ uid, count });
				}
				troops.sort((a, b) => a.uid - b.uid);
				sendResponse({ ok: true, villageName, troops, fetchedAt: Date.now() });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
	if (msg?.type === 'flp:cancelBulkOp') {
		if (activeBulkOp) {
			try { activeBulkOp.cancel(); } catch {}
			sendResponse({ ok: true, cancelled: true, type: activeBulkOp.type });
		} else {
			sendResponse({ ok: true, cancelled: false });
		}
		return true;
	}
	if (msg?.type === 'flp:bulkOpStatus') {
		sendResponse({ ok: true, active: !!activeBulkOp, type: activeBulkOp?.type || null });
		return true;
	}
	if (msg?.type === 'flp:bulkRescrape') {
		// User-initiated batch rescrape that bypasses the jittered queue's
		// scrapeInProgress gate — each tab runs in parallel with its own watchdog.
		// Used by the Reports view's "Rescrape unknown" button when many reports
		// were misclassified by an old parser version.
		(async () => {
			const ids = Array.isArray(msg.reportIds) ? msg.reportIds.filter(x => /^\d+$/.test(String(x))) : [];
			if (ids.length === 0) { sendResponse({ ok: false, error: 'no reportIds' }); return; }
			const tab = await findGameTab();
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open — open the game first' }); return; }
			const origin = new URL(tab.url).origin;
			let opened = 0;
			for (const id of ids) {
				if (await openScrapeTab(origin, id)) opened++;
				await sleep(SCRAPE_STAGGER_MS);
			}
			sendResponse({ ok: true, opened });
		})();
		return true;
	}
	if (msg?.type === 'flp:raidArmed') {
		// Content script confirms troop field is filled; no-op for now (telemetry hook)
		console.log('[FLP] raid armed on target', msg.targetId, msg.raidId);
		sendResponse({ ok: true });
		return;
	}
	if (msg?.type === 'flp:bpDetected') {
		(async () => {
			const host = hostFromUrl(sender.tab?.url);
			await mutate(st => {
				const tid = msg.targetId;
				const t = st.targets[tid];
				if (!t) return;
				// Date.parse() can't read Travian's "DD.MM.YY, HH:MM", so every date
				// used to fall back to the guessed 7 days.
				const parsed = parseTravianDate(msg.untilText);
				t.bpEndsAt = parsed ?? Date.now() + 7 * 86400000;
				if (!t.tags.includes('bp')) t.tags.push('bp');
				const bpList = Object.values(st.lists).find(
					l => l.scope === 'global' && l.kind === 'beginnersProtection'
				);
				for (const list of Object.values(st.lists)) {
					if (list === bpList) continue;
					if (list.targetIds.includes(tid)) {
						list.targetIds = list.targetIds.filter(id => id !== tid);
					}
				}
				if (bpList && !bpList.targetIds.includes(tid)) bpList.targetIds.push(tid);
			}, host);
			// New BP end time recorded — re-arm the precise release alarm.
			scheduleNextBpRelease();
			sendResponse({ ok: true });
		})();
		return true;
	}
	if (msg?.type === 'flp:detectServerType') {
		(async () => {
			const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
			const tab = tabs[0];
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open.' }); return; }
			const origin = new URL(tab.url).origin;
			const serverType = await fetchServerType(origin);
			sendResponse({ ok: true, serverType });
		})();
		return true;
	}
	if (msg?.type === 'flp:fetchTileDetails') {
		(async () => {
			const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
			const tab = tabs[0];
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open.' }); return; }
			const origin = new URL(tab.url).origin;
			const host = new URL(tab.url).host;
			const coords = msg.coords || []; // [{x, y}]
			const results = [];
			for (const { x, y } of coords) {
				const info = await fetchTileDetails(origin, x, y);
				if (info) {
					results.push({ x, y, info });
					// jitter 200-800ms between requests to look human
					await new Promise(r => setTimeout(r, 200 + Math.random() * 600));
				}
			}
			let releasedFromBp = 0;
			await mutate(st => {
				const bpListId = Object.values(st.lists).find(
					l => l.scope === 'global' && l.kind === 'beginnersProtection'
				)?.id;
				for (const { x, y, info } of results) {
					const tid = `${x}|${y}`;
					const t = st.targets[tid];
					if (!t) continue;
					if (info.name) t.name = info.name;
					// Oases have no village name — show their resource bonus instead
					// (e.g. "Crop", "Wood + Crop") so the list is readable at a glance.
					if (info.isOasis && info.oasisBonus) t.name = info.oasisBonus;
					if (info.population != null) {
						t.population = info.population;
						t.populationHistory.push({ at: Date.now(), pop: info.population });
					}
					if (info.tribe) t.tribe = info.tribe;
					if (info.wallLevel != null) t.wallLevel = info.wallLevel;

					// If we learn this is an oasis, retype it AND route into per-village
					// oasis lists for every village whose distance bucket admits it.
					// Previous logic only moved targets that were already in a distance
					// list owned by the same village — newly-added targets and those
					// only in global lists were silently skipped.
					if (info.isOasis && t.type !== 'oasis') {
						t.type = 'oasis';
						for (const village of Object.values(st.villages)) {
							if (village.isScouter) continue;
							// Drop from this village's distance lists if present.
							for (const list of Object.values(st.lists)) {
								if (list.scope === 'village' && list.villageId === village.id &&
									list.kind === 'distance' && list.targetIds.includes(tid)) {
									list.targetIds = list.targetIds.filter(id => id !== tid);
								}
							}
							// Add to this village's (lazily-created) oasis lists, both branches.
							for (const branch of BRANCHES) {
								const oasisList = ensureBranchList(st, { villageId: village.id, kind: 'oasis', branch });
								if (!oasisList.targetIds.includes(tid)) oasisList.targetIds.push(tid);
							}
						}
					}
					// Inverse: if we learn this isn't an oasis but it's sitting in oasis lists,
					// move it back to the correct distance bucket for each village.
					if (!info.isOasis && t.type === 'oasis') {
						t.type = 'village';
					}

					// Natarian villages: retype to 'natar' and route into every
					// village's per-branch Natars list (sendable, like oases).
					// Mirrors the oasis retype above — drop from distance buckets
					// so a target lives in exactly one per-village list kind.
					if (info.isNatar && t.type !== 'natar') {
						t.type = 'natar';
						for (const village of Object.values(st.villages)) {
							if (village.isScouter) continue;
							for (const list of Object.values(st.lists)) {
								if (list.scope === 'village' && list.villageId === village.id &&
									list.kind === 'distance' && list.targetIds.includes(tid)) {
									list.targetIds = list.targetIds.filter(id => id !== tid);
								}
							}
							for (const branch of BRANCHES) {
								const natarList = ensureBranchList(st, { villageId: village.id, kind: 'natar', branch });
								if (!natarList.targetIds.includes(tid)) natarList.targetIds.push(tid);
							}
						}
					}

					// BP / banned routing: both are un-raidable, but different lists.
					if (info.isBp) {
						const isBanned = !!info.bannedPlayer;
						const targetKind = isBanned ? 'banned' : 'beginnersProtection';
						const tag = isBanned ? 'banned' : 'bp';
						if (!t.tags.includes(tag)) t.tags.push(tag);
						if (!isBanned) {
							t.bpEndsAt = info.bpEndsAt || t.bpEndsAt || (Date.now() + 7 * 86400000);
						}
						const targetList = Object.values(st.lists).find(
							l => l.scope === 'global' && l.kind === targetKind
						);
						for (const list of Object.values(st.lists)) {
							if (list === targetList) continue;
							if (list.targetIds.includes(tid)) {
								list.targetIds = list.targetIds.filter(id => id !== tid);
							}
						}
						if (targetList && !targetList.targetIds.includes(tid)) {
							targetList.targetIds.push(tid);
						}
					} else if (bpListId && st.lists[bpListId]?.targetIds.includes(tid)) {
						// Was protected, the fresh scan says it no longer is: graduate it
						// out of the BP list and into its normal lists right now, instead
						// of waiting for the hourly timer. Oasis/Natar targets were already
						// routed by their retype blocks above.
						const bpList = st.lists[bpListId];
						bpList.targetIds = bpList.targetIds.filter(id => id !== tid);
						t.tags = (t.tags || []).filter(x => x !== 'bp');
						t.bpEndsAt = null;
						if (t.type !== 'oasis' && t.type !== 'natar') {
							routeTargetIntoLists(st, t, st.settings?.mapSize || 200);
						}
						releasedFromBp++;
					}
				}
			}, host);
			// BP timers may have changed (new bpEndsAt, or released) — re-arm.
			scheduleNextBpRelease();
			sendResponse({ ok: true, count: results.length, released: releasedFromBp });
		})();
		return true;
	}
	if (msg?.type === 'flp:autodiscoverVillages') {
		(async () => {
			const tab = await findGameTab();
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open — please open any Travian page and try again.' }); return; }
			try {
				const [{ result }] = await chrome.scripting.executeScript({
					target: { tabId: tab.id },
					func: readSidebarVillagesFromDOM,
				});
				const origin = new URL(tab.url).origin;
				sendResponse({ ok: true, villages: result || [], origin });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
});
