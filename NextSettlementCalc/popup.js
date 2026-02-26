/**
 * popup.js — Travian Settlement Planner: Popup UI Controller
 *
 * This is the main UI for the extension popup. It:
 *   1. Loads and displays stored CP data for the active server
 *   2. Runs a real-time simulation (1 Hz) to predict settlement date
 *   3. Manages village celebration settings (TH level, small/large toggles)
 *   4. Handles zoom, alarm mute, and server switching
 *
 * The simulation uses a 4th-order Taylor series (velocity + acceleration +
 * jerk + snap) to extrapolate CP growth, plus an event queue for periodic
 * celebration rewards.
 */

"use strict";

const { api, CEL_CAPS, CP_REQUIREMENTS, SMALL_CEL_SECS, LARGE_CEL_SECS,
        SECS_PER_DAY,
        toPerSecond, taylorCP, solveTime,
        getCelebrationDuration, formatDuration, formatHMS,
        storageKey, targetCpKey } = TSP;

// =========================================================================
//  STATE
// =========================================================================

let currentServerUrl  = null;
let villages          = [];
let speed             = 1;
let storedTotalCp     = 0;
let actualDailyCp     = 0;
let lastUpdate        = 0;
let autoGrowthRate    = 0;  // CP/day² (acceleration)
let autoJerkRate      = 0;  // CP/day³
let autoSnapRate      = 0;  // CP/day⁴
let calculatedTargetDate = null;
let isMuted           = false;
let currentZoom       = 1;

// =========================================================================
//  DOM REFERENCES (cached for performance in 1 Hz loop)
// =========================================================================

/** @type {Object<string, HTMLElement>} */
let dom = {};

function cacheDom() {
    const ids = [
        "serverSelect", "speed-display", "cpDisplay", "targetSlot",
        "timeRemaining", "targetDate", "totalProdDisplay",
        "autoGrowthLabel", "autoJerkLabel", "villageList",
        "alarmToggle", "dateRow", "refreshIndicator", "lastUpdateLabel"
    ];
    for (const id of ids) dom[id] = document.getElementById(id);
}

// =========================================================================
//  INITIALIZATION
// =========================================================================

document.addEventListener("DOMContentLoaded", async () => {
    cacheDom();

    const meta = await api.storage.local.get([
        "tsp_servers", "tsp_last_viewed", "tsp_is_muted", "tsp_zoom"
    ]);
    const serverList = meta.tsp_servers || [];

    isMuted = !!meta.tsp_is_muted;
    updateMuteIcon();

    // --- Zoom ---
    currentZoom = meta.tsp_zoom || 1;
    applyZoom();
    initZoomListeners();

    // --- Determine active server ---
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    let activeUrl = null;
    if (tabs[0]?.url) {
        try {
            const u = new URL(tabs[0].url);
            if (serverList.includes(u.origin)) activeUrl = u.origin;
        } catch { /* not a valid URL */ }
    }
    currentServerUrl = activeUrl || meta.tsp_last_viewed || serverList[0] || null;

    // --- Server selector (multi-server support) ---
    if (serverList.length > 1) {
        const select = dom["serverSelect"];
        select.style.display = "block";
        for (const srv of serverList) {
            const opt = document.createElement("option");
            opt.value = srv;
            opt.textContent = srv.replace(/^https?:\/\//, "").replace(/\/$/, "");
            if (srv === currentServerUrl) opt.selected = true;
            select.appendChild(opt);
        }
        select.addEventListener("change", e => {
            currentServerUrl = e.target.value;
            api.storage.local.set({ tsp_last_viewed: currentServerUrl });
            loadServerData();
        });
    }

    // --- Load initial data & trigger background scan for all servers ---
    loadServerData();
    refreshAllServers(serverList);

    // --- Live reload when background updates storage ---
    api.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes[storageKey(currentServerUrl)]) {
            loadServerData();
        }
    });

    // --- Event listeners ---
    dom["targetSlot"].addEventListener("change", e => {
        const val = parseInt(e.target.value, 10);
        api.storage.local.set({ [targetCpKey(currentServerUrl)]: val });
        api.runtime.sendMessage({ action: "UPDATE_TARGET" });
        calculate();
    });

    dom["dateRow"].addEventListener("click", copyTime);

    dom["alarmToggle"].addEventListener("click", () => {
        isMuted = !isMuted;
        api.storage.local.set({ tsp_is_muted: isMuted });
        updateMuteIcon();
    });

    // --- Start real-time simulation loop ---
    setInterval(calculate, 1000);
});

