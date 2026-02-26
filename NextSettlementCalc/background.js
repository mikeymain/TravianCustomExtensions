/**
 * background.js — Travian Settlement Planner: Background Service
 *
 * Responsibilities:
 *   1. Periodic alarm checking (every 1 min via Alarms API)
 *   2. Auto-fetching CP data from all tracked servers (every 5 min)
 *   3. Desktop notifications + audio alarm via content script relay
 *   4. Responding to messages from content.js and popup.js
 *
 * All constants and utilities come from shared.js (loaded first via manifest).
 */

"use strict";

const { api, CEL_CAPS, CP_REQUIREMENTS, SMALL_CEL_SECS, LARGE_CEL_SECS,
        SECS_PER_DAY, DAY_SQUARED, DAY_CUBED, DAY_FOURTH,
        parseGameNumber, extractProgression, calculateTrends,
        taylorCP, toPerSecond, storageKey, targetCpKey } = TSP;

// =========================================================================
//  ALARM STATE
// =========================================================================

let alarmActive = false;
let isSnoozed  = false;

// =========================================================================
//  MESSAGE HANDLING
// =========================================================================

api.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === "SCAN_SERVER" && request.url) {
        scanServerPreferTabs(request.url)
            .then(success => sendResponse({ success, source: "scan" }))
            .catch(() => sendResponse({ success: false, source: "scan" }));
        return true; // Keep message channel open for async response
    }

    // Force a direct background fetch (no tab preference).
    // Used by the popup to ensure data is fetched even without open tabs.
    if (request.action === "FORCE_FETCH" && request.url) {
        fetchServerData(request.url)
            .then(success => sendResponse({ success, source: "fetch" }))
            .catch(() => sendResponse({ success: false, source: "fetch" }));
        return true;
    }

    if (request.action === "UPDATE_TARGET") {
        isSnoozed = false;
        checkAlarmCondition();
    }
});

/**
 * Scan a specific server, preferring open content-script tabs over background fetch.
 * Always falls back to background fetch if no tab succeeds.
 */
async function scanServerPreferTabs(serverUrl) {
    const origin = new URL(serverUrl).origin;

    // Try to find an open tab for this server and ask it to rescan
    const tabs = await new Promise(resolve => api.tabs.query({}, resolve));
    for (const tab of tabs) {
        if (tab.url && tab.url.includes(new URL(origin).hostname)) {
            try {
                const resp = await api.tabs.sendMessage(tab.id, { action: "RESCAN" });
                if (resp?.success) return true;
            } catch { /* content script not ready */ }
        }
    }

    // No open tab succeeded — always do a background fetch
    return fetchServerData(serverUrl);
}

// =========================================================================
//  ALARM MANAGEMENT
// =========================================================================

/**
 * Broadcast a message to all open Travian tabs.
 * Used to trigger/stop alarm audio in content scripts.
 */
function broadcastToTravianTabs(action) {
    api.tabs.query({}, tabs => {
        for (const tab of tabs) {
            if (tab.url && tab.url.includes("travian.")) {
                api.tabs.sendMessage(tab.id, { action }).catch(() => {});
            }
        }
    });
}

function startAlarm() {
    if (alarmActive) return;
    alarmActive = true;

    api.notifications.create("tsp-alarm-notif", {
        type:     "basic",
        iconUrl:  "icon128.png",
        title:    "Settlement Ready!",
        message:  "You have enough CP! Click here to Snooze.",
        priority: 2
    });

    broadcastToTravianTabs("PLAY_ALARM");
}

function stopAlarm() {
    alarmActive = false;
    isSnoozed = true;
    api.notifications.clear("tsp-alarm-notif");
    broadcastToTravianTabs("STOP_ALARM");
}

api.notifications.onButtonClicked.addListener(id => { if (id === "tsp-alarm-notif") stopAlarm(); });
api.notifications.onClosed.addListener(id => { if (id === "tsp-alarm-notif") stopAlarm(); });

// =========================================================================
//  PERIODIC TASKS (Alarms API — survives background script suspension)
// =========================================================================

api.alarms.create("checkCP",      { periodInMinutes: 1 });
api.alarms.create("autoFetchCP",  { periodInMinutes: 5 });

api.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === "checkCP")     checkAlarmCondition();
    if (alarm.name === "autoFetchCP") autoFetchAllServers();
});

// Run once immediately on script wake
checkAlarmCondition();
autoFetchAllServers();

// =========================================================================
//  AUTO-FETCH: Scan all tracked servers in the background
// =========================================================================

/**
 * Ask all open Travian tabs to re-scan via their content scripts (which have
 * full cookie / session access). For any tracked server that has NO open tab,
 * fall back to the background-fetch approach.
 */
