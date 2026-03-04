/**
 * Travian Rank Tracker — Popup UI (v5.0)
 *
 * This file drives the extension popup: the "Current" tab (live stats) and
 * the "History" tab (interactive graph).
 *
 * v5.0 changes:
 *   - Replaced duplicated fetch logic with shared `fetchAllEndpoints()`.
 *   - Surfacing background-fetch diagnostic status (e.g. "session expired").
 *   - Extracted repeated patterns into small helpers.
 *   - Added JSDoc comments throughout.
 */

/* ═══════════════════════════════════════════════════════════════════════════
   §0  MODULE STATE
   ═══════════════════════════════════════════════════════════════════════ */

/** Whether the graph should display hourly velocity instead of absolute values. */
let isVelocityMode = false;

/** Snapshot from the previous popup session — used for "since last opened" delta column. */
let lastOpenedData = null;

/** Cross-browser API namespace. */
const api = (typeof browser !== 'undefined') ? browser : chrome;

/* ═══════════════════════════════════════════════════════════════════════════
   §1  ENTRY POINT
   ═══════════════════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', async () => {
    setupTabs();

    // Firefox import workaround: if opened as a tab with ?action=import, auto-click file input
    if (new URLSearchParams(window.location.search).get('action') === 'import') {
        setTimeout(() => document.getElementById('file-input')?.click(), 500);
    }

    // Pin-to-page overlay button
    document.getElementById('pin-btn')?.addEventListener('click', async () => {
        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        if (tabs[0]?.id) {
            try {
                await api.tabs.sendMessage(tabs[0].id, { action: 'TOGGLE_OVERLAY' });
                window.close();
            } catch (_) {}
        }
    });

    // ── Load persisted preferences ──
    const storageRes = await api.storage.local.get([
        'serverUrl', 'serverUrls', 'velocityMode', 'appZoom',
    ]);
    let serverOrigin = storageRes.serverUrl;

    initZoomControls(storageRes.appZoom);

    if (storageRes.velocityMode !== undefined) {
        isVelocityMode = storageRes.velocityMode;
        updateVelocityButtonUI();
    }

    // ── Detect active Travian tab ──
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    let isTravianTab = false;

    if (tab?.url && (tab.url.includes('travian.') || tab.url.includes('travian-'))) {
        try {
            const urlObj = new URL(tab.url);
            if (!urlObj.host.startsWith('forum') && !urlObj.host.startsWith('lobby')) {
                serverOrigin = urlObj.origin;
                const knownServers = storageRes.serverUrls
                    || (storageRes.serverUrl ? [storageRes.serverUrl] : []);
                if (!knownServers.includes(serverOrigin)) knownServers.push(serverOrigin);
                await api.storage.local.set({ serverUrl: serverOrigin, serverUrls: knownServers });
                isTravianTab = true;
            }
        } catch (_) {}
    }

    // ── Kick off data loading ──
    if (!serverOrigin) {
        document.querySelectorAll('.loading').forEach(
            el => (el.innerText = 'Please open Travian once to set up the tracker.'),
        );
        return;
    }

    const storageKey = `history_${serverOrigin}`;
    const lastOpenedKey = `lastOpened_${serverOrigin}`;
    const loRes = await api.storage.local.get([lastOpenedKey]);
    lastOpenedData = loRes[lastOpenedKey] || null;
    setUpdateStatus('(Updating...)');

    // Show cached data immediately
    await loadFromStorage(storageKey, serverOrigin);

    // If History tab is already visible, render graph
    if (document.getElementById('view-hist')?.style.display !== 'none') {
        loadGraph('all', storageKey);
    }

    // Fresh fetch
    if (isTravianTab && tab.url.includes('/statistics')) {
        await scrapeActiveScreen(tab.id, serverOrigin, storageKey);
    } else {
        await fetchAndRender(serverOrigin, storageKey);
    }

    // ── Backup / Restore ──
    initBackupRestore();

    // ── Velocity toggle ──
    initVelocityToggle(serverOrigin);
});

/* ═══════════════════════════════════════════════════════════════════════════
   §2  ZOOM CONTROLS
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Wire up Ctrl+Scroll and Ctrl+/- for popup-level zoom, persisted to storage.
 */
function initZoomControls(savedZoom) {
    if (savedZoom) document.body.style.zoom = savedZoom;

    const setAppZoom = async (newZoom) => {
        newZoom = Math.max(0.5, Math.min(Math.round(newZoom * 10) / 10, 2.0));
        document.body.style.zoom = newZoom;
        await api.storage.local.set({ appZoom: newZoom });
    };

    window.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const current = parseFloat(document.body.style.zoom) || 1.0;
        setAppZoom(e.deltaY < 0 ? current + 0.1 : current - 0.1);
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
        if (!e.ctrlKey) return;
        const current = parseFloat(document.body.style.zoom) || 1.0;
        if (e.key === '=' || e.key === '+') { e.preventDefault(); setAppZoom(current + 0.1); }
        else if (e.key === '-')             { e.preventDefault(); setAppZoom(current - 0.1); }
        else if (e.key === '0')             { e.preventDefault(); setAppZoom(1.0); }
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §3  DATA FETCHING
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Update the small status text next to the header buttons.
 */
function setUpdateStatus(text) {
    const el = document.getElementById('last-update');
    if (el) el.innerText = text;
}

/**
 * Fetch data using the shared `fetchAllEndpoints()` and render the UI.
 * This replaces the old duplicated `fetchData()` function.
 */
async function fetchAndRender(serverOrigin, storageKey) {
    const { data, status } = await fetchAllEndpoints(serverOrigin, api, storageKey, {
        saveToHistory: false,
    });

    if (status === 'logged_out') {
        document.getElementById('stats-list').innerHTML =
            '<div class="error">Session expired — please log in to Travian</div>';
        return;
    }
    if (status === 'fetch_error' || !data) {
        document.getElementById('stats-list').innerHTML =
            '<div class="error">Could not connect to server</div>';
        return;
    }

    const res = await api.storage.local.get([storageKey]);
    renderUI(data, res[storageKey] || []);
    await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: data });
    await initDeltaToggles();
}