// =========================================================================
//  ZOOM
// =========================================================================

function initZoomListeners() {
    document.addEventListener("wheel", e => {
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            currentZoom += e.deltaY < 0 ? 0.1 : -0.1;
            saveAndApplyZoom();
        }
    }, { passive: false });

    document.addEventListener("keydown", e => {
        if (!(e.ctrlKey || e.metaKey)) return;
        if (e.key === "=" || e.key === "+") { e.preventDefault(); currentZoom += 0.1; saveAndApplyZoom(); }
        if (e.key === "-")                  { e.preventDefault(); currentZoom -= 0.1; saveAndApplyZoom(); }
        if (e.key === "0")                  { e.preventDefault(); currentZoom = 1;    saveAndApplyZoom(); }
    });
}

function saveAndApplyZoom() {
    currentZoom = Math.max(0.5, Math.min(parseFloat(currentZoom.toFixed(1)), 2.0));
    api.storage.local.set({ tsp_zoom: currentZoom });
    applyZoom();
}

function applyZoom() {
    if (CSS.supports("zoom", "1")) {
        document.body.style.zoom = currentZoom;
    } else {
        // Firefox fallback: CSS transform
        document.documentElement.style.height = "auto";
        document.body.style.transform       = `scale(${currentZoom})`;
        document.body.style.transformOrigin  = "top left";
        document.documentElement.style.width  = `${350 * currentZoom}px`;
        document.documentElement.style.height = `${document.body.scrollHeight * currentZoom}px`;
    }
}

// Sync fallback bounds on resize
if (!CSS.supports("zoom", "1")) {
    const resizeObserver = new ResizeObserver(() => applyZoom());
    window.addEventListener("load", () => resizeObserver.observe(document.body));
}

// =========================================================================
//  MUTE TOGGLE
// =========================================================================

function updateMuteIcon() {
    const btn = dom["alarmToggle"];
    if (!btn) return;
    btn.textContent = isMuted ? "🔕" : "🔔";
    btn.classList.toggle("muted", isMuted);
}

// =========================================================================
//  REFRESH ON OPEN
// =========================================================================

/**
 * Aggressively scan all tracked servers when the popup opens.
 * First tries SCAN_SERVER (prefers open tabs), then falls back to
 * FORCE_FETCH (direct background fetch) if the first attempt fails.
 * Shows a spinner in the header while scanning.
 */
async function refreshAllServers(serverList) {
    if (!serverList || serverList.length === 0) return;

    const indicator = dom["refreshIndicator"];
    if (indicator) indicator.classList.add("active");

    const results = await Promise.allSettled(
        serverList.map(async (srv) => {
            // Try the tab-preferred scan first
            try {
                const resp = await api.runtime.sendMessage({ action: "SCAN_SERVER", url: srv });
                if (resp?.success) return true;
            } catch { /* background not ready */ }

            // If that failed, force a direct background fetch
            try {
                const resp = await api.runtime.sendMessage({ action: "FORCE_FETCH", url: srv });
                return resp?.success || false;
            } catch { return false; }
        })
    );

    if (indicator) indicator.classList.remove("active");

    // Reload data after all scans complete (storage.onChanged might have
    // already triggered this, but call it once more to be safe)
    loadServerData();
}

/**
 * Update the "Last Updated" label with a relative time string.
 */
function updateLastUpdatedLabel() {
    const el = dom["lastUpdateLabel"];
    if (!el || !lastUpdate) { if (el) el.textContent = "---"; return; }

    const agoSecs = (Date.now() - lastUpdate) / 1000;
    if (agoSecs < 60)       el.textContent = "Just now";
    else if (agoSecs < 3600) el.textContent = `${Math.floor(agoSecs / 60)}m ago`;
    else if (agoSecs < 86400) el.textContent = `${Math.floor(agoSecs / 3600)}h ago`;
    else                      el.textContent = `${Math.floor(agoSecs / 86400)}d ago`;

    // Color code: green if recent, yellow if stale, red if very stale
    if (agoSecs < 600)       el.style.color = "#71d000";  // < 10 min
    else if (agoSecs < 3600) el.style.color = "#fbbf24";  // < 1 hour
    else                     el.style.color = "#ef4444";   // > 1 hour
}

// =========================================================================
//  DATA LOADING
// =========================================================================

