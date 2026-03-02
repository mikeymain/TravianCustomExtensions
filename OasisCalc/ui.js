/**
 * ui.js — Panel creation, village dropdown, unit grid, and event handlers
 */

// ==========================================
// 3. UI GENERATION & VILLAGE SELECTOR
// ==========================================

function getVillages() {
    const villages = [];
    try {
        const listItems = document.querySelectorAll('#sidebarBoxVillagelist .listEntry, .villageList .listEntry');
        listItems.forEach(item => {
            const nameEl = item.querySelector('.name') || item;
            let nameText = nameEl.innerText.trim();
            let coordText = item.innerText;

            const coordsGrid = item.querySelector('.coordinatesGrid');
            if (coordsGrid) {
                const x = coordsGrid.querySelector('.coordinateX')?.innerText;
                const y = coordsGrid.querySelector('.coordinateY')?.innerText;
                if(x && y) coordText = `(${x}|${y})`;
            }

            // Extract village DID from link href (e.g. ?newdid=12345 or /village/12345)
            let did = null;
            const link = item.querySelector('a[href]');
            if (link) {
                const hrefMatch = link.href.match(/newdid=(\d+)|\/village\/(\d+)/);
                if (hrefMatch) did = hrefMatch[1] || hrefMatch[2];
            }
            if (!did) {
                const didAttr = item.dataset?.did || item.closest('[data-did]')?.dataset?.did;
                if (didAttr) did = didAttr;
            }

            const isActive = item.classList.contains('active') ||
                item.querySelector('.active') !== null ||
                item.closest('.active') !== null;

            const match = coordText.match(/\(?\s*([−-]?\d+)\s*[|/]\s*([−-]?\d+)\s*\)?/);
            if (match) {
                let x = parseInt(match[1].replace('−', '-'));
                let y = parseInt(match[2].replace('−', '-'));
                if (!isNaN(x) && !isNaN(y)) {
                    villages.push({ name: nameText, x: x, y: y, did: did, active: isActive });
                }
            }
        });
    } catch (e) {
        debug("UI", "Error fetching villages: " + e.message);
    }
    return villages;
}

function updateVillageDropdown() {
    const vSelect = document.getElementById('oh-village-select');
    if (!vSelect) return;

    const villages = getVillages();
    const activeVillage = villages.find(v => v.active);
    let html = '<option value="">-- Select Village --</option>';

    if (villages.length === 0) {
        html += '<option value="" disabled>⚠️ No villages found</option>';
    } else {
        villages.forEach(v => {
            html += `<option value="${escapeHTML(v.x)}|${escapeHTML(v.y)}">🏠 ${escapeHTML(v.name)} (${escapeHTML(v.x)}|${escapeHTML(v.y)})</option>`;
        });
    }
    vSelect.innerHTML = html;

    // Auto-select the currently active village
    if (activeVillage) {
        const val = `${activeVillage.x}|${activeVillage.y}`;
        vSelect.value = val;
        const coordsInput = document.getElementById('oh-coords');
        if (coordsInput) coordsInput.value = val;
    }
}

function prefillTroopsFromStorage(villageName) {
    if (!villageName) return;

    const tribeId = detectTribe();
    if (!tribeId || !TROOP_DATA[tribeId]) return;

    browser.storage.local.get([TROOPS_KEY, SMITHY_KEY]).then(data => {
        const villTroops = (data[TROOPS_KEY] || {})[villageName];
        if (villTroops) {
            TROOP_DATA[tribeId].units.forEach(unit => {
                const uX = parseInt(unit.id.substring(1));
                const storageKey = `${Math.ceil(uX / 10)}-${((uX - 1) % 10) + 1}`;
                const count = villTroops[storageKey] || 0;
                const input = document.getElementById(`oh-troop-${unit.id}`);
                if (!input) return;
                input.value = count;
                input.closest('.oh-unit-cell')?.classList.toggle('has-units', count > 0);
            });
        }

        const villSmithy = (data[SMITHY_KEY] || {})[villageName];
        TROOP_DATA[tribeId].units.forEach(unit => {
            const smithyEl = document.getElementById(`oh-smithy-${unit.id}`);
            if (smithyEl) smithyEl.value = (villSmithy && villSmithy[unit.id]) || 0;
        });

        saveSettings();
        renderResults();
    });
}

