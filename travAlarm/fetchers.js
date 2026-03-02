/**
 * TRAVIAN WATCHMAN PRO - REMOTE FETCHERS
 */

// ==========================================
// BACKGROUND PRODUCTION FETCHER
// ==========================================
async function fetchProductionData() {
    const now = Date.now();
    if (isFetchingProd || (now - lastProdFetchTime < 10000)) return;
    isFetchingProd = true;
    lastProdFetchTime = now;

    try {
        const res = await fetch('/village/statistics/resources/production');
        const text = await res.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        const rows = doc.querySelectorAll('tbody tr');
        rows.forEach(row => {
            if (row.classList.contains('sum') || row.querySelector('.empty')) return;
            const vilNode = row.querySelector('.vil a');
            if (!vilNode) return;

            const vName = cleanText(vilNode.innerText);

            const getVal = (selector) => {
                const el = row.querySelector(selector);
                if (!el) return 0;
                return parseInt(el.innerText.replace(/[^\d-]/g, ''), 10) || 0;
            };

            const pW = getVal('.lum');
            const pC = getVal('.clay');
            const pI = getVal('.iron');
            const pCr = getVal('.crop');
            const total = pW + pC + pI + pCr;

            const prodMap = { w: pW, c: pC, i: pI, cr: pCr };
            localStorage.setItem(`watchman_prod_total_${serverTag}_${vName}`, total);
            localStorage.setItem(`watchman_prod_map_${serverTag}_${vName}`, JSON.stringify(prodMap));
        });

        scan(); // Re-trigger scan to update NPC text
    } catch (e) {
        console.error("Watchman: Failed to fetch production data", e);
    } finally {
        isFetchingProd = false;
    }
}

// ==========================================
// TRAINING QUEUE FETCHER
// ==========================================
async function fetchTrainingData() {
    const now = Date.now();
    if (isFetchingTraining || (now - lastTrainingFetchTime < 30000)) return;
    isFetchingTraining = true;
    lastTrainingFetchTime = now;

    const GID_NAMES = {
        '19': 'Barracks', '20': 'Stable', '21': 'Workshop', '22': 'Academy',
        '29': 'Great Barracks', '30': 'Great Stable', '36': 'Trapper',
        '45': 'Hospital', '46': 'Hospital'
    };

    const parseDuration = (text) => {
        const parts = text.trim().split(':').map(n => parseInt(n, 10) || 0);
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        return 0;
    };

    try {
        const res = await fetch(window.location.origin + '/village/statistics/troops/training');
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'text/html');

        const table = doc.querySelector('table.under_progress');
        if (!table) { console.warn('[Watchman Training] No table.under_progress found'); return; }

        // Parse header columns to get building GIDs
        const headerCells = table.querySelectorAll('thead th');
        const columns = [];
        headerCells.forEach((th, i) => {
            const icon = th.querySelector('i[class*="type"]');
            if (icon) {
                const match = icon.className.match(/type(\d+)/);
                if (match) columns.push({ colIdx: i, gid: match[1] });
            }
        });

        // Parse each village row
        const queueMap = {};
        table.querySelectorAll('tbody tr').forEach(row => {
            const vilNode = row.querySelector('.villageName a');
            if (!vilNode) return;
            const vName = cleanText(vilNode.textContent);
            if (!vName) return;

            const cells = row.querySelectorAll('td');
            columns.forEach(({ colIdx, gid }) => {
                const cell = cells[colIdx];
                if (!cell) return;
                const durationSpan = cell.querySelector('.duration');
                if (!durationSpan) return;
                const seconds = parseDuration(durationSpan.textContent);
                if (seconds <= 0) return;

                const buildingName = GID_NAMES[gid] || `Building ${gid}`;
                const key = `${buildingName}__${vName}`;
                if (!queueMap[key] || seconds > queueMap[key].seconds) {
                    queueMap[key] = { buildingName, vName, seconds };
                }
            });
        });

        const newAlarms = [];
        const activeNames = [];

        Object.values(queueMap).forEach(({ buildingName, vName, seconds }) => {
            const alarmName = `🎓 Troop Queue - ${buildingName} (${vName}) ${serverTag}`;
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay: seconds * 1000, customType: 'training' });
        });

        if (newAlarms.length > 0) {
            await api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: newAlarms });
        }

        // Clear training alarms for queues that finished
        api.runtime.sendMessage({ type: "CLEAR_STALE_TRAINING", activeNames, serverTag });

    } catch (e) {
        console.error("[Watchman Training] FETCH ERROR:", e);
    } finally {
        isFetchingTraining = false;
    }
}