/**
 * When the popup opens on a /statistics page, scrape the DOM directly from
 * the active tab instead of making separate HTTP requests.
 */
async function scrapeActiveScreen(tabId, serverOrigin, storageKey) {
    const latestKey = `latest_${serverOrigin}`;
    try {
        const result = await api.scripting.executeScript({
            target: { tabId },
            func: () => document.documentElement.outerHTML,
        });

        if (!result?.[0]) throw new Error('Empty script result');

        let mergedData = await processHtmlData(
            result[0].result, api, serverOrigin, storageKey, /* returnOnly */ true,
        );

        // Fill in Top 10 if not found in the DOM
        if (!mergedData.top10 || mergedData.top10.length === 0) {
            const top10Data = await fetchTop10(serverOrigin);
            if (top10Data.top10.length > 0) mergedData.top10 = top10Data.top10;
            mergeFields(mergedData, top10Data, WEEKLY_KEYS);
        }

        await api.storage.local.set({ [latestKey]: mergedData });

        const res = await api.storage.local.get([storageKey]);
        renderUI(mergedData, res[storageKey] || []);
        await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: mergedData });
        await initDeltaToggles();

    } catch (_) {
        // Fallback to network fetch if scripting fails
        await fetchAndRender(serverOrigin, storageKey);
    }
}

/**
 * Load the most recent snapshot from storage and render immediately (no network).
 * Also performs one-time dedup cleanup on the history array.
 */