async function loadServerData() {
    if (!currentServerUrl) return;

    const key    = storageKey(currentServerUrl);
    const tKey   = targetCpKey(currentServerUrl);
    const result = await api.storage.local.get([key, tKey]);
    const data   = result[key];
    if (!data) return;

    villages      = data.villages     || [];
    speed         = data.speed        || 1;
    storedTotalCp = data.totalCp      || 0;
    actualDailyCp = data.actualDailyCp || 0;
    lastUpdate    = data.lastUpdate   || Date.now();

    if (!CP_REQUIREMENTS[speed]) speed = 1;
    dom["speed-display"].textContent = speed;

    autoGrowthRate = parseFloat(data.graphGrowth) || 0;
    autoJerkRate   = parseFloat(data.graphJerk)   || 0;
    autoSnapRate   = parseFloat(data.graphSnap)   || 0;

    dom["autoGrowthLabel"].textContent = Math.round(autoGrowthRate).toLocaleString();
    dom["autoJerkLabel"].textContent   = autoJerkRate.toFixed(1);

    updateLastUpdatedLabel();

    renderVillages();
    setupTargetDropdown(result[tKey]);
    calculate();
}

async function saveServerData(updates) {
    if (!currentServerUrl) return;
    const key    = storageKey(currentServerUrl);
    const result = await api.storage.local.get(key);
    const data   = result[key] || {};
    await api.storage.local.set({ [key]: { ...data, ...updates } });
    if (updates.villages) villages = updates.villages;
}

// =========================================================================
//  VILLAGE LIST RENDERING
// =========================================================================

function renderVillages() {
    const list = dom["villageList"];
    list.innerHTML = "";

    for (let index = 0; index < villages.length; index++) {
        const v = villages[index];
        const timerHtml = buildTimerHtml(v);

        const row = document.createElement("div");
        row.className = "v-row";
        row.innerHTML = `
            <div class="v-name" title="${v.name}">
                ${v.name} ${timerHtml}
                <br><span class="v-prod">${v.cpProduction} CP/d</span>
            </div>
            <div class="v-set">
                <input type="number" min="1" max="20" class="th-input"
                       value="${v.townHall || 1}" data-idx="${index}">
            </div>
            <div class="v-set">
                <label class="check-container">
                    <input type="checkbox" class="sc-check"
                           ${v.smallCel ? "checked" : ""} data-idx="${index}">
                    <span class="checkmark small"></span>
                </label>
            </div>
            <div class="v-set">
                <label class="check-container">
                    <input type="checkbox" class="lc-check"
                           ${v.largeCel ? "checked" : ""} data-idx="${index}">
                    <span class="checkmark large"></span>
                </label>
            </div>
        `;
        list.appendChild(row);
    }

    // Attach change handlers to all inputs/checkboxes
    list.querySelectorAll("input").forEach(el =>
        el.addEventListener("change", handleVillageChange)
    );

    applyZoom(); // Recalculate popup bounds after DOM update
}

/**
 * Build the timer badge HTML for a village's active celebration.
 * @param {Object} village
 * @returns {string} HTML string (may be empty)
 */
function buildTimerHtml(village) {
    if (village.timerSeconds <= 0) return "";

    const elapsed = (Date.now() - lastUpdate) / 1000;
    const remaining = Math.max(0, village.timerSeconds - elapsed);

    if (remaining <= 0) return `<span class="timer-tag done">Done</span>`;

    const h = Math.floor(remaining / 3600);
    const m = Math.floor((remaining % 3600) / 60);
    return `<span class="timer-tag">⏱ ${h}h ${m}m</span>`;
}

// =========================================================================
//  VILLAGE SETTINGS UPDATE
// =========================================================================

function handleVillageChange(e) {
    const idx = parseInt(e.target.dataset.idx, 10);
    const v   = villages[idx];

    if (e.target.classList.contains("th-input")) {
        v.townHall = parseInt(e.target.value, 10);
    }
    if (e.target.classList.contains("sc-check")) {
        v.smallCel = e.target.checked;
        v.timerSeconds = v.smallCel ? getCelebrationDuration("small", v.townHall || 1, speed) : 0;
        if (v.smallCel) v.largeCel = false;  // Mutual exclusion
    }
    if (e.target.classList.contains("lc-check")) {
        v.largeCel = e.target.checked;
        v.timerSeconds = v.largeCel ? getCelebrationDuration("large", v.townHall || 1, speed) : 0;
        if (v.largeCel) v.smallCel = false;  // Mutual exclusion
    }

    lastUpdate = Date.now();
    saveServerData({ villages, lastUpdate });
    renderVillages();
    calculate();
}