async function autoFetchAllServers() {
    const { tsp_servers: servers = [] } = await api.storage.local.get("tsp_servers");
    if (servers.length === 0) return;

    // 1. Find all open Travian tabs
    const tabs = await new Promise(resolve =>
        api.tabs.query({}, resolve)
    );
    const travianTabs = tabs.filter(t => t.url && t.url.includes("travian."));

    // 2. Ask each Travian tab to re-scan — track which server origins responded
    const scannedOrigins = new Set();

    const rescanPromises = travianTabs.map(tab => {
        return api.tabs.sendMessage(tab.id, { action: "RESCAN" })
            .then(resp => {
                if (resp?.success && resp.origin) scannedOrigins.add(resp.origin);
            })
            .catch(() => {}); // Tab may not have content script ready
    });

    await Promise.allSettled(rescanPromises);

    // 3. Fall back to background fetch for servers with no open tab
    for (const url of servers) {
        if (!scannedOrigins.has(url)) {
            await fetchServerData(url);
        }
    }
}

// =========================================================================
//  ALARM CONDITION CHECK
// =========================================================================

/**
 * Simulate current CP using stored data + Taylor series extrapolation,
 * then check if the target has been reached.
 */
async function checkAlarmCondition() {
    const meta = await api.storage.local.get([
        "tsp_last_viewed", "tsp_is_muted"
    ]);

    if (meta.tsp_is_muted || !meta.tsp_last_viewed) return;

    const serverUrl = meta.tsp_last_viewed;
    const key = storageKey(serverUrl);
    const tKey = targetCpKey(serverUrl);
    const result = await api.storage.local.get([key, tKey]);
    const data = result[key];
    if (!data) return;

    // --- Extrapolate current CP ---
    const now = Date.now();
    const dt  = (now - (data.lastUpdate || now)) / 1000;

    // Determine base velocity (CP/sec)
    let dailyCp = data.actualDailyCp || 0;
    if (!dailyCp) {
        dailyCp = (data.villages || []).reduce((sum, v) => sum + v.cpProduction, 0);
    }

    const rates = toPerSecond(
        dailyCp,
        parseFloat(data.graphGrowth) || 0,
        parseFloat(data.graphJerk)   || 0,
        parseFloat(data.graphSnap)   || 0
    );

    let currentCp = (data.totalCp || 0) + taylorCP(rates, dt);

    // Current instantaneous velocity (for large celebration estimate)
    const currentVelocity = rates.v + rates.a * dt + 0.5 * rates.j * dt * dt
                          + (1 / 6) * rates.s * dt * dt * dt;
    const liveRatePerDay  = currentVelocity * SECS_PER_DAY;

    // --- Add celebration rewards ---
    const speed        = data.speed || 1;
    const smallCap     = CEL_CAPS.small * speed;
    const largeCap     = CEL_CAPS.large * speed;
    const villageCount = Math.max(1, (data.villages || []).length);

    for (const vi of (data.villages || [])) {
        const type = vi.smallCel ? "small" : vi.largeCel ? "large" : null;
        if (!type) continue;

        const table    = type === "small" ? SMALL_CEL_SECS : LARGE_CEL_SECS;
        const fallback = type === "small" ? SECS_PER_DAY : 259200;
        const duration = (table[vi.townHall || 1] || fallback) / speed;

        let timeLeft = vi.timerSeconds > 0 ? vi.timerSeconds - dt : duration;

        while (timeLeft <= 0) {
            const reward = type === "small"
                ? Math.min(vi.cpProduction + ((parseFloat(data.graphGrowth) || 0) / SECS_PER_DAY) * dt / villageCount, smallCap)
                : Math.min(liveRatePerDay, largeCap);
            currentCp += reward;
            timeLeft  += duration;
        }
    }

    // --- Determine target ---
    let target = result[tKey];
    if (!target) {
        const thresholds = CP_REQUIREMENTS[speed] || CP_REQUIREMENTS[1];
        target = thresholds.find(th => th > (data.totalCp || 0)) || 0;
    }

    // --- Trigger or clear alarm ---
    if (target > 0 && currentCp >= target) {
        if (!isSnoozed && !alarmActive) startAlarm();
    } else if (currentCp < target) {
        isSnoozed = false;
        if (alarmActive) stopAlarm();
    }
}

// =========================================================================
//  SERVER DATA FETCHING
// =========================================================================

/**
 * Fetch CP data from a Travian server by scraping two pages:
 *   1. /village/statistics/culturepoints — village list + timers
 *   2. /statistics — daily production, total CP, progression graph data
 *
 * Merges new data with existing stored data to preserve user settings
 * (town hall levels, celebration toggles).
 *
 * @param {string} baseUrl - Any URL on the target server
 * @returns {boolean} True if scan succeeded
 */