async function loadFromStorage(storageKey, serverOrigin) {
    if (!storageKey) return;

    const latestKey = `latest_${serverOrigin}`;
    const res = await api.storage.local.get([storageKey, latestKey]);
    let hist = res[storageKey] || [];

    // ── One-pass dedup: keep one entry per 30-min bucket ──
    if (hist.length > 0) {
        const seenBuckets = new Set();
        const cleaned = [];
        let changed = false;

        // Iterate newest→oldest so the latest entry per bucket wins
        for (let i = hist.length - 1; i >= 0; i--) {
            const pt = hist[i];
            if (!pt?.timestamp) continue;

            const d = new Date(pt.timestamp);
            const bucket = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}-${Math.floor(d.getMinutes() / 30)}`;

            if (!seenBuckets.has(bucket)) {
                seenBuckets.add(bucket);
                cleaned.unshift(pt);
            } else {
                changed = true;
            }
        }

        if (changed) {
            hist = cleaned;
            await api.storage.local.set({ [storageKey]: hist });
        }
    }

    const data = res[latestKey] || (hist.length > 0 ? hist[hist.length - 1] : { top10: [] });
    if (data.timestamp) {
        renderUI(data, hist);
        await initDeltaToggles();
    }
}

/**
 * Wire the ▾ Δ toggle buttons in the Current tab.
 * Reads persisted state from storage; collapses delta rows by default.
 * Must be called after renderUI has populated the DOM.
 */
async function initDeltaToggles() {
    const res     = await api.storage.local.get(['deltasExpanded']);
    const expanded = res.deltasExpanded || { top10: false, general: false };

    const applyState = (section, isExpanded) => {
        const btn  = document.getElementById(`toggle-${section}`);
        const list = section === 'top10'
            ? document.getElementById('top10-list')
            : document.getElementById('stats-list');
        if (!btn || !list) return;

        list.querySelectorAll('.delta-row').forEach(row =>
            row.classList.toggle('hidden', !isExpanded)
        );
        btn.classList.toggle('active', isExpanded);
        btn.textContent = isExpanded ? '▴ Δ' : '▾ Δ';
    };

    applyState('top10',   expanded.top10);
    applyState('general', expanded.general);

    ['top10', 'general'].forEach(section => {
        document.getElementById(`toggle-${section}`)?.addEventListener('click', async () => {
            const r       = await api.storage.local.get(['deltasExpanded']);
            const current = r.deltasExpanded || { top10: false, general: false };
            current[section] = !current[section];
            await api.storage.local.set({ deltasExpanded: current });
            applyState(section, current[section]);
        });
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §4  CURRENT-TAB RENDERING
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Find the history entry closest to `targetTime`.
 */
function getHistoryPoint(history, targetTime) {
    if (!history?.length) return null;
    let closest = null;
    let minDiff = Infinity;
    for (const item of history) {
        const diff = Math.abs(item.timestamp - targetTime);
        if (diff < minDiff) { minDiff = diff; closest = item; }
    }
    return closest;
}

/**
 * Render the "Current" tab with live stats and delta comparisons.
 */
function renderUI(data, history) {
    if (!data) return;

    const now = Date.now();

    // Rolling time offsets for General Rankings
    const offsets = {
        h1:   now - 1  * 60 * 60 * 1000,
        h3:   now - 3  * 60 * 60 * 1000,
        day:  now - 24 * 60 * 60 * 1000,
        week: now - 7  * 24 * 60 * 60 * 1000,
    };

    // Pinned reset boundaries for Top 10 (midnight today / Monday midnight)
    const todayMidnight = new Date(now);
    todayMidnight.setHours(0, 0, 0, 0);

    const mondayMidnight = new Date(now);
    const dayOfWeek = mondayMidnight.getDay(); // 0=Sun
    mondayMidnight.setDate(mondayMidnight.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1));
    mondayMidnight.setHours(0, 0, 0, 0);

    const resetTime = mondayMidnight.getTime();
    const lastBeforeReset = history.slice().reverse().find(h => h.timestamp < resetTime);

    // History reference points
    const h1  = getHistoryPoint(history, offsets.h1);
    const h3  = getHistoryPoint(history, offsets.h3);
    const hD  = getHistoryPoint(history, offsets.day);
    const hW  = getHistoryPoint(history, offsets.week);

    // ── Diff row builder ──

    const getTop10Val = (histObj, label) => {
        if (!histObj?.top10) return null;
        const item = histObj.top10.find(i => i.label === label);
        return item ? cleanSmartNum(item.val) : null;
    };

    /**
     * Build the small delta-row HTML for a single stat.
     *
     * @param {number} currRank   - Current rank value.
     * @param {number} currVal    - Current absolute value (may be null).
     * @param {string} keyRank    - Property name for rank in history objects.
     * @param {string} keyVal     - Property name for value in history objects.
     * @param {boolean} isTop10   - Whether this stat comes from the Top-10 section.
     * @param {string}  label     - Top-10 label for cross-referencing.
     */
    const getDiffRow = (currRank, currVal, keyRank, keyVal, isTop10 = false, label = '') => {
        const getOld = (histObj) => {
            if (!histObj) return { r: null, v: null, crossedReset: false };
            if (isTop10) {
                if (!histObj.top10) return { r: null, v: null, crossedReset: false };
                const item = histObj.top10.find(i => i.label === label);
                return {
                    r: item?.rank ?? null,
                    v: item ? cleanSmartNum(item.val) : null,
                    crossedReset: !!(histObj.timestamp && histObj.timestamp < resetTime),
                };
            }
            return { r: histObj[keyRank], v: histObj[keyVal], crossedReset: false };
        };

        const refs = [
            { tag: 'Opened', obj: getOld(lastOpenedData), prominent: true },
            { tag: '1h',     obj: getOld(h1) },
            { tag: '3h',     obj: getOld(h3) },
            { tag: 'D',      obj: getOld(hD) },
            { tag: 'W',      obj: getOld(hW) },
        ];

        const fmt = (curr, oldObj, isRank) => {
            const oldVal = isRank ? oldObj.r : oldObj.v;
            if (curr == null || oldVal == null) return '<span class="delta-null">—</span>';

            let diff;
            if (isTop10 && oldObj.crossedReset && !isRank) {
                const peakVal = getTop10Val(lastBeforeReset, label);
                if (peakVal != null && oldVal != null) {
                    diff = (peakVal - oldVal) + curr;
                } else {
                    return '<span class="delta-null">—</span>';
                }
            } else {
                diff = curr - oldVal;
            }

            if (diff === 0) return '<span class="delta-zero">=</span>';
            const positive = isRank ? diff < 0 : diff > 0;
            const cls = positive ? 'delta-pos' : 'delta-neg';
            return `<span class="${cls}">${diff > 0 ? '+' : ''}${diff.toLocaleString()}</span>`;
        };

        const fmtRef = ({ tag, obj, prominent }) => {
            const labelCls = prominent ? 'delta-opened' : '';
            return `<span class="${labelCls}">${tag}</span> ${fmt(currRank, obj, true)}`;
        };
        const rankParts = refs.map(fmtRef).join(' ');

        let valParts = '';
        if (currVal != null) {
            const fmtValRef = ({ tag, obj, prominent }) => {
                const labelCls = prominent ? 'delta-opened' : '';
                return `<span class="${labelCls}">${tag}</span> ${fmt(currVal, obj, false)}`;
            };
            valParts = ' &nbsp;|&nbsp; Val: ' + refs.map(fmtValRef).join(' ');
        }

        return `<div class="delta-row hidden">Rk: ${rankParts}${valParts}</div>`;
    };

    // ── Top 10 section ──

    const displayTop10 = data.top10 || [];
    let topHtml = '';

    if (displayTop10.length > 0) {
        for (const item of displayTop10) {
            const valClean = cleanSmartNum(item.val);
            const valDisp  = item.val ? item.val.toLocaleString() : '0';
            topHtml += `
                <div class="stat-entry">
                    <div class="stat-row">
                        <span class="label">${item.label}</span>
                        <span>
                            <span class="rank-high">#${item.rank}</span>
                            <span class="stat-val-sub">(${valDisp})</span>
                        </span>
                    </div>
                    ${getDiffRow(item.rank, valClean, null, null, true, item.label)}
                </div>
                <div class="stat-divider"></div>`;
        }
    } else {
        topHtml = '<div class="loading">No Top 10 Data</div>';
    }
    document.getElementById('top10-list').innerHTML = topHtml;

    // ── General Rankings section ──

    let genHtml = '';
    const addGen = (label, rank, points, keyRank, keyPoints) => {
        const cls     = rank && rank <= 100 ? 'rank-mid' : 'val';
        const valDisp = points
            ? `<span class="stat-val-sub">(${points.toLocaleString()})</span>`
            : '';
        genHtml += `
            <div class="stat-entry">
                <div class="stat-row">
                    <span class="label">${label}</span>
                    <span><span class="${cls}">#${rank || '-'}</span>${valDisp}</span>
                </div>
                ${getDiffRow(rank, points, keyRank, keyPoints)}
            </div>
            <div class="stat-divider"></div>`;
    };

    addGen('Population',          data.rankPop,       data.valPop,       'rankPop',       'valPop');
    addGen('Prod / Day',          data.rankProd,      data.valProd,      'rankProd',      'valProd');
    addGen('Prod So Far',         data.rankProdSoFar, data.valProdSoFar, 'rankProdSoFar', 'valProdSoFar');
    addGen('Offensive Strength',  data.rankOff,       data.pointsOff,    'rankOff',       'pointsOff');
    addGen('Defensive Strength',  data.rankDef,       data.pointsDef,    'rankDef',       'pointsDef');
    addGen('CP / Day',            data.rankCp,        data.cpProd,       'rankCp',        'cpProd');
    addGen('CP So Far',           data.rankCpSoFar,   data.valCpSoFar,   'rankCpSoFar',   'valCpSoFar');

    document.getElementById('stats-list').innerHTML = genHtml;

    if (data.timestamp) {
        setUpdateStatus(`Updated: ${new Date(data.timestamp).toLocaleTimeString()}`);
    }
}

/* ═══════════════════════════════════════════════════════════════════════════
   §5  TAB NAVIGATION
   ═══════════════════════════════════════════════════════════════════════ */

function setupTabs() {
    const tabCurr = document.getElementById('tab-curr');
    const tabHist = document.getElementById('tab-hist');
    const viewCurr = document.getElementById('view-curr');
    const viewHist = document.getElementById('view-hist');

    // ── Current tab ──
    tabCurr.onclick = async () => {
        tabCurr.classList.add('active');
        tabHist.classList.remove('active');
        viewCurr.style.display = 'block';
        viewHist.style.display = 'none';

        setUpdateStatus('(Updating...)');

        const prefs = await api.storage.local.get(['serverUrl']);
        if (!prefs.serverUrl) return;

        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        const tab = tabs[0];
        const storageKey = `history_${prefs.serverUrl}`;

        if (tab?.url?.includes('/statistics') && tab.url.includes(new URL(prefs.serverUrl).host)) {
            await scrapeActiveScreen(tab.id, prefs.serverUrl, storageKey);
        } else {
            await fetchAndRender(prefs.serverUrl, storageKey);
        }
    };

    // ── History tab ──
    tabHist.onclick = async () => {
        tabHist.classList.add('active');
        tabCurr.classList.remove('active');
        viewCurr.style.display = 'none';
        viewHist.style.display = 'block';

        const prefs = await api.storage.local.get(['serverUrl', 'graphFilter']);
        const filter = prefs.graphFilter || 'all';

        // Sync active state on filter buttons
        document.querySelectorAll('.c-btn').forEach(btn => {
            if (btn.dataset.f === filter) btn.classList.add('active');
            else if (!['btn-velocity', 'btn-zoom-reset'].includes(btn.id)) btn.classList.remove('active');
        });

        if (prefs.serverUrl) loadGraph(filter, `history_${prefs.serverUrl}`);
    };

    // ── Filter buttons (Raw Data / Daily Peaks) ──
    document.querySelectorAll('.c-btn').forEach(btn => {
        btn.onclick = async () => {
            if (['btn-backup', 'btn-restore', 'btn-velocity', 'btn-zoom-reset'].includes(btn.id)) return;

            const filter = btn.dataset.f;
            await api.storage.local.set({ graphFilter: filter });

            document.querySelectorAll('.c-btn').forEach(b => {
                if (!['btn-backup', 'btn-restore', 'btn-velocity', 'btn-zoom-reset'].includes(b.id)) {
                    b.classList.remove('active');
                }
            });
            btn.classList.add('active');

            const prefs = await api.storage.local.get(['serverUrl']);
            if (prefs.serverUrl) loadGraph(filter, `history_${prefs.serverUrl}`);
        };
    });

    // ── Zoom Reset ──
    const zoomReset = document.getElementById('btn-zoom-reset');
    if (zoomReset) {
        zoomReset.onclick = async () => {
            if (!window.myChart) return;
            window.myChart.options.scales.x.min = undefined;
            window.myChart.options.scales.x.max = undefined;
            window.myChart.update();
            zoomReset.style.display = 'none';
            await api.storage.local.remove('graphZoom');
        };
    }
}

/* ═══════════════════════════════════════════════════════════════════════════
   §6  BACKUP & RESTORE
   ═══════════════════════════════════════════════════════════════════════ */

function initBackupRestore() {
    document.getElementById('btn-backup')?.addEventListener('click', async () => {
        try {
            const allData = await api.storage.local.get(null);
            const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = Object.assign(document.createElement('a'), {
                href: url,
                download: `travian_tracker_backup_${new Date().toISOString().slice(0, 10)}.json`,
            });
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch (e) {
            console.error('Backup failed:', e.message);
        }
    });

    document.getElementById('btn-restore')?.addEventListener('click', () => {
        api.tabs.getCurrent((currentTab) => {
            if (currentTab) {
                document.getElementById('file-input').click();
            } else {
                api.tabs.create({ url: api.runtime.getURL('popup.html?action=import') });
            }
        });
    });

    document.getElementById('file-input')?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        setUpdateStatus('(Restoring data...)');

        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const data = JSON.parse(ev.target.result);

                // Auto-detect serverUrl from history keys if missing
                if (!data.serverUrl) {
                    const historyKey = Object.keys(data).find(k => k.startsWith('history_'));
                    if (historyKey) data.serverUrl = historyKey.replace('history_', '');
                }

                await api.storage.local.clear();
                await api.storage.local.set(data);
                setUpdateStatus('✅ Data Restored!');
                setTimeout(() => (window.location.href = 'popup.html'), 800);
            } catch (err) {
                setUpdateStatus('Error: Invalid File');
                console.error('Restore failed:', err);
            } finally {
                e.target.value = '';
            }
        };
        reader.readAsText(file);
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §7  VELOCITY MODE
   ═══════════════════════════════════════════════════════════════════════ */

function updateVelocityButtonUI() {
    const btn = document.getElementById('btn-velocity');
    if (!btn) return;
    btn.innerText    = isVelocityMode ? 'Avg / Hr' : 'Actual';
    btn.style.background    = isVelocityMode ? '#ffad46' : '#5bc0de';
    btn.style.borderColor   = isVelocityMode ? '#ffad46' : '#5bc0de';
}

function initVelocityToggle(serverOrigin) {
    const btn = document.getElementById('btn-velocity');
    if (!btn) return;

    btn.addEventListener('click', async () => {
        isVelocityMode = !isVelocityMode;
        await api.storage.local.set({ velocityMode: isVelocityMode });
        updateVelocityButtonUI();

        const prefs = await api.storage.local.get(['serverUrl', 'graphFilter']);
        const url = prefs.serverUrl || serverOrigin;
        if (url) loadGraph(prefs.graphFilter || 'all', `history_${url}`);
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §8  GRAPH — COMPARE BOX
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Render the drag-selection comparison overlay that shows deltas between
 * two points on the graph.
 */
function updateCompareBox(chart, startIdx, endIdx, timestamps) {
    const box = document.getElementById('compare-box');

    if (startIdx === null || endIdx === null || startIdx === endIdx) {
        box.style.opacity = '0';
        setTimeout(() => { if (box.style.opacity === '0') box.style.display = 'none'; }, 200);
        return;
    }

    box.style.display = 'block';
    setTimeout(() => (box.style.opacity = '1'), 10);

    const i1 = Math.min(startIdx, endIdx);
    const i2 = Math.max(startIdx, endIdx);

    const timeDiffHours = (timestamps?.[i1] && timestamps?.[i2])
        ? Math.abs(timestamps[i2] - timestamps[i1]) / (3_600_000)
        : 0;

    const labels = chart.data.labels;
    let html = `
        <div style="margin-bottom:10px; border-bottom:1px solid #444; padding-bottom:8px; font-size:12px; color:#eee; display:flex; justify-content:space-between; align-items:center;">
            <div><strong>${labels[i1]}</strong> <span style="color:#5bc0de; margin:0 6px;">&#8594;</span> <strong>${labels[i2]}</strong></div>
            ${timeDiffHours > 0 && !isVelocityMode
                ? `<div style="font-size:10px; color:#aaa; background:#333; padding:2px 6px; border-radius:4px;">&#9202; ${Math.round(timeDiffHours * 10) / 10}h</div>`
                : ''}
        </div>`;

    let hasData = false;
    chart.data.datasets.forEach((ds, dsIndex) => {
        if (!chart.isDatasetVisible(dsIndex)) return;
        const val1 = ds.data[i1];
        const val2 = ds.data[i2];
        if (val1 == null || val2 == null) return;

        const diff = val2 - val1;
        if (diff === 0) return;

        hasData = true;
        const isRank = ds.yAxisID === 'y';
        const color = (diff > 0)
            ? (isRank ? '#d9534f' : '#71d000')
            : (isRank ? '#71d000' : '#d9534f');
        const sign = diff > 0 ? '+' : '';

        let displayValue = `${sign}${diff.toLocaleString()}`;
        if (!isVelocityMode && timeDiffHours > 0) {
            const hourly = Math.round((diff / timeDiffHours) * 10) / 10;
            displayValue += ` <span style="color:#888; font-size:10px; margin-left:4px;">(${sign}${hourly.toLocaleString()}/h)</span>`;
        } else if (isVelocityMode) {
            displayValue += ` <span style="color:#888; font-size:10px; margin-left:4px;">/h</span>`;
        }

        html += `
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-bottom:6px;">
                <div style="display:flex; align-items:center;">
                    <span style="width:8px; height:8px; border-radius:50%; background-color:${ds.borderColor}; margin-right:6px;"></span>
                    <span style="color:#bbb;">${ds.label}</span>
                </div>
                <span style="color:${color}; font-weight:600;">${displayValue}</span>
            </div>`;
    });

    if (!hasData) {
        html += '<div style="font-size:11px; color:#777; text-align:center; padding:10px 0;">No changes in visible stats.</div>';
    }

    box.innerHTML = html;
    Object.assign(box.style, {
        transition: 'opacity 0.2s ease-in-out',
        background: 'rgba(24, 24, 24, 0.95)',
        border: '1px solid #444',
        boxShadow: '0 8px 16px rgba(0,0,0,0.6)',
        borderRadius: '8px',
        padding: '12px',
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §9  GRAPH — MAIN RENDER
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * Dataset configuration for the chart.  Centralised here so the chart
 * builder doesn't become an unreadable wall of objects.
 */
const DATASETS_CONFIG = [
    { key: 'pointsOff', label: 'Offensive Strength',    color: '#ff8888', dash: [2,2], axis: 'y1', defHidden: true,  ceil: true },
    { key: 'pointsDef', label: 'Defensive Strength',    color: '#88ff88', dash: [2,2], axis: 'y1', defHidden: true,  ceil: true },
    { key: 'rankPvp',   label: 'Attacker of the week',  color: '#d9534f', dash: null,  axis: 'y',  defHidden: false },
    { key: 'rankDefTop',label: 'Defenders of the week', color: '#71d000', dash: null,  axis: 'y',  defHidden: false },
    { key: 'valRob',    label: 'Res Raided This Week',  color: '#5bc0de', dash: [5,5], axis: 'y1', defHidden: false },
    { key: 'rankRob',   label: 'Robbers of the week',   color: '#337ab7', dash: null,  axis: 'y',  defHidden: true },
    { key: 'valPve',    label: 'Animals Killed',         color: '#f0ad4e', dash: [5,5], axis: 'y1', defHidden: true },
    { key: 'rankPve',   label: 'PvE of the week',       color: '#f0ad4e', dash: null,  axis: 'y',  defHidden: false },
    { key: 'rankPop',   label: 'Pop Rank',              color: '#bbb',    dash: null,  axis: 'y',  defHidden: false },
    { key: 'valPop',    label: 'Population',             color: '#eeeeee', dash: [2,2], axis: 'y1', defHidden: true },
    { key: 'rankProd',      label: 'Prod/Day Rank',       color: '#e6b800', dash: null,  axis: 'y',  defHidden: true },
    { key: 'valProd',       label: 'Production per Hour', color: '#00e6e6', dash: [2,2], axis: 'y1', defHidden: false },
    { key: 'rankProdSoFar', label: 'Prod So Far Rank',   color: '#b38600', dash: null,  axis: 'y',  defHidden: true },
    { key: 'valProdSoFar',  label: 'Total Production',   color: '#00b3b3', dash: [4,2], axis: 'y1', defHidden: false },
    { key: 'rankCp',        label: 'CP/Day Rank',         color: '#9333ea', dash: null,  axis: 'y',  defHidden: true },
    { key: 'cpProd',        label: 'CP per Day',           color: '#4ade80', dash: [2,2], axis: 'y1', defHidden: true },
    { key: 'rankCpSoFar',   label: 'CP So Far Rank',      color: '#6b21a8', dash: null,  axis: 'y',  defHidden: true },
    { key: 'valCpSoFar',    label: 'Total CP',             color: '#22c55e', dash: [4,2], axis: 'y1', defHidden: true },
];

/**
 * Load history from storage, process it, and render the Chart.js graph.
 */
async function loadGraph(filter, storageKey) {
    if (!storageKey) return;

    const res = await api.storage.local.get([storageKey, 'graphPrefs', 'graphZoom']);
    let hist = res[storageKey] || [];
    const prefs = res.graphPrefs || {};
    const savedZoom = res.graphZoom || {};
    const isHidden = (label, defaultHidden) =>
        prefs[label] !== undefined ? prefs[label] : defaultHidden;

    // Reset compare box
    const box = document.getElementById('compare-box');
    if (box) box.style.display = 'none';

    const resetZoomBtn = document.getElementById('btn-zoom-reset');
    if (resetZoomBtn) {
        resetZoomBtn.style.display =
            (savedZoom.min !== undefined || savedZoom.max !== undefined) ? 'inline-block' : 'none';
    }

    if (!hist.length) return;

    // Sanitise stale data
    hist = hist.map(item => {
        if (item.valRob > 100_000_000_000) item.valRob = null;
        if (item.valRes && !item.valRob) item.valRob = item.valRes;
        return item;
    });

    // ── Aggregate / interpolate ──
    let data;
    if (filter === 'daily') {
        data = aggregateDaily(hist);
    } else {
        data = interpolateGaps(hist);
    }

    // ── Velocity transform ──
    if (isVelocityMode) {
        data = data.map((point, i, arr) => {
            if (i === 0) return { timestamp: point.timestamp };
            const prev = arr[i - 1];
            const hoursDiff = (point.timestamp - prev.timestamp) / 3_600_000;
            const delta = { timestamp: point.timestamp };

            for (const key of Object.keys(point)) {
                if (typeof point[key] !== 'number' || key === 'timestamp') continue;
                if (prev[key] != null && point[key] != null && hoursDiff > 0) {
                    delta[key] = Math.round(((point[key] - prev[key]) / hoursDiff) * 10) / 10;
                } else {
                    delta[key] = null;
                }
            }
            return delta;
        });
    }

    // ── Refresh canvas (prevents stale wheel listeners) ──
    let canvas = document.getElementById('rankChart');
    const newCanvas = canvas.cloneNode(true);
    canvas.parentNode.replaceChild(newCanvas, canvas);
    canvas = newCanvas;
    const ctx = canvas.getContext('2d');

    if (window.myChart) window.myChart.destroy();
    Chart.defaults.color = '#888';
    Chart.defaults.borderColor = '#444';

    // ── Drag-compare plugin ──
    let dragStartIdx = null;
    let dragEndIdx = null;
    let isChartDragging = false;
    const timestamps = data.map(x => x.timestamp);

    const dragComparePlugin = {
        id: 'dragCompare',
        beforeEvent(chart, args) {
            const { type, x, y } = args.event;
            if (!['mousedown', 'mousemove', 'mouseup', 'mouseout'].includes(type)) return;

            const { top, bottom, left, right } = chart.chartArea;
            if (type === 'mousedown' && (y < top || y > bottom)) return;

            const boundedX = Math.max(left, Math.min(right, x));
            const xAxis = chart.scales.x;
            let idx = Math.round(xAxis.getValueForPixel(boundedX));
            idx = Math.max(0, Math.min(idx, chart.data.labels.length - 1));

            if (type === 'mousedown') {
                isChartDragging = true;
                dragStartIdx = dragEndIdx = idx;
                updateCompareBox(chart, dragStartIdx, dragEndIdx, timestamps);
                args.changed = true;
            } else if (type === 'mousemove' && isChartDragging && dragEndIdx !== idx) {
                dragEndIdx = idx;
                updateCompareBox(chart, dragStartIdx, dragEndIdx, timestamps);
                args.changed = true;
            } else if ((type === 'mouseup' || type === 'mouseout') && isChartDragging) {
                isChartDragging = false;
                if (dragStartIdx === dragEndIdx) {
                    dragStartIdx = dragEndIdx = null;
                    updateCompareBox(chart, null, null, timestamps);
                }
                args.changed = true;
            }
        },
        beforeDraw(chart) {
            if (dragStartIdx == null || dragEndIdx == null || dragStartIdx === dragEndIdx) return;
            const ctx2 = chart.ctx;
            const xAxis = chart.scales.x;
            const startX = xAxis.getPixelForValue(dragStartIdx);
            const endX = xAxis.getPixelForValue(dragEndIdx);
            const l = Math.min(startX, endX);
            const r = Math.max(startX, endX);

            ctx2.save();
            ctx2.fillStyle = 'rgba(91, 192, 222, 0.15)';
            ctx2.fillRect(l, chart.chartArea.top, r - l, chart.chartArea.bottom - chart.chartArea.top);
            ctx2.beginPath();
            ctx2.strokeStyle = 'rgba(91, 192, 222, 0.8)';
            ctx2.lineWidth = 1;
            ctx2.moveTo(l, chart.chartArea.top);  ctx2.lineTo(l, chart.chartArea.bottom);
            ctx2.moveTo(r, chart.chartArea.top);  ctx2.lineTo(r, chart.chartArea.bottom);
            ctx2.stroke();
            ctx2.restore();
        },
    };

    // ── Build datasets from config ──
    const valOrNull = (v) => v ?? null;
    const ceilOrNull = (v) => v != null ? Math.ceil(v) : null;

    const datasets = DATASETS_CONFIG.map(cfg => ({
        label: cfg.label,
        data: data.map(x => cfg.ceil ? ceilOrNull(x[cfg.key]) : valOrNull(x[cfg.key])),
        borderColor: cfg.color,
        borderDash: cfg.dash || [],
        yAxisID: cfg.axis,
        hidden: isHidden(cfg.label, cfg.defHidden),
        spanGaps: true,
    }));

    // ── Labels ──
    const labels = data.map(x => {
        const d = new Date(x.timestamp);
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        if (filter === 'daily') return `${dd}/${mm}`;
        const hh = String(d.getHours()).padStart(2, '0');
        const mn = String(d.getMinutes()).padStart(2, '0');
        return `${dd}/${mm} ${hh}:${mn}`;
    });

    // ── Create chart ──
    window.myChart = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
        options: {
            events: ['mousemove', 'mouseout', 'click', 'touchstart', 'touchmove', 'mousedown', 'mouseup'],
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label(context) {
                            let lbl = context.dataset.label || '';
                            if (lbl) lbl += ': ';
                            if (context.parsed.y !== null) lbl += context.parsed.y.toLocaleString();

                            if (!isVelocityMode && context.dataIndex > 0) {
                                const curr = context.raw;
                                let prev = null;
                                for (let i = context.dataIndex - 1; i >= 0; i--) {
                                    if (context.dataset.data[i] != null) { prev = context.dataset.data[i]; break; }
                                }
                                if (prev != null && curr != null) {
                                    const d = curr - prev;
                                    if (d !== 0) lbl += ` (${d > 0 ? '+' : ''}${d.toLocaleString()})`;
                                }
                            }
                            return lbl;
                        },
                    },
                },
            },
            scales: {
                y: {
                    reverse: !isVelocityMode,
                    grid: { color: '#333' },
                    title: { display: true, text: isVelocityMode ? 'Avg Rank Change / Hr' : 'Rank #' },
                    position: 'left',
                },
                y1: {
                    reverse: false,
                    position: 'right',
                    grid: { drawOnChartArea: false },
                    title: { display: true, text: isVelocityMode ? 'Avg Value Growth / Hr' : 'Value' },
                    ticks: {
                        callback(v) {
                            const val = Math.abs(Number(v));
                            const sign = Number(v) < 0 ? '-' : '';
                            if (val >= 1e9) return sign + parseFloat((val / 1e9).toFixed(2)) + 'B';
                            if (val >= 1e6) return sign + parseFloat((val / 1e6).toFixed(2)) + 'M';
                            if (val >= 1e3) return sign + parseFloat((val / 1e3).toFixed(0)) + 'k';
                            return sign + val;
                        },
                    },
                },
                x: {
                    min: savedZoom.min,
                    max: savedZoom.max,
                    ticks: { maxTicksLimit: 8, maxRotation: 0, minRotation: 0, autoSkipPadding: 20, color: '#999' },
                    grid: { color: '#333' },
                },
            },
            elements: { point: { radius: 0, hoverRadius: 6 } },
        },
        plugins: [dragComparePlugin],
    });

    // ── Scroll zoom & pan ──
    initChartZoom(canvas, timestamps);

    // ── Legend & groups ──
    initCustomLegend(window.myChart);
    initGroupManager(window.myChart);
}

/* ═══════════════════════════════════════════════════════════════════════════
   §10  GRAPH — DATA TRANSFORMS
   ═══════════════════════════════════════════════════════════════════════ */

/** Value keys where the daily peak is the maximum. */
const VALUE_KEYS = ['pointsOff', 'pointsDef', 'valRob', 'valPve', 'valPop', 'valProd', 'cpProd', 'valProdSoFar', 'valCpSoFar'];
/** Rank keys where the daily peak is the minimum (rank 1 > rank 10). */
const RANK_KEYS = ['rankPvp', 'rankDefTop', 'rankRob', 'rankPve', 'rankPop', 'rankProd', 'rankCp', 'rankProdSoFar', 'rankCpSoFar'];

/**
 * Collapse raw history into one data-point per day, keeping the best
 * rank (min) and the highest value (max) for each field.
 */
function aggregateDaily(rawData) {
    const groups = {};

    for (const pt of rawData) {
        const d = new Date(pt.timestamp);
        const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

        if (!groups[dateKey]) {
            groups[dateKey] = JSON.parse(JSON.stringify(pt));
            const noon = new Date(pt.timestamp);
            noon.setHours(12, 0, 0, 0);
            groups[dateKey].timestamp = noon.getTime();
            continue;
        }

        const g = groups[dateKey];
        for (const k of VALUE_KEYS) {
            if (pt[k] != null) g[k] = g[k] != null ? Math.max(g[k], pt[k]) : pt[k];
        }
        for (const k of RANK_KEYS) {
            if (pt[k] != null) g[k] = g[k] != null ? Math.min(g[k], pt[k]) : pt[k];
        }
    }

    return Object.values(groups).sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Fill large time-gaps between consecutive data points with linearly
 * interpolated "ghost" entries so the graph line stays smooth.
 */
function interpolateGaps(rawData) {
    if (rawData.length === 0) return [];
    const STEP_MS = 30 * 60 * 1000; // 30 min
    const result = [rawData[0]];

    for (let i = 1; i < rawData.length; i++) {
        const prev = rawData[i - 1];
        const curr = rawData[i];
        const gap = curr.timestamp - prev.timestamp;

        if (gap > STEP_MS * 1.5) {
            const steps = Math.floor(gap / STEP_MS);
            for (let s = 1; s < steps; s++) {
                const fakeTs = prev.timestamp + s * STEP_MS;
                const ratio = (fakeTs - prev.timestamp) / gap;
                const fakePoint = { timestamp: fakeTs };

                for (const key of Object.keys(curr)) {
                    if (key === 'timestamp' || typeof curr[key] !== 'number') continue;
                    fakePoint[key] = (prev[key] != null && curr[key] != null)
                        ? Math.round(prev[key] + (curr[key] - prev[key]) * ratio)
                        : null;
                }
                result.push(fakePoint);
            }
        }
        result.push(curr);
    }
    return result;
}

/* ═══════════════════════════════════════════════════════════════════════════
   §11  GRAPH — ZOOM / PAN
   ═══════════════════════════════════════════════════════════════════════ */

function initChartZoom(canvas, timestamps) {
    let updating = false;

    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const chart = window.myChart;
        if (!chart || updating) return;

        updating = true;
        requestAnimationFrame(() => {
            const total = chart.data.labels.length;
            let min = chart.options.scales.x.min ?? 0;
            let max = chart.options.scales.x.max ?? total - 1;
            const range = max - min;

            if (e.shiftKey) {
                // Pan
                let pan = Math.ceil(range * 0.05) * Math.sign(e.deltaY) || Math.sign(e.deltaY);
                if (min + pan < 0) pan = -min;
                if (max + pan >= total) pan = (total - 1) - max;
                min += pan;
                max += pan;
            } else {
                // Zoom (mouse-centred)
                const appZoom = parseFloat(document.body.style.zoom) || 1.0;
                const rect = canvas.getBoundingClientRect();
                const offsetX = (e.clientX - rect.left) / appZoom;
                const { left, right } = chart.chartArea;
                const ratio = Math.max(0, Math.min(1, (Math.max(left, Math.min(right, offsetX)) - left) / (right - left))) || 0.5;
                let amount = Math.max(2, Math.ceil(range * 0.15));

                if (e.deltaY < 0) {
                    if (max - min <= 4) { updating = false; return; }
                    min += amount * ratio;
                    max -= amount * (1 - ratio);
                } else {
                    min -= amount * ratio;
                    max += amount * (1 - ratio);
                }
                min = Math.max(0, min);
                max = Math.min(total - 1, max);
            }

            chart.options.scales.x.min = min;
            chart.options.scales.x.max = max;
            api.storage.local.set({ graphZoom: { min, max } });
            chart.update('none');

            const resetBtn = document.getElementById('btn-zoom-reset');
            if (resetBtn) {
                resetBtn.style.display = (min > 0 || max < total - 1) ? 'inline-block' : 'none';
            }
            updating = false;
        });
    }, { passive: false });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §12  GRAPH — LEGEND
   ═══════════════════════════════════════════════════════════════════════ */

function initCustomLegend(chart) {
    const container = document.getElementById('chart-legend');
    if (!container) return;
    container.innerHTML = '';

    chart.data.datasets.forEach((ds, index) => {
        const isVisible = chart.isDatasetVisible(index);
        const div = document.createElement('div');
        div.className = `legend-item ${isVisible ? '' : 'inactive'}`;

        const dot = document.createElement('span');
        dot.className = 'legend-color';
        if (ds.borderDash?.length) {
            dot.style.border = `1px dashed ${isVisible ? ds.borderColor : '#666'}`;
            dot.style.backgroundColor = 'transparent';
        } else {
            dot.style.backgroundColor = isVisible ? ds.borderColor : '#444';
        }

        const text = document.createElement('span');
        text.innerText = ds.label;

        div.appendChild(dot);
        div.appendChild(text);

        div.onclick = async () => {
            const nowVisible = chart.isDatasetVisible(index);
            chart.setDatasetVisibility(index, !nowVisible);
            chart.update('none');

            // Toggle visuals
            div.classList.toggle('inactive');
            if (ds.borderDash?.length) {
                dot.style.border = `1px dashed ${!nowVisible ? ds.borderColor : '#666'}`;
                dot.style.backgroundColor = 'transparent';
            } else {
                dot.style.backgroundColor = !nowVisible ? ds.borderColor : '#444';
            }

            // Persist visibility
            const r = await api.storage.local.get(['graphPrefs']);
            const newPrefs = r.graphPrefs || {};
            chart.data.datasets.forEach((d, i) => {
                newPrefs[d.label] = !chart.isDatasetVisible(i);
            });
            await api.storage.local.set({ graphPrefs: newPrefs });

            document.getElementById('compare-box').style.opacity = '0';
        };

        container.appendChild(div);
    });
}

/* ═══════════════════════════════════════════════════════════════════════════
   §13  GRAPH — CUSTOM GROUPS
   ═══════════════════════════════════════════════════════════════════════ */

async function initGroupManager(chart) {
    const container = document.getElementById('custom-groups-list');
    if (!container) return;

    // "None" button: hide all datasets
    document.getElementById('btn-group-none')?.addEventListener('click', async () => {
        const newPrefs = {};
        chart.data.datasets.forEach((ds, i) => {
            chart.setDatasetVisibility(i, false);
            newPrefs[ds.label] = true;
        });
        chart.update('none');
        await api.storage.local.set({ graphPrefs: newPrefs });
        initCustomLegend(chart);
    }, { once: false });

    // Load saved groups
    const res = await api.storage.local.get(['customGroups']);
    let groups = res.customGroups || {};

    const renderGroups = () => {
        container.innerHTML = '';
        for (const [groupName, groupLabels] of Object.entries(groups)) {
            const btn = document.createElement('button');
            btn.className = 'c-btn';
            Object.assign(btn.style, {
                padding: '2px 6px', fontSize: '10px',
                display: 'flex', alignItems: 'center', gap: '6px', borderColor: '#444',
            });

            const textSpan = document.createElement('span');
            textSpan.innerText = groupName;
            textSpan.onclick = async (e) => {
                e.stopPropagation();

                // If ANY in group are hidden → show all; else → hide all
                const anyHidden = chart.data.datasets.some(
                    (ds, i) => groupLabels.includes(ds.label) && !chart.isDatasetVisible(i),
                );

                const prR = await api.storage.local.get(['graphPrefs']);
                const newPrefs = prR.graphPrefs || {};
                chart.data.datasets.forEach((ds, i) => {
                    if (!groupLabels.includes(ds.label)) return;
                    chart.setDatasetVisibility(i, anyHidden);
                    newPrefs[ds.label] = !anyHidden;
                });
                chart.update('none');
                await api.storage.local.set({ graphPrefs: newPrefs });
                initCustomLegend(chart);
            };

            const delSpan = document.createElement('span');
            delSpan.innerHTML = '&times;';
            Object.assign(delSpan.style, {
                color: '#d9534f', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px',
            });
            delSpan.onclick = async (e) => {
                e.stopPropagation();
                delete groups[groupName];
                await api.storage.local.set({ customGroups: groups });
                renderGroups();
            };

            btn.appendChild(textSpan);
            btn.appendChild(delSpan);
            container.appendChild(btn);
        }
    };

    renderGroups();

    // ── Modal: create new group ──
    const modal     = document.getElementById('group-modal');
    const nameInput = document.getElementById('group-name-input');
    const itemsList = document.getElementById('group-items-list');

    document.getElementById('btn-add-group')?.addEventListener('click', () => {
        nameInput.value = '';
        itemsList.innerHTML = '';

        for (const ds of chart.data.datasets) {
            const lbl = document.createElement('label');
            Object.assign(lbl.style, { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' });
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = ds.label;
            cb.style.cursor = 'pointer';
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(ds.label));
            itemsList.appendChild(lbl);
        }

        modal.style.display = 'block';
        nameInput.focus();
    });

    document.getElementById('btn-cancel-group')?.addEventListener('click', () => {
        modal.style.display = 'none';
    });

    document.getElementById('btn-save-group')?.addEventListener('click', async () => {
        const gName = nameInput.value.trim();
        if (!gName) return;
        const selected = Array.from(itemsList.querySelectorAll('input:checked')).map(cb => cb.value);
        if (selected.length === 0) return;

        groups[gName] = selected;
        await api.storage.local.set({ customGroups: groups });
        modal.style.display = 'none';
        renderGroups();
    });
}