// =========================================================================
//  TARGET DROPDOWN
// =========================================================================

function setupTargetDropdown(savedTarget) {
    const sel = dom["targetSlot"];
    sel.innerHTML = "";

    const thresholds   = CP_REQUIREMENTS[speed];
    let nextSlotIndex  = thresholds.findIndex(th => th > storedTotalCp);
    if (nextSlotIndex === -1) nextSlotIndex = thresholds.length - 1;

    // Reset saved target if already reached
    if (savedTarget && savedTarget <= storedTotalCp) savedTarget = null;

    let hasSelected = false;

    for (let i = 1; i < thresholds.length; i++) {
        const th  = thresholds[i];
        const opt = document.createElement("option");
        opt.value       = th;
        opt.textContent = `Vil ${i + 1}: ${th.toLocaleString()}`;

        if ((savedTarget && th === savedTarget) || (!savedTarget && i === nextSlotIndex)) {
            opt.selected = true;
            hasSelected  = true;
        }
        sel.appendChild(opt);
    }

    if (!hasSelected && sel.options.length > 0) sel.options[0].selected = true;

    if (!savedTarget && sel.value) {
        api.storage.local.set({ [targetCpKey(currentServerUrl)]: parseInt(sel.value, 10) });
        api.runtime.sendMessage({ action: "UPDATE_TARGET" });
    }
}

// =========================================================================
//  CORE SIMULATION
// =========================================================================

/**
 * Main calculation loop (runs every second).
 *
 * Uses a 4th-order Taylor series to extrapolate baseline CP growth,
 * then an event-queue simulation for celebration rewards.
 *
 * Physics model (in per-second units):
 *   CP(t)  = CP₀ + v·t + ½·a·t² + ⅙·j·t³ + ¹⁄₂₄·s·t⁴
 *   v(t)   = v₀  + a·t + ½·j·t² + ⅙·s·t³
 *   a(t)   = a₀  + j·t + ½·s·t²
 *   j(t)   = j₀  + s·t
 */
