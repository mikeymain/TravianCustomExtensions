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

            const match = coordText.match(/\(?\s*([−-]?\d+)\s*[|/]\s*([−-]?\d+)\s*\)?/);
            if (match) {
                let x = parseInt(match[1].replace('−', '-'));
                let y = parseInt(match[2].replace('−', '-'));
                if (!isNaN(x) && !isNaN(y)) {
                    villages.push({ name: nameText, x: x, y: y });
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
    let html = '<option value="">-- Select Village --</option>';

    if (villages.length === 0) {
        html += '<option value="" disabled>⚠️ No villages found</option>';
    } else {
        villages.forEach(v => {
            html += `<option value="${escapeHTML(v.x)}|${escapeHTML(v.y)}">🏠 ${escapeHTML(v.name)} (${escapeHTML(v.x)}|${escapeHTML(v.y)})</option>`;
        });
    }
    vSelect.innerHTML = html;
}

function prefillTroopsFromStorage(villageName) {
    if (!villageName) return;
    browser.storage.local.get('villageTroops').then(data => {
        const villTroops = (data.villageTroops || {})[villageName];
        if (!villTroops) return;

        const tribeId = detectTribe();
        if (!tribeId || !TROOP_DATA[tribeId]) return;

        TROOP_DATA[tribeId].units.forEach(unit => {
            const uX = parseInt(unit.id.substring(1));
            const storageKey = `${Math.ceil(uX / 10)}-${((uX - 1) % 10) + 1}`;
            const count = villTroops[storageKey] || 0;
            const input = document.getElementById(`oh-troop-${unit.id}`);
            if (!input) return;
            input.value = count;
            input.closest('.oh-unit-cell')?.classList.toggle('has-units', count > 0);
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

    if (!tribeId || !TROOP_DATA[tribeId]) {
        warn.style.display = '';
        badge.style.display = 'none';
        grid.innerHTML = '';
        return;
    }

    warn.style.display = 'none';
    const tribe = TROOP_DATA[tribeId];
    badge.textContent = tribe.name;
    badge.style.display = '';

    grid.innerHTML = tribe.units.map(u => `
        <div class="oh-unit-cell" data-unit-id="${escapeHTML(u.id)}">
            <span class="oh-unit-name">${escapeHTML(u.name)}</span>
            <input type="number"
                id="oh-troop-${escapeHTML(u.id)}"
                class="oh-unit-input"
                value="0"
                min="0"
                data-unit-id="${escapeHTML(u.id)}"
            >
        </div>
    `).join('');

    grid.addEventListener('input', (e) => {
        const input = e.target.closest('.oh-unit-input');
        if (!input) return;
        const cell = input.closest('.oh-unit-cell');
        const count = parseInt(input.value) || 0;
        cell.classList.toggle('has-units', count > 0);
        saveSettings();
        renderResults();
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
                    <div class="oh-row"><label>Offense</label><input type="number" id="oh-hero-off" value="2500" class="oh-input"></div>
                    <div class="oh-row"><label>Dmg Reduct</label><input type="number" id="oh-dmg-red" value="0" class="oh-input"></div>
                    <div class="oh-row"><label>Health %</label><input type="number" id="oh-max-hp" value="100" min="1" max="100" class="oh-input oh-input-warn"></div>
                    <div class="oh-row"><label>Speed</label><input type="number" id="oh-speed" value="7" class="oh-input"></div>
                    <div class="oh-row"><label>TS Level</label><input type="number" id="oh-ts-lvl" value="0" max="20" class="oh-input"></div>
                </div>
            </div>

            <div class="oh-tab-content" id="oh-tab-troops" style="display:none">
                <div id="oh-troop-warn" class="oh-warn-banner" style="display:none">
                    Tribe not detected. Visit your profile page first.
                </div>
                <div id="oh-tribe-badge" class="oh-tribe-badge" style="display:none"></div>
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
    const xIn = document.getElementById('xCoordInputMap');
    const yIn = document.getElementById('yCoordInputMap');
    if (xIn && yIn) {
        coordsInput.value = `${escapeHTML(xIn.value)}|${escapeHTML(yIn.value)}`;
    } else {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('x') && urlParams.has('y')) {
            coordsInput.value = `${escapeHTML(urlParams.get('x'))}|${escapeHTML(urlParams.get('y'))}`;
        }
    }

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
            const [vx, vy] = vSelect.value.split('|').map(n => parseInt(n) || 0);
            const vMatch = getVillages().find(v => v.x === vx && v.y === vy);
            if (vMatch) prefillTroopsFromStorage(vMatch.name);
        }
    });

    coordsInput.addEventListener('input', () => { vSelect.value = ''; });

    const settingIds = [
        'oh-radius', 'oh-hero-off', 'oh-dmg-red', 'oh-max-hp',
        'oh-ts-lvl', 'oh-speed', 'oh-coords', 'oh-mode', 'oh-sort-order'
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
    document.getElementById('oh-sync-hero').onclick = syncHeroStats;

    injectBridge();
    loadSettings();
    loadDatabase();
    loadScanData();
}
