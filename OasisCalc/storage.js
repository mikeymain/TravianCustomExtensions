/**
 * storage.js — browser.storage.local persistence and DB/settings UI modals
 */

// ==========================================
// 4. DATABASE & SETTINGS
// ==========================================

function saveScanData() {
    const obj = {};
    obj[SCAN_DATA_KEY] = Array.from(resultsMap.entries());
    browser.storage.local.set(obj);
}

function loadScanData() {
    browser.storage.local.get(SCAN_DATA_KEY).then((data) => {
        if (data && data[SCAN_DATA_KEY]) {
            resultsMap = new Map(data[SCAN_DATA_KEY]);
            if (resultsMap.size > 0) {
                log(`Restored ${resultsMap.size} oases.`);
                renderResults();
            }
        }
    });
}

function loadDatabase() {
    browser.storage.local.get(STORAGE_KEY).then((data) => {
        if (data && data[STORAGE_KEY]) {
            knownOases = new Set(data[STORAGE_KEY]);
            updateDBCount();
            debug("DB", `Loaded ${knownOases.size} oases.`);
        }
    });
}

function saveDatabase() {
    const obj = {};
    obj[STORAGE_KEY] = Array.from(knownOases);
    browser.storage.local.set(obj);
    updateDBCount();
}

function clearDatabase() {
    if(confirm("Delete entire database?")) {
        knownOases.clear();
        saveDatabase();
        log("Database wiped.");
    }
}

function updateDBCount() {
    const el = document.getElementById('oh-db-count');
    if(el) el.innerText = `${knownOases.size}`;
}

function showErrors() {
    const modal = document.getElementById('oh-db-modal');
    const list = document.getElementById('oh-db-list');
    document.getElementById('oh-modal-title').innerText = "SKIPPED & ERRORS";

    list.innerHTML = '';
    let html = '';

    if (failedBlocks.length > 0) {
        html += `<div style="padding:5px; background:#450a0a; color:#fca5a5; font-weight:bold;">🚫 SCAN FAILED (${failedBlocks.length})</div>`;
        failedBlocks.forEach(b => {
            html += `<div class="oh-modal-item" style="color:#fca5a5;">Block at X:${escapeHTML(b.x)} Y:${escapeHTML(b.y)} failed to load</div>`;
        });
    }

    if (skippedOases.length > 0) {
        html += `<div style="padding:5px; background:#422006; color:#fdba74; font-weight:bold; margin-top:5px;">⚠️ FILTERED OUT (${skippedOases.length})</div>`;
        skippedOases.forEach(o => {
            html += `
                <div class="oh-modal-item">
                    <a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" target="_blank" class="oh-modal-coords">(${escapeHTML(o.x)}|${escapeHTML(o.y)})</a>
                    <span style="color:#fdba74; font-size:10px;">${escapeHTML(o.reason)}</span>
                </div>
            `;
        });
    }

    if (html === '') {
        html = '<div style="padding:20px; text-align:center; color:#666;">No errors or skipped items yet.</div>';
    }

    list.innerHTML = html;
    modal.style.display = 'flex';
}

function viewDatabase() {
    const modal = document.getElementById('oh-db-modal');
    const list = document.getElementById('oh-db-list');
    document.getElementById('oh-modal-title').innerText = "DATABASE";

    const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
    const cX = centerVal[0] || 0;
    const cY = centerVal[1] || 0;
    list.innerHTML = '';
    let arr = Array.from(knownOases).map(key => {
        const [ox, oy] = key.split('|').map(Number);
        let dx = Math.abs(ox - cX);
        let dy = Math.abs(oy - cY);
        if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
        if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
        const dist = Math.sqrt(dx*dx + dy*dy).toFixed(1);
        return { x: ox, y: oy, dist: parseFloat(dist) };
    });
    arr.sort((a, b) => a.dist - b.dist);
    if (arr.length === 0) {
        list.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Empty</div>';
    } else {
        arr.forEach(o => {
            const row = document.createElement('div');
            row.className = 'oh-modal-item';
            row.innerHTML = `<a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" target="_blank" class="oh-modal-coords">(${escapeHTML(o.x)}|${escapeHTML(o.y)})</a><span class="oh-modal-dist">${escapeHTML(o.dist)}</span>`;
            list.appendChild(row);
        });
    }
    modal.style.display = 'flex';
}

function closeDatabaseView() {
    document.getElementById('oh-db-modal').style.display = 'none';
}

async function fetchVillageTroops(did) {
    // tt=1&filter=3 = rally point overview, "own troops" filter
    const base = '/build.php?gid=16&tt=1&filter=3';
    const url = did ? `${base}&newdid=${did}` : base;
    const res = await fetch(url);
    const text = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');

    const troops = {};

    // Find the "Own troops" section: thead with link to /profile/, followed by tbody.units rows
    // Row #unitRowAtTown has unit icons (img.unit.u1 .. u10), next tbody.units.last has counts
    const iconRow = doc.getElementById('unitRowAtTown');
    if (!iconRow) return troops;

    // Map column index → unit id from the icon row
    const colMap = [];
    iconRow.querySelectorAll('td.uniticon').forEach((td, idx) => {
        const img = td.querySelector('img.unit');
        if (!img) return;
        const m = img.className.match(/\bu(\d+)\b/);
        if (m) colMap[idx] = parseInt(m[1], 10);
    });

    // The count row is in the next tbody.units.last
    const countRow = iconRow.closest('tbody')?.nextElementSibling?.querySelector('tr');
    if (!countRow) return troops;

    countRow.querySelectorAll('td.unit').forEach((td, idx) => {
        const uX = colMap[idx];
        if (!uX || uX > 30) return;
        const num = parseInt(td.textContent.replace(/\D/g, ''), 10);
        if (!isNaN(num) && num > 0) {
            const storageKey = `${Math.ceil(uX / 10)}-${((uX - 1) % 10) + 1}`;
            troops[storageKey] = num;
        }
    });

    return troops;
}