function calculate() {
    try {
        const now = Date.now();
        const dt  = (now - lastUpdate) / 1000;

        // --- Convert daily rates to per-second ---
        const dailyCp = actualDailyCp > 0
            ? actualDailyCp
            : villages.reduce((sum, v) => sum + v.cpProduction, 0);

        const rates = toPerSecond(dailyCp, autoGrowthRate, autoJerkRate, autoSnapRate);

        // --- Extrapolate baseline CP ---
        let currentSimCp    = storedTotalCp + taylorCP(rates, dt);
        let currentVelocity = rates.v + rates.a * dt + 0.5 * rates.j * dt * dt + (1 / 6) * rates.s * dt * dt * dt;
        let currentAccel    = rates.a + rates.j * dt + 0.5 * rates.s * dt * dt;
        let currentJerk     = rates.j + rates.s * dt;

        const liveRatePerDay = currentVelocity * SECS_PER_DAY;

        // --- Update display ---
        dom["cpDisplay"].textContent       = Math.floor(currentSimCp).toLocaleString();
        dom["totalProdDisplay"].textContent = Math.round(liveRatePerDay).toLocaleString();
        dom["totalProdDisplay"].style.color = "#71d000";

        // --- Build celebration event queue ---
        const smallCap     = CEL_CAPS.small * speed;
        const largeCap     = CEL_CAPS.large * speed;
        const villageCount = Math.max(1, villages.length);
        const eventQueue   = [];

        for (const vi of villages) {
            const type = vi.smallCel ? "small" : vi.largeCel ? "large" : null;
            if (!type) continue;

            const duration = getCelebrationDuration(type, vi.townHall || 1, speed);
            let timeLeft   = vi.timerSeconds > 0 ? vi.timerSeconds - dt : duration;

            // Process celebrations that completed during the elapsed time
            while (timeLeft <= 0) {
                const reward = type === "small"
                    ? Math.min(vi.cpProduction + (autoGrowthRate / SECS_PER_DAY) * dt / villageCount, smallCap)
                    : Math.min(liveRatePerDay, largeCap);
                currentSimCp += reward;
                timeLeft += duration;
            }

            // Queue past celebrations that were running when timer was captured
            if (vi.timerSeconds > 0) {
                let implicitTime = timeLeft - duration;
                while (implicitTime > 0) {
                    eventQueue.push({
                        secondsFromNow: implicitTime, type, duration,
                        baseProd: vi.cpProduction, oneShot: true
                    });
                    implicitTime -= duration;
                }
            }

            // Queue the next (repeating) celebration
            eventQueue.push({
                secondsFromNow: timeLeft, type, duration,
                baseProd: vi.cpProduction, oneShot: false
            });
        }

        // --- Check if already reached ---
        const target = parseInt(dom["targetSlot"].value, 10) || 0;
        if (target > 0 && currentSimCp >= target) {
            dom["timeRemaining"].textContent = "Ready!";
            dom["targetDate"].textContent    = "Right Now";
            calculatedTargetDate = new Date();
            return;
        }

        // --- Event-driven simulation ---
        eventQueue.sort((a, b) => a.secondsFromNow - b.secondsFromNow);

        let simTime    = 0;
        let reached    = false;
        let iterations = 0;

        while (eventQueue.length > 0 && iterations++ < 5000) {
            const event = eventQueue.shift();
            const stepDt = event.secondsFromNow - simTime;
            if (stepDt < 0) { simTime = event.secondsFromNow; continue; }

            // CP gained from passive production during this step
            const passive = taylorStep(currentVelocity, currentAccel, currentJerk, rates.s, stepDt);

            // Check if target is reached during this step (before celebration)
            if (currentSimCp + passive >= target) {
                simTime += solveTime(target - currentSimCp, currentVelocity, currentAccel, currentJerk, rates.s);
                reached = true;
                break;
            }

            // Advance simulation state
            currentSimCp    += passive;
            currentVelocity += currentAccel * stepDt + 0.5 * currentJerk * stepDt * stepDt + (1 / 6) * rates.s * stepDt ** 3;
            currentAccel    += currentJerk * stepDt + 0.5 * rates.s * stepDt * stepDt;
            currentJerk     += rates.s * stepDt;
            simTime          = event.secondsFromNow;

            // Apply celebration reward
            const reward = event.type === "small"
                ? Math.min(event.baseProd + (currentAccel * SECS_PER_DAY) * (simTime / SECS_PER_DAY) / villageCount, smallCap)
                : Math.min(currentVelocity * SECS_PER_DAY, largeCap);
            currentSimCp += reward;

            if (currentSimCp >= target) { reached = true; break; }

            // Re-queue repeating celebrations
            if (!event.oneShot) {
                eventQueue.push({
                    secondsFromNow: simTime + event.duration,
                    type: event.type, duration: event.duration,
                    baseProd: event.baseProd, oneShot: false
                });
                eventQueue.sort((a, b) => a.secondsFromNow - b.secondsFromNow);
            }
        }

        // --- Solve remaining distance after all queued events ---
        if (!reached) {
            const needed = target - currentSimCp;
            if (currentVelocity > 0 || currentAccel > 0) {
                simTime += solveTime(needed, currentVelocity, currentAccel, currentJerk, rates.s);
            } else {
                dom["timeRemaining"].textContent = "Never";
                return;
            }
        }

        // --- Update display ---
        calculatedTargetDate = new Date(now + simTime * 1000);
        dom["targetDate"].textContent = calculatedTargetDate.toLocaleString([], {
            weekday: "short", month: "short", day: "numeric",
            hour: "2-digit", minute: "2-digit"
        });
        dom["timeRemaining"].textContent = formatDuration(simTime);

        updateLastUpdatedLabel();

    } catch (err) {
        console.error("Calculation error:", err);
    }
}

/**
 * Taylor series step: CP gained with current dynamic rates over stepDt.
 * This is the same formula as taylorCP but takes individual rate components
 * (used mid-simulation when rates have been updated).
 */
function taylorStep(vel, acc, jrk, snp, dt) {
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;
    return vel * dt + 0.5 * acc * dt2 + (1 / 6) * jrk * dt3 + (1 / 24) * snp * dt4;
}

// =========================================================================
//  CLIPBOARD COPY
// =========================================================================

function copyTime() {
    if (!calculatedTargetDate) return;
    const diffMs = calculatedTargetDate - new Date();
    if (diffMs <= 0) return;

    const totalSecs = Math.floor(diffMs / 1000);
    navigator.clipboard.writeText(formatHMS(totalSecs));

    const el  = dom["targetDate"];
    const old = el.textContent;
    el.textContent = "Copied!";
    el.style.color = "#71d000";
    setTimeout(() => { el.textContent = old; el.style.color = ""; }, 1000);
}