// ==========================================
// WAREHOUSE / GRANARY FETCHER
// ==========================================
async function fetchWarehouseData() {
    const now = Date.now();
    if (isFetchingWarehouse || (now - lastWarehouseFetchTime < 60000)) return;
    isFetchingWarehouse = true;
    lastWarehouseFetchTime = now;

    try {
        const res = await fetch(window.location.origin + '/village/statistics/resources');
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'text/html');

        const warehouseTable = doc.getElementById('warehouse');
        if (!warehouseTable) return;

        const newAlarms = [];
        const activeNames = [];

        const rows = warehouseTable.querySelectorAll('tbody tr');
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length < 7) return;

            let vName = "Village";
            const vilCell = row.querySelector('.vil') || cells[0];
            if (vilCell) {
                const aNode = vilCell.querySelector('a');
                vName = cleanText(aNode ? aNode.textContent : vilCell.textContent);
            }

            // Warehouse timer (column 5, index 4)
            const whCell = cells[4];
            if (whCell) {
                let delay = 0;
                const timerSpan = whCell.querySelector('.timer');
                if (timerSpan) {
                    delay = ((timerSpan.getAttribute('value') | 0) * 1000);
                } else {
                    const txt = whCell.textContent.trim();
                    if (/\d+:\d+:\d+/.test(txt)) delay = parseSmartDuration(txt);
                }
                if (delay > 0 && delay < 7200000) {
                    const alarmName = `📦 Warehouse | ${vName} ${serverTag}`;
                    activeNames.push(alarmName);
                    newAlarms.push({ name: alarmName, delay: delay, customType: 'resource' });
                }
            }

            // Granary timer (column 7, index 6)
            const grCell = cells[6];
            if (grCell) {
                let delay = 0;
                const timerSpan = grCell.querySelector('.timer');
                if (timerSpan) {
                    delay = ((timerSpan.getAttribute('value') | 0) * 1000);
                } else {
                    const txt = grCell.textContent.trim();
                    if (/\d+:\d+:\d+/.test(txt)) delay = parseSmartDuration(txt);
                }
                if (delay > 0 && delay < 7200000) {
                    const alarmName = `🌾 Granary | ${vName} ${serverTag}`;
                    activeNames.push(alarmName);
                    newAlarms.push({ name: alarmName, delay: delay, customType: 'resource' });
                }
            }
        });

        if (newAlarms.length > 0) {
            await api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: newAlarms });
        }

        api.runtime.sendMessage({ type: "CLEAR_STALE_RESOURCES", activeNames, serverTag });

    } catch (e) {
        console.error("[Watchman Warehouse] FETCH ERROR:", e);
    } finally {
        isFetchingWarehouse = false;
    }
}

// ==========================================
// DUAL-ALARM ATTACK SYSTEM (REMOTE FETCH)
// ==========================================

