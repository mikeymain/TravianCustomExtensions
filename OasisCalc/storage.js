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
}

function loadSettings() {
    browser.storage.local.get(SETTINGS_KEY).then((data) => {
        if (!data || !data[SETTINGS_KEY]) return;
        const settings = data[SETTINGS_KEY];

        const fieldIds = [
            'oh-radius', 'oh-hero-off', 'oh-dmg-red', 'oh-max-hp',
            'oh-ts-lvl', 'oh-speed', 'oh-coords', 'oh-mode', 'oh-sort-order'
        ];
        fieldIds.forEach(id => {
            const el = document.getElementById(id);
            if (el && settings[id] !== undefined) el.value = settings[id];
        });

        const vSelect = document.getElementById('oh-village-select');
        const coords = document.getElementById('oh-coords').value;
        if (vSelect && coords) vSelect.value = coords;

        const savedTab = settings['oh-active-tab'] || 'hero';
        document.querySelectorAll('.oh-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.tab === savedTab);
        });
        document.getElementById('oh-tab-hero').style.display = savedTab === 'hero' ? '' : 'none';
        document.getElementById('oh-tab-troops').style.display = savedTab === 'troops' ? '' : 'none';

        const tribeId = detectTribe();
        if (tribeId && TROOP_DATA[tribeId]) {
            TROOP_DATA[tribeId].units.forEach(unit => {
                const el = document.getElementById(`oh-troop-${unit.id}`);
                const key = `oh-troop-${unit.id}`;
                if (el && settings[key] !== undefined) {
                    el.value = settings[key];
                    const count = parseInt(settings[key]) || 0;
                    el.closest('.oh-unit-cell')?.classList.toggle('has-units', count > 0);
                }
            });
        }

        // Prefill troops from Farm List Requirements live data (overrides saved counts)
        const prefillCoords = document.getElementById('oh-coords')?.value || '';
        const [lx, ly] = prefillCoords.split('|').map(n => parseInt(n) || 0);
        const villages = getVillages();
        const matched = villages.find(v => v.x === lx && v.y === ly);
        prefillTroopsFromStorage(matched ? matched.name : getActiveVillageName());
    });
}