function buildUnitGrid() {
    const tribeId = detectTribe();
    const warn = document.getElementById('oh-troop-warn');
    const badge = document.getElementById('oh-tribe-badge');
    const grid = document.getElementById('oh-unit-grid');

    const fetchBtn = document.getElementById('oh-fetch-troops');
    const clearBtn = document.getElementById('oh-clear-troops');

    if (!tribeId || !TROOP_DATA[tribeId]) {
        warn.style.display = '';
        badge.style.display = 'none';
        if (fetchBtn) fetchBtn.style.display = 'none';
        if (clearBtn) clearBtn.style.display = 'none';
        grid.innerHTML = '';
        return;
    }

    warn.style.display = 'none';
    const tribe = TROOP_DATA[tribeId];
    badge.textContent = tribe.name;
    badge.style.display = '';
    if (fetchBtn) {
        fetchBtn.style.display = '';
        fetchBtn.onclick = fetchAndStoreTroops;
    }
    if (clearBtn) {
        clearBtn.style.display = '';
        clearBtn.onclick = () => {
            grid.querySelectorAll('.oh-unit-input').forEach(input => {
                input.value = 0;
                input.closest('.oh-unit-cell')?.classList.remove('has-units');
            });
            saveSettings();
            renderResults();
        };
    }

    const previewRow = document.getElementById('oh-preview-unit-row');
    const previewSelect = document.getElementById('oh-preview-unit');
    if (previewRow && previewSelect) {
        previewRow.style.display = '';
        let opts = '<option value="fastest">Fastest unit</option>';
        tribe.units.forEach(u => {
            opts += `<option value="${escapeHTML(u.id)}">${escapeHTML(u.name)}</option>`;
        });
        previewSelect.innerHTML = opts;
        previewSelect.addEventListener('change', () => { saveSettings(); renderResults(); });
    }

    grid.innerHTML = tribe.units.map(u => `
        <div class="oh-unit-cell" data-unit-id="${escapeHTML(u.id)}">
            <div class="oh-unit-header">
                <img class="unit ${escapeHTML(u.id)} oh-unit-icon" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
                <span class="oh-unit-name">${escapeHTML(u.name)}</span>
            </div>
            <div class="oh-stepper">
                <button type="button" class="oh-step-btn oh-step-down" data-target="oh-troop-${escapeHTML(u.id)}" data-dir="-1">−</button>
                <input type="number"
                    id="oh-troop-${escapeHTML(u.id)}"
                    class="oh-unit-input"
                    value="0"
                    min="0"
                    data-unit-id="${escapeHTML(u.id)}"
                >
                <button type="button" class="oh-step-btn oh-step-up" data-target="oh-troop-${escapeHTML(u.id)}" data-dir="1">+</button>
            </div>
            <div class="oh-smithy-row">
                <div class="oh-stepper">
                    <button type="button" class="oh-step-btn oh-step-down" data-target="oh-smithy-${escapeHTML(u.id)}" data-dir="-1">−</button>
                    <input type="number"
                        id="oh-smithy-${escapeHTML(u.id)}"
                        class="oh-smithy-input"
                        value="0"
                        min="0"
                        max="20"
                        title="Smithy upgrade level (0-20)"
                    >
                    <button type="button" class="oh-step-btn oh-step-up" data-target="oh-smithy-${escapeHTML(u.id)}" data-dir="1">+</button>
                </div>
            </div>
        </div>
    `).join('');

    grid.addEventListener('input', (e) => {
        const unitInput = e.target.closest('.oh-unit-input');
        const smithyInput = e.target.closest('.oh-smithy-input');
        if (!unitInput && !smithyInput) return;

        if (unitInput) {
            const cell = unitInput.closest('.oh-unit-cell');
            const count = parseInt(unitInput.value) || 0;
            cell.classList.toggle('has-units', count > 0);
        }

        saveSettings();
        renderResults();
    });

    grid.addEventListener('click', (e) => {
        const btn = e.target.closest('.oh-step-btn');
        if (!btn) return;
        const input = document.getElementById(btn.dataset.target);
        if (!input) return;
        const dir = parseInt(btn.dataset.dir);
        const min = parseInt(input.min) || 0;
        const max = input.max !== '' ? parseInt(input.max) : Infinity;
        const cur = parseInt(input.value) || 0;
        input.value = Math.max(min, Math.min(max, cur + dir));
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

function createUI() {
    if (document.getElementById('oasis-hunter-panel')) return;

    const div = document.createElement('div');
    div.id = 'oasis-hunter-panel';
    div.innerHTML = `
        <div class="oh-header">
            <span class="oh-header-title">🏹 Oasis Hunter</span>
            <button id="oh-collapse" class="oh-collapse-btn" title="Collapse">−</button>
        </div>

        <div id="oh-body">
            <div class="oh-section">
                <div class="oh-section-label">VILLAGE &amp; SCAN</div>
                <select id="oh-village-select" class="oh-select">
                    <option value="">Loading...</option>
                </select>
                <div class="oh-row">
                    <label>Mode</label>
                    <select id="oh-mode" class="oh-select-sm">
                        <option value="GRID">Grid (Discovery)</option>
                        <option value="DB">Database (Update)</option>
                    </select>
                </div>
                <div class="oh-row">
                    <label>Sort By</label>
                    <select id="oh-sort-order" class="oh-select-sm">
                        <option value="rpm">⚡ RPM</option>
                        <option value="res">📦 Resources</option>
                        <option value="score">⭐ Score</option>
                        <option value="dist">📏 Distance</option>
                    </select>
                </div>
                <div class="oh-row"><label>Radius</label><input type="number" id="oh-radius" value="30" class="oh-input"></div>
                <div class="oh-row"><label>Center</label><input type="text" id="oh-coords" placeholder="0|0" class="oh-input"></div>
            </div>

            <div class="oh-tabs">
                <button class="oh-tab active" data-tab="hero">Hero</button>
                <button class="oh-tab" data-tab="troops">Troops</button>
            </div>

            <div class="oh-tab-content" id="oh-tab-hero">
                <div class="oh-section">
                    <div class="oh-section-header">
                        <span class="oh-section-label">HERO STATS</span>
                        <button id="oh-sync-hero" class="oh-btn-mini">Auto-Fetch</button>
                    </div>
                    <input type="hidden" id="oh-hero-off" value="2500">
                    <input type="hidden" id="oh-dmg-red" value="0">
                    <input type="hidden" id="oh-speed" value="7">
                    <div class="oh-row"><label>Health %</label><input type="number" id="oh-max-hp" value="100" min="1" max="100" class="oh-input oh-input-warn"></div>
                    <div class="oh-row"><label>TS Level</label><input type="number" id="oh-ts-lvl" value="0" max="20" class="oh-input"></div>
                </div>
            </div>

            <div class="oh-tab-content" id="oh-tab-troops" style="display:none">
                <div id="oh-troop-warn" class="oh-warn-banner" style="display:none">
                    Tribe not detected. Visit your profile page first.
                </div>
                <div class="oh-tribe-row">
                    <div id="oh-tribe-badge" class="oh-tribe-badge" style="display:none"></div>
                    <button id="oh-fetch-troops" class="oh-btn-mini" style="display:none">Fetch Troops</button>
                    <button id="oh-clear-troops" class="oh-btn-mini oh-btn-mini-dim" style="display:none">None</button>
                </div>
                <div class="oh-row" id="oh-preview-unit-row" style="display:none">
                    <label>Preview</label>
                    <select id="oh-preview-unit" class="oh-select-sm">
                        <option value="fastest">Fastest unit</option>
                    </select>
                </div>
                <div id="oh-unit-grid" class="oh-unit-grid"></div>
            </div>

            <div class="oh-actions">
                <button id="oh-start-btn" disabled class="oh-btn oh-btn-primary">Move Map to Unlock</button>
                <button id="oh-stop-btn" class="oh-btn oh-btn-danger">Stop</button>
                <div class="oh-action-row">
                    <button id="oh-clear-db" class="oh-btn oh-btn-sm">Clear</button>
                    <button id="oh-errors-btn" class="oh-btn oh-btn-sm oh-btn-warn">Errors</button>
                    <button id="oh-view-db" class="oh-btn oh-btn-sm oh-btn-blue">View DB</button>
                    <span id="oh-db-count" class="oh-db-count">0</span>
                </div>
            </div>

            <div id="oh-status" class="oh-status">Waiting for map...</div>
            <div id="oh-results-container" class="oh-results"></div>

            <div class="oh-debug-toggle">
                <button id="oh-debug-btn" class="oh-btn-link">dbg</button>
            </div>
            <div id="oh-debug-area" class="oh-debug-area" style="display:none">
                <textarea id="oh-debug-log" class="oh-debug-log" readonly></textarea>
            </div>
        </div>

        <div id="oh-db-modal" class="oh-modal">
            <div class="oh-modal-header">
                <span id="oh-modal-title" class="oh-modal-title">DATABASE</span>
                <button class="oh-modal-close" id="oh-db-close">✕</button>
            </div>
            <div id="oh-db-list" class="oh-modal-list"></div>
        </div>
    `;
    document.body.appendChild(div);

    const coordsInput = document.getElementById('oh-coords');

    // Auto-select current village and set coords
    updateVillageDropdown();
    buildUnitGrid();

    document.getElementById('oh-collapse').addEventListener('click', () => {
        const body = document.getElementById('oh-body');
        const btn = document.getElementById('oh-collapse');
        const collapsed = body.style.display === 'none';
        body.style.display = collapsed ? '' : 'none';
        btn.textContent = collapsed ? '−' : '+';
    });

    div.querySelector('.oh-tabs').addEventListener('click', (e) => {
        const btn = e.target.closest('.oh-tab');
        if (!btn) return;
        div.querySelectorAll('.oh-tab').forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.tab;
        document.getElementById('oh-tab-hero').style.display = tab === 'hero' ? '' : 'none';
        document.getElementById('oh-tab-troops').style.display = tab === 'troops' ? '' : 'none';
        saveSettings();
        renderResults();
    });

    const vSelect = document.getElementById('oh-village-select');
    vSelect.addEventListener('change', () => {
        if (vSelect.value && vSelect.value.includes('|')) {
            coordsInput.value = escapeHTML(vSelect.value);
            saveSettings();
            renderResults();
        }
    });

    coordsInput.addEventListener('input', () => { vSelect.value = ''; });

    const settingIds = [
        'oh-radius', 'oh-max-hp',
        'oh-ts-lvl', 'oh-coords', 'oh-mode', 'oh-sort-order'
    ];
    settingIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => { saveSettings(); renderResults(); });
            el.addEventListener('change', () => { saveSettings(); renderResults(); });
        }
    });

    document.getElementById('oh-debug-btn').addEventListener('click', () => {
        const area = document.getElementById('oh-debug-area');
        area.style.display = area.style.display === 'none' ? '' : 'none';
    });

    document.getElementById('oh-start-btn').onclick = startScan;
    document.getElementById('oh-stop-btn').onclick = stopScan;
    document.getElementById('oh-clear-db').onclick = clearDatabase;
    document.getElementById('oh-errors-btn').onclick = showErrors;
    document.getElementById('oh-view-db').onclick = viewDatabase;
    document.getElementById('oh-db-close').onclick = closeDatabaseView;

    // Auto-fetch hero stats on UI creation
    document.getElementById('oh-sync-hero').onclick = syncHeroStats;
    syncHeroStats();

    injectBridge();
    loadSettings();
    loadDatabase();
    loadScanData();
}