async function fetchServerData(baseUrl) {
    try {
        const origin      = new URL(baseUrl).origin;
        const villageUrl  = `${origin}/village/statistics/culturepoints`;
        const statsUrl    = `${origin}/statistics`;

        console.log(`🚀 SCANNING: ${origin}`);
        api.action.setBadgeText({ text: "⟳" });
        api.action.setBadgeBackgroundColor({ color: "#71d000" });

        const [villageRes, statsRes] = await Promise.all([
            fetch(villageUrl, { credentials: "include" }).catch(() => null),
            fetch(statsUrl,   { credentials: "include" }).catch(() => null)
        ]);

        // If both requests failed or returned non-OK, bail early
        if ((!villageRes || !villageRes.ok) && (!statsRes || !statsRes.ok)) {
            console.warn(`TSP: Both fetches failed for ${origin} (no session?)`);
            api.action.setBadgeText({ text: "" });
            return false;
        }

        let actualDailyCp = 0;
        let jsonTrends    = null;
        let cpCandidates  = [];
        let scannedVillages = [];

        // --- Parse /statistics page ---
        if (statsRes?.ok) {
            const text = await statsRes.text();

            const dailyMatch = text.match(/"perDay":\s*\{[^}]*?"cpProduction":\s*(\d+)/);
            if (dailyMatch) actualDailyCp = parseInt(dailyMatch[1], 10);

            const totalMatch = text.match(/"soFar":\s*\{[^}]*?"cpProduction":\s*(\d+)/);
            if (totalMatch) cpCandidates.push(parseInt(totalMatch[1], 10));

            const progArray = extractProgression(text);
            if (progArray) jsonTrends = calculateTrends(progArray);
        }

        // --- Parse /village/statistics/culturepoints page ---
        if (villageRes?.ok) {
            const text = await villageRes.text();
            const doc  = new DOMParser().parseFromString(text, "text/html");

            const cpBar = doc.querySelector("#stockBar .culturePoints .value, .expansion-tab .cp-value");
            if (cpBar) cpCandidates.push(parseGameNumber(cpBar.innerText));

            doc.querySelectorAll("table#culture_points tr.hover, table#culture_points tr.hl").forEach(row => {
                const name       = row.querySelector("td.vil")?.innerText.trim();
                const cpProd     = parseGameNumber(row.querySelector("td.cps")?.innerText);
                const timerSpan  = row.querySelector("td.cel .timer");
                const timerSecs  = timerSpan ? (parseInt(timerSpan.getAttribute("value"), 10) || 0) : 0;

                if (name) {
                    scannedVillages.push({ name, cpProduction: cpProd, timerSeconds: timerSecs });
                }
            });
        }

        // Best CP value = highest among all candidates
        cpCandidates = cpCandidates.filter(n => !isNaN(n) && n > 0);
        const currentTotal = cpCandidates.length > 0 ? Math.max(...cpCandidates) : 0;

        // --- Merge with stored data ---
        const key     = storageKey(origin);
        const storage = await api.storage.local.get(key);
        const data    = storage[key] || {};

        let mergedVillages = data.villages || [];
        if (scannedVillages.length > 0) {
            mergedVillages = scannedVillages.map(newV => {
                const existing = (data.villages || []).find(ov => ov.name === newV.name);
                let smallCel = false, largeCel = false;

                if (newV.timerSeconds > 0) {
                    // Preserve large celebration flag if previously set by user
                    if (existing?.largeCel) largeCel = true;
                    else smallCel = true;
                }

                return {
                    name:         newV.name,
                    cpProduction: newV.cpProduction,
                    townHall:     existing?.townHall ?? 1,
                    smallCel,
                    largeCel,
                    timerSeconds: newV.timerSeconds
                };
            });
        }

        // Build update payload (only include fields with valid data)
        const updates = { villages: mergedVillages, lastUpdate: Date.now() };
        if (currentTotal > 0)   updates.totalCp      = currentTotal;
        if (actualDailyCp > 0)  updates.actualDailyCp = actualDailyCp;
        if (jsonTrends) {
            updates.graphGrowth = jsonTrends.growth;
            updates.graphJerk   = jsonTrends.jerk;
            updates.graphSnap   = jsonTrends.snap;
        }

        await api.storage.local.set({ [key]: { ...data, ...updates } });
        api.action.setBadgeText({ text: "" });
        return true;

    } catch (err) {
        console.error("Scan failed:", err);
        api.action.setBadgeText({ text: "" });
        return false;
    }
}