function scanForSidebarAttacksAndFetch() {
    const foundAlarms = [];
    const villagesToFetch = new Set();
    let hasAnyAttack = false;

    const listEntries = document.querySelectorAll('.villageList .listEntry');

    if (listEntries) {
        listEntries.forEach(entry => {
            if (entry.classList.contains('attack')) {
                hasAnyAttack = true;

                // 1. EXTRACT DATA
                const nameNode = entry.querySelector('.name');
                const villageName = nameNode ? cleanText(nameNode.innerText) : "Unknown Village";
                const sirenKey = `SIREN_${villageName}`;

                const link = entry.querySelector('a');
                const isActive = entry.classList.contains('active');
                let vid = null;

                if (link && link.href) {
                    const match = link.href.match(/newdid=(\d+)/);
                    if (match) vid = match[1];
                }

                // 2. QUEUE FETCH (Aggressive)
                if (vid) {
                    villagesToFetch.add(vid);
                } else if (isActive) {
                    villagesToFetch.add('CURRENT');
                }

                // 3. CREATE SIREN (Immediate Alert)
                if (!acknowledgedSirens.has(sirenKey) && !suppressedAttacks.has(sirenKey)) {
                    foundAlarms.push({
                        name: `🚨 Attack on ${villageName} (Scanning...) ${serverTag}`,
                        delay: 100,
                        customType: 'attack',
                        uniqueKey: sirenKey
                    });
                }
            }
        });
    }

    // 4. EXECUTE FETCHES (For Trackers)
    const now = Date.now();
    if (villagesToFetch.size > 0 && !isFetchingRally && (now - lastRallyFetchTime > 5000)) {
        lastRallyFetchTime = now;

        const fetchPromises = Array.from(villagesToFetch).map(idKey => {
            const vid = (idKey === 'CURRENT') ? null : idKey;
            return fetchAndParseRallyPoint(vid);
        });

        Promise.allSettled(fetchPromises).then(results => {
            const allFetchedAlarms = [];
            results.forEach(res => {
                if (res.status === 'fulfilled' && res.value) {
                    allFetchedAlarms.push(...res.value);
                }
            });

            if (allFetchedAlarms.length > 0) {
                 api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: allFetchedAlarms });
            }
        });
    }

    // 5. CLEANUP
    if (!hasAnyAttack) {
         const hasActiveAttackAlarms = currentAlarms.some(a => a.customType === 'attack' && a.name.includes(serverTag));
         if (hasActiveAttackAlarms) {
            if (typeof window.noAttackConsecutiveScans === 'undefined') window.noAttackConsecutiveScans = 0;
            window.noAttackConsecutiveScans++;

            if (window.noAttackConsecutiveScans > 15) {
                currentAlarms.forEach(a => {
                    if (a.customType === 'attack' && a.name.includes(serverTag)) {
                        api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name, autoClear: true });
                    }
                });
                acknowledgedSirens.clear();
                suppressedAttacks.clear();
            }
         }
    } else {
        window.noAttackConsecutiveScans = 0;
    }

    if (foundAlarms.length > 0) {
        api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: foundAlarms });
    }
}

// Fetcher Function (Strictly for Trackers ⚠️)
async function fetchAndParseRallyPoint(vid) {
    isFetchingRally = true;

    let url = window.location.origin + '/build.php?gid=16&tt=1&filter=1&subfilters=1';
    if (vid) url += `&newdid=${vid}`;

    try {
        const response = await fetch(url);
        const text = await response.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        const foundAlarms = [];
        const infoBodies = doc.querySelectorAll('tbody.infos');

        infoBodies.forEach(infoBody => {
            const timer = infoBody.querySelector('.timer');
            if (!timer) return;

            const seconds = parseInt(timer.getAttribute('value'), 10);
            if (isNaN(seconds) || seconds <= 0) return;

            let headlineText = "Unknown Attack";
            let sibling = infoBody.previousElementSibling;
            while (sibling) {
                if (sibling.tagName === 'THEAD') {
                    const headline = sibling.querySelector('.troopHeadline');
                    if (headline) headlineText = cleanText(headline.innerText);
                    break;
                }
                sibling = sibling.previousElementSibling;
            }

            const trackerName = `⚠️ ${headlineText} ${serverTag}`;
            const trackerExists = currentAlarms.some(a => a.name === trackerName);

            if (!trackerExists) {
                foundAlarms.push({
                    name: trackerName,
                    delay: seconds * 1000,
                    customType: 'attack'
                });
            }
        });

        return foundAlarms;

    } catch (e) {
        console.error(`Watchman: Failed to fetch rally point for VID ${vid}`, e);
        return [];
    } finally {
        isFetchingRally = false;
    }
}