async function fetchAndStoreTroops() {
    try {
        const villages = getVillages();
        if (villages.length === 0) {
            debug('UI', 'No villages found, skipping troop fetch');
            return;
        }

        const troopsMap = {};
        for (const v of villages) {
            try {
                troopsMap[v.name] = await fetchVillageTroops(v.did);
            } catch (e) {
                debug('UI', `Failed to fetch troops for ${v.name}: ${e.message}`);
                troopsMap[v.name] = {};
            }
        }

        const obj = {};
        obj[TROOPS_KEY] = troopsMap;
        browser.storage.local.set(obj);

        // Re-prefill with fresh data for the selected village
        const coords = document.getElementById('oh-coords')?.value || '';
        const [cx, cy] = coords.split('|').map(n => parseInt(n) || 0);
        const matched = villages.find(v => v.x === cx && v.y === cy);
        if (matched) prefillTroopsFromStorage(matched.name);
    } catch (e) {
        debug('UI', 'Failed to fetch troops: ' + e.message);
    }
}

function saveSettings() {
    const settings = {};
    const fieldIds = [
        'oh-radius', 'oh-hero-off', 'oh-dmg-red', 'oh-max-hp',
        'oh-ts-lvl', 'oh-speed', 'oh-coords', 'oh-mode', 'oh-sort-order'
    ];
    fieldIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) settings[id] = el.value;
    });

    const activeTab = document.querySelector('.oh-tab.active')?.dataset.tab || 'hero';
    settings['oh-active-tab'] = activeTab;

    const previewUnit = document.getElementById('oh-preview-unit');
    if (previewUnit) settings['oh-preview-unit'] = previewUnit.value;

    const tribeId = detectTribe();
    if (tribeId && TROOP_DATA[tribeId]) {
        TROOP_DATA[tribeId].units.forEach(unit => {
            const el = document.getElementById(`oh-troop-${unit.id}`);
            if (el) settings[`oh-troop-${unit.id}`] = el.value;
        });
    }

    const obj = {};
    obj[SETTINGS_KEY] = settings;
    browser.storage.local.set(obj);

    // Save smithy levels per village
    saveSmithyForCurrentVillage();
}

function saveSmithyForCurrentVillage() {
    const tribeId = detectTribe();
    if (!tribeId || !TROOP_DATA[tribeId]) return;

    const coords = document.getElementById('oh-coords')?.value || '';
    const [cx, cy] = coords.split('|').map(n => parseInt(n) || 0);
    const villages = getVillages();
    const matched = villages.find(v => v.x === cx && v.y === cy);
    if (!matched) return;

    const smithyLevels = {};
    TROOP_DATA[tribeId].units.forEach(unit => {
        const el = document.getElementById(`oh-smithy-${unit.id}`);
        if (el) smithyLevels[unit.id] = el.value;
    });

    browser.storage.local.get(SMITHY_KEY).then(data => {
        const allSmithy = data[SMITHY_KEY] || {};
        allSmithy[matched.name] = smithyLevels;
        const obj = {};
        obj[SMITHY_KEY] = allSmithy;
        browser.storage.local.set(obj);
    });
}

function loadSettings() {
    browser.storage.local.get(SETTINGS_KEY).then((data) => {
        if (!data || !data[SETTINGS_KEY]) return;
        const settings = data[SETTINGS_KEY];

        // Restore settings but skip coords — active village detection handles that
        const fieldIds = [
            'oh-radius', 'oh-hero-off', 'oh-dmg-red', 'oh-max-hp',
            'oh-ts-lvl', 'oh-speed', 'oh-mode', 'oh-sort-order'
        ];
        fieldIds.forEach(id => {
            const el = document.getElementById(id);
            if (el && settings[id] !== undefined) el.value = settings[id];
        });

        const savedTab = settings['oh-active-tab'] || 'hero';
        document.querySelectorAll('.oh-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.tab === savedTab);
        });
        document.getElementById('oh-tab-hero').style.display = savedTab === 'hero' ? '' : 'none';
        document.getElementById('oh-tab-troops').style.display = savedTab === 'troops' ? '' : 'none';

        const previewUnit = document.getElementById('oh-preview-unit');
        if (previewUnit && settings['oh-preview-unit']) previewUnit.value = settings['oh-preview-unit'];

        // Prefill troop inputs and smithy levels from stored data for the active village
        const prefillCoords = document.getElementById('oh-coords')?.value || '';
        const [lx, ly] = prefillCoords.split('|').map(n => parseInt(n) || 0);
        const villages = getVillages();
        const matched = villages.find(v => v.x === lx && v.y === ly);
        if (matched) prefillTroopsFromStorage(matched.name);
    });
}
