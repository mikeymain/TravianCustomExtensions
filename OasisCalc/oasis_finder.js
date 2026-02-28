/**
 * TRAVIAN OASIS HUNTER (FIREFOX EDITION)
 * Refactored for Enterprise Standards: Security, Performance, and Encapsulation
 */
(() => {
    // ==========================================
    // 1. CONFIGURATION & CONSTANTS
    // ==========================================

    const MAP_SIZE = 401; 
    const OASIS_BASE_DEF = 10;
    
    // Scoped Storage Keys to prevent multi-server bleeding
    const STORAGE_KEY = "OH_DB_" + window.location.hostname; 
    const SCAN_DATA_KEY = "OH_LAST_SCAN_" + window.location.hostname; 
    const SETTINGS_KEY = "OH_SETTINGS_" + window.location.hostname; 

    // Centralized Regex for performance (Compiled once)
    const UNIT_REGEX = /u(\d+)["'].*?class=["']val(?:ue)?\s*["']>(\d+)/g;

    const ANIMAL_STATS = {
        31: { name: "Rat",       def: 20,  xp: 1,  res: 160 },
        32: { name: "Spider",    def: 40,  xp: 1,  res: 160 },
        33: { name: "Snake",     def: 60,  xp: 1,  res: 160 },
        34: { name: "Bat",       def: 50,  xp: 1,  res: 160 },
        35: { name: "Wild Boar", def: 33,  xp: 2,  res: 320 },
        36: { name: "Wolf",      def: 70,  xp: 2,  res: 320 },
        37: { name: "Bear",      def: 200, xp: 3,  res: 480 },
        38: { name: "Crocodile", def: 240, xp: 3,  res: 480 },
        39: { name: "Tiger",     def: 250, xp: 3,  res: 480 },
        40: { name: "Elephant",  def: 520, xp: 5,  res: 800 }
    };

    const TROOP_UNIT_COST = (arr) => arr.reduce((a, b) => a + b, 0);

    const TROOP_DATA = {
        1: {
            name: 'Romans',
            units: [
                { id: 'u1',  name: 'Legionnaire',          atk: 40,  spd: 6,  carry: 50,  cost: [120, 100, 150, 30] },
                { id: 'u3',  name: 'Imperian',              atk: 70,  spd: 7,  carry: 50,  cost: [150, 160, 210, 80] },
                { id: 'u5',  name: 'Equites Imperatoris',   atk: 120, spd: 14, carry: 100, cost: [550, 440, 320, 100] },
                { id: 'u6',  name: 'Equites Caesaris',      atk: 180, spd: 10, carry: 70,  cost: [550, 640, 800, 180] },
            ]
        },
        2: {
            name: 'Teutons',
            units: [
                { id: 'u11', name: 'Clubswinger',      atk: 40,  spd: 5,  carry: 60,  cost: [95,  75,  40,  40] },
                { id: 'u13', name: 'Axeman',           atk: 60,  spd: 6,  carry: 50,  cost: [130, 120, 170, 70] },
                { id: 'u15', name: 'Paladin',          atk: 55,  spd: 10, carry: 110, cost: [370, 270, 290, 75] },
                { id: 'u16', name: 'Teutonic Knight',  atk: 150, spd: 9,  carry: 80,  cost: [450, 515, 480, 80] },
            ]
        },
        3: {
            name: 'Gauls',
            units: [
                { id: 'u22', name: 'Swordsman',          atk: 65,  spd: 6,  carry: 45,  cost: [140, 150, 185, 60] },
                { id: 'u24', name: 'Theutates Thunder',  atk: 100, spd: 19, carry: 75,  cost: [350, 450, 230, 60] },
                { id: 'u25', name: 'Druidrider',         atk: 45,  spd: 16, carry: 35,  cost: [360, 330, 280, 120] },
                { id: 'u26', name: 'Haeduan',            atk: 140, spd: 13, carry: 65,  cost: [500, 620, 675, 170] },
            ]
        }
    };

    // Global State isolated within IIFE
    let isScanning = false;
    let requestBlueprint = null;
    let resultsMap = new Map(); 
    let knownOases = new Set(); 
    let scannedKeys = new Set();
    let skippedOases = []; 
    let failedBlocks = []; 

    let stats = { 
        tilesChecked: 0, 
        skippedBlocks: 0, 
        ghostBlocks: 0,
        totalExpected: 0, 
        validScanned: 0   
    };

    let tickerWorker = null;
    let screenLock = null;
    let mapState = 'IDLE'; 

    // Utility: XSS Prevention
    const escapeHTML = (str) => {
        return String(str).replace(/[&<>'"]/g, 
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag])
        );
    };

    function detectTribe() {
        // Strategy 1: JS globals
        try {
            const id = Number(
                window.Travian?.Game?.tribe ||
                window.Travian?.gameData?.tribe ||
                window.gameData?.tribe
            );
            if (id >= 1 && id <= 3) return id;
        } catch (_) {}

        // Strategy 2: inline script pattern matching
        const patterns = [
            /["']?tribe["']?\s*[:=]\s*([123])/,
            /["']?tribeId["']?\s*[:=]\s*([123])/,
            /playerTribe\s*[:=]\s*([123])/
        ];
        for (const script of document.querySelectorAll('script:not([src])')) {
            for (const pat of patterns) {
                const m = script.textContent.match(pat);
                if (m) return Number(m[1]);
            }
        }

        // Strategy 3: unit CSS class counting
        const counts = { 1: 0, 2: 0, 3: 0 };
        document.querySelectorAll('[class*="u1"], [class*="u2"], [class*="u3"]').forEach(el => {
            const m = el.className.match(/\bu([123])\d\b/);
            if (m) counts[Number(m[1])]++;
        });
        let best = null, bestCount = 0;
        for (const [id, count] of Object.entries(counts)) {
            if (Number(count) > bestCount) { best = Number(id); bestCount = Number(count); }
        }
        if (best) return best;

        // Strategy 4: profile sidebar
        const profileEl = document.querySelector('.playerProfile .tribe, .details .tribe, #profile .tribe');
        if (profileEl) {
            const t = profileEl.textContent.toLowerCase();
            if (t.includes('roman')) return 1;
            if (t.includes('teuton')) return 2;
            if (t.includes('gaul')) return 3;
        }

        return null;
    }

    function debug(cat, msg) {
        console.log(`%c[OH-${cat}]`, 'color: #4ade80; font-weight: bold;', msg);
    }

    // ==========================================
    // 2. NETWORK INTERCEPTOR & BRIDGE
    // ==========================================
    function injectBridge() {
        const script = document.createElement('script');
        script.textContent = `
        (function() {
            const originalOpen = XMLHttpRequest.prototype.open;
            const originalSend = XMLHttpRequest.prototype.send;

            XMLHttpRequest.prototype.open = function(method, url) {
                this._url = url;
                return originalOpen.apply(this, arguments);
            };

            XMLHttpRequest.prototype.send = function(body) {
                if (this._url && (this._url.includes('mapPosition') || this._url.includes('map/position'))) {
                    window.postMessage({ 
                        type: 'OH_BLUEPRINT_CAPTURE', 
                        data: { url: this._url, bodySample: body, timestamp: Date.now() }
                    }, '*');
                }
                return originalSend.apply(this, arguments);
            };

            window.addEventListener('message', function(e) {
                if (e.data && e.data.type === 'OH_CMD' && e.data.action === 'move') {
                    try {
                        const map = window.Travian.Game.Map;
                        const x = parseInt(e.data.x);
                        const y = parseInt(e.data.y);

                        if (e.data.force) {
                            map.loading = false;
                            if (map.updater) map.updater.loading = false;
                        }

                        if (map.loading && !e.data.force) {
                            window.postMessage({ type: 'OH_ACK', status: 'BUSY' }, '*');
                            return;
                        }

                        if (typeof map.moveTo === 'function') map.moveTo(x, y);
                        else if (typeof map.setPosition === 'function') map.setPosition(x, y);
                        
                        window.postMessage({ type: 'OH_ACK', status: 'OK' }, '*');
                    } catch(err) {
                        window.postMessage({ type: 'OH_ACK', status: 'ERROR' }, '*');
                    }
                }
            });
        })();
        `;
        (document.head || document.documentElement).appendChild(script);
        script.remove();
    }

    window.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'OH_BLUEPRINT_CAPTURE') {
            requestBlueprint = e.data.data;
            if (!isScanning) {
                const startBtn = document.getElementById('oh-start-btn');
                if(startBtn) {
                    startBtn.disabled = false;
                    startBtn.innerText = "Start Scan";
                    document.getElementById('oh-status').innerText = "✅ Blueprint Ready.";
                }
            }
        }
        if (e.data && e.data.type === 'OH_ACK') {
            mapState = e.data.status; 
        }
    });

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

    function log(msg) {
        const el = document.getElementById('oh-debug-log');
        if (el) el.value = `> ${escapeHTML(msg)}\n` + el.value;
    }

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
        });
    }

    // ==========================================
    // 4.5. AUTO-SYNC HERO STATS (IFRAME STRATEGY)
    // ==========================================
    async function syncHeroStats() {
        const syncBtn = document.getElementById('oh-sync-hero');
        if (syncBtn) {
            syncBtn.innerText = "🔄 Syncing...";
            syncBtn.disabled = true;
        }

        // Clean up any lingering iframe from a past attempt
        let iframe = document.getElementById('oh-hero-iframe');
        if (iframe) document.body.removeChild(iframe);

        try {
            // Invisible Iframe to bypass anti-bot, fetch CORS, and Cloudflare protections
            iframe = document.createElement('iframe');
            iframe.id = 'oh-hero-iframe';
            iframe.style.display = 'none';
            iframe.src = '/hero/attributes';
            
            const loadPromise = new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error("Timeout loading hero page.")), 15000);
                
                iframe.onload = () => {
                    clearTimeout(timer);
                    resolve();
                };
                
                iframe.onerror = () => {
                    clearTimeout(timer);
                    reject(new Error("Browser blocked the hidden iframe."));
                };
            });

            document.body.appendChild(iframe);
            await loadPromise;
            
            // Give Travian's React Engine 800ms to paint the stats into the DOM
            await sleep(800); 

            // Pull the document natively from the hidden window
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            let dataFound = false;

            // 1. Extract Health
            const healthIcon = doc.querySelector('.attributeHealth_medium');
            if (healthIcon) {
                let el = healthIcon.parentElement.nextElementSibling;
                while(el) {
                    if (el.classList.contains('value')) {
                        const hp = parseInt(el.innerText.replace(/\D/g, ''));
                        if (!isNaN(hp)) { 
                            // Subtracts 5 HP for a safety buffer, ensuring it doesn't drop below 1
                            document.getElementById('oh-max-hp').value = Math.max(1, hp - 8); 
                            dataFound = true; 
                        }
                        break;
                    }
                    el = el.nextElementSibling;
                }
            }

            // 2. Extract Speed
            const speedIcon = doc.querySelector('.attributeSpeed_medium');
            if (speedIcon) {
                let el = speedIcon.parentElement.nextElementSibling;
                if (el && el.classList.contains('speedValue')) {
                    const spd = parseInt(el.innerText.replace(/\D/g, ''));
                    if (!isNaN(spd)) {
                        document.getElementById('oh-speed').value = spd;
                        dataFound = true;
                    }
                }
            }

            // 3. Extract Fighting Strength (Hero Offense)
            const strIcon = doc.querySelector('.attributeStrength_medium');
            if (strIcon) {
                let el = strIcon.parentElement.nextElementSibling;
                while(el) {
                    if (el.classList.contains('inputRatio')) {
                        const denom = el.querySelector('.denominator .value');
                        if (denom) {
                            const off = parseInt(denom.innerText.replace(/\D/g, ''));
                            if (!isNaN(off)) {
                                document.getElementById('oh-hero-off').value = off;
                                dataFound = true;
                            }
                        }
                        break;
                    }
                    el = el.nextElementSibling;
                }
            }

            // 4. Extract Damage Reduction
            const benefits = doc.querySelectorAll('.heroEquipmentBenefits .benefit');
            let foundDmgRed = false;
            benefits.forEach(b => {
                const text = b.innerText.toLowerCase();
                if (text.includes('damage reduction')) {
                    const dmg = parseInt(text.replace(/\D/g, ''));
                    if (!isNaN(dmg)) {
                        document.getElementById('oh-dmg-red').value = dmg;
                        foundDmgRed = true;
                        dataFound = true;
                    }
                }
            });
            if (!foundDmgRed) document.getElementById('oh-dmg-red').value = 0; 

            if (!dataFound) {
                throw new Error("Stats not found. Page might still be loading or DOM layout changed.");
            }

            saveSettings();
            if (typeof renderResults === 'function') renderResults();

            if (syncBtn) {
                syncBtn.innerText = "✅ Synced!";
                syncBtn.title = "Successfully synced from hidden iframe";
                setTimeout(() => {
                    syncBtn.innerText = "🔄 Auto-Fetch";
                    syncBtn.disabled = false;
                }, 2000);
            }

        } catch (error) {
            console.error("[OH] Hero Sync Error:", error.message);
            if (syncBtn) {
                syncBtn.innerText = "❌ Sync Failed";
                syncBtn.title = error.message; // Hover to see the error message
                setTimeout(() => {
                    syncBtn.innerText = "🔄 Auto-Fetch";
                    syncBtn.disabled = false;
                }, 3000);
            }
        } finally {
            // Always safely remove the invisible iframe so we don't hog memory
            if (iframe && iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }
    }

    // ==========================================
    // 5. SMART MOVE & HELPER
    // ==========================================
    function calculateTotalExpectedTiles(cx, cy, radius) {
        let count = 0;
        for (let x = -radius; x <= radius; x++) {
            for (let y = -radius; y <= radius; y++) {
                if (Math.sqrt(x*x + y*y) <= radius) {
                    count++;
                }
            }
        }
        return count;
    }

    async function safeMoveTo(x, y) {
        let attempts = 0;
        while (attempts < 10) { 
            mapState = 'UNKNOWN';
            let forceReset = (attempts > 3);
            window.postMessage({ type: 'OH_CMD', action: 'move', x: x, y: y, force: forceReset }, '*');
            
            let ackWait = 0;
            while (mapState === 'UNKNOWN' && ackWait < 20) { 
                await sleep(50);
                ackWait++;
            }

            if (mapState === 'OK') return true;
            await sleep(500); 
            attempts++;
        }
        return false;
    }

    // ==========================================
    // 6. SCANNER ENGINE
    // ==========================================
    async function startScan() {
        if (!requestBlueprint) {
            alert("Please move the map first.");
            return;
        }

        saveSettings(); 

        const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
        const cX = centerVal[0] || 0;
        const cY = centerVal[1] || 0;
        const mode = document.getElementById('oh-mode').value;
        
        await safeMoveTo(cX, cY);
        await sleep(1000); 

        if ('wakeLock' in navigator) {
            try { screenLock = await navigator.wakeLock.request('screen'); } catch (e) {}
        }

        isScanning = true;
        resultsMap.clear();
        scannedKeys.clear();
        failedBlocks = [];
        skippedOases = [];
        
        const radius = parseInt(document.getElementById('oh-radius').value) || 20;
        
        stats = { 
            tilesChecked: 0, 
            skippedBlocks: 0, 
            ghostBlocks: 0,
            totalExpected: calculateTotalExpectedTiles(cX, cY, radius),
            validScanned: 0
        };
        
        document.getElementById('oh-results-container').innerHTML = '';
        document.getElementById('oh-start-btn').style.display = 'none';
        document.getElementById('oh-stop-btn').style.display = 'block';
        updateStatusText();
        
        const settings = { radius: radius, center: [cX, cY] };
        let targets = [];

        if (mode === 'DB') {
            log(`Mode: DB Update (${knownOases.size} items)`);
            if (knownOases.size === 0) {
                alert("Database is empty!");
                stopScan();
                return;
            }
            
            let filteredCount = 0;
            knownOases.forEach(key => {
                const [ox, oy] = key.split('|').map(Number);
                let dx = Math.abs(ox - cX);
                let dy = Math.abs(oy - cY);
                if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
                if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
                const dist = Math.sqrt(dx*dx + dy*dy);

                if (dist <= settings.radius) {
                    targets.push({ x: ox, y: oy });
                    filteredCount++;
                }
            });
            
            if(targets.length === 0) {
                log("No DB entries within radius.");
                stopScan();
                return;
            }
            log(`Scanning ${filteredCount} known locations...`);

        } else {
            log(`Mode: GRID Discovery (R=${settings.radius})`);
            const blockSize = 20;
            const startX = Math.floor((cX - settings.radius) / blockSize) * blockSize;
            const endX = Math.ceil((cX + settings.radius) / blockSize) * blockSize;
            const startY = Math.floor((cY - settings.radius) / blockSize) * blockSize;
            const endY = Math.ceil((cY + settings.radius) / blockSize) * blockSize;

            for (let x = startX; x <= endX; x += blockSize) {
                for (let y = startY; y <= endY; y += blockSize) {
                    let bCx = x + 10;
                    let bCy = y + 10;
                    let dx = Math.abs(bCx - cX);
                    let dy = Math.abs(bCy - cY);
                    if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
                    if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
                    
                    if (Math.sqrt(dx*dx + dy*dy) <= settings.radius + 20) {
                        targets.push({ x, y });
                    }
                }
            }
        }

        targets.sort((a, b) => {
            const distA = Math.sqrt(Math.pow(a.x - cX, 2) + Math.pow(a.y - cY, 2));
            const distB = Math.sqrt(Math.pow(b.x - cX, 2) + Math.pow(b.y - cY, 2));
            return distA - distB;
        });

        const totalPasses = (mode === 'GRID') ? 3 : 1;

        const workerBlob = new Blob([`setInterval(() => postMessage('tick'), 1000);`], { type: 'application/javascript' });
        tickerWorker = new Worker(URL.createObjectURL(workerBlob));
        tickerWorker.onmessage = () => {}; 

        for (let pass = 1; pass <= totalPasses; pass++) {
            if (!isScanning) break;
            if (totalPasses > 1) {
                log(`>>> PASS ${pass} / ${totalPasses} <<<`);
            }

            for (const t of targets) {
                if (!isScanning) break;

                let x2 = mode === 'DB' ? t.x : t.x + 19;
                let y2 = mode === 'DB' ? t.y : t.y + 19;

                const moved = await safeMoveTo(t.x, t.y);
                
                if (moved) {
                    await sleep(1000); 
                    try {
                        await processBlock(t.x, x2, t.y, y2, cX, cY, settings.radius);
                    } catch (e) { console.error(e); }
                } else {
                    log(`Skipped ${t.x}|${t.y} (Frozen)`);
                    failedBlocks.push({x: t.x, y: t.y}); 
                }

                renderResults();
            }
            if (pass < totalPasses) await sleep(2000); 
        }

        stopScan();
    }

    async function processBlock(x0, x1, y0, y1, cX, cY, radius) {
        let attempts = 0;
        const maxRetries = 3; 

        while (attempts < maxRetries && isScanning) {
            attempts++;
            try {
                const data = await fetchMapData(x0, x1, y0, y1);
                
                if (data && data.length > 0) {
                    let entityCount = 0;
                    data.forEach(t => {
                        const text = t.text || t.t || "";
                        if (t.uid || text.includes("Player") || text.includes("oasis") || text.includes("%")) {
                            entityCount++;
                        }
                    });

                    if (entityCount === 0) {
                        stats.ghostBlocks++;
                        throw new Error("Ghost");
                    }

                    stats.tilesChecked += data.length;
                    analyzeTiles(data, cX, cY, radius);
                    updateStatusText();
                    return true; 
                } 
                throw new Error("Empty");
            } catch (e) {
                if (e.message.includes("Ghost")) {
                    await sleep(5000); 
                } else {
                    await sleep(200);
                }
            }
        }
        stats.skippedBlocks++;
        failedBlocks.push({x: x0, y: y0});
        updateStatusText();
        return false;
    }

    async function fetchMapData(x0, x1, y0, y1) {
        const bp = requestBlueprint; 
        let payload = JSON.parse(bp.bodySample);
        
        if (payload.data && payload.data[0]) {
            const template = payload.data[0];
            payload.data = [];
            const newBlock = structuredClone(template); // Replaced JSON parse duplication
            if (newBlock.position) {
                newBlock.position.x0 = x0;
                newBlock.position.x1 = x1;
                newBlock.position.y0 = y0;
                newBlock.position.y1 = y1;
            }
            payload.data.push(newBlock);
        }

        const freshUrl = `${bp.url}${bp.url.includes('?') ? '&' : '?'}_ts=${Date.now()}`;
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), 8000);

        try {
            const res = await fetch(freshUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                body: JSON.stringify(payload),
                credentials: 'include',
                signal: controller.signal
            });
            clearTimeout(id);
            const json = await res.json();
            return extractTileArray(json);
        } catch (err) {
            clearTimeout(id);
            throw err;
        }
    }

    function extractTileArray(obj) {
        if (!obj) return [];
        if (Array.isArray(obj) && obj.length > 0 && obj[0].position) return obj;
        if (typeof obj === 'object') {
            if (obj.tiles) return extractTileArray(obj.tiles);
            if (obj.data) return extractTileArray(obj.data);
            if (obj.response) return extractTileArray(obj.response);
        }
        return [];
    }

    // ==========================================
    // 7. ANALYSIS LOGIC
    // ==========================================

    function analyzeTiles(tiles, cX, cY, radius) {
        let dbUpdated = false;

        tiles.forEach(tile => {
            if (!tile.position) return;
            let rawX = parseInt(tile.position.x);
            let rawY = parseInt(tile.position.y);

            let normX = rawX, normY = rawY;
            const limit = Math.floor(MAP_SIZE / 2);
            while (normX > limit) normX -= MAP_SIZE;
            while (normX < -limit) normX += MAP_SIZE;
            while (normY > limit) normY -= MAP_SIZE;
            while (normY < -limit) normY += MAP_SIZE;

            const key = `${normX}|${normY}`;
            
            const isNew = !scannedKeys.has(key);
            if (isNew) scannedKeys.add(key);

            if (isNew && cX !== undefined && cX !== null) {
                let dx = Math.abs(normX - cX);
                let dy = Math.abs(normY - cY);
                if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
                if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
                if (Math.sqrt(dx*dx + dy*dy) <= radius) {
                    stats.validScanned++;
                }
            }

            const text = tile.text || tile.t || "";
            const title = tile.title || "";
            const isOasis = title.includes("{k.fo}") || text.toLowerCase().includes("oasis") || text.includes("%");
            
            if (!isOasis && !text.match(/u\d+.*val/)) return; 

            if (!knownOases.has(key)) {
                knownOases.add(key);
                dbUpdated = true;
            }

            if ((tile.uid && tile.uid > 0) || text.includes("Player:") || text.includes("Alliance:")) return;

            const unitsFound = [];
            let match;
            
            // Reusing centralized regex to prevent memory thrashing
            UNIT_REGEX.lastIndex = 0; 
            while ((match = UNIT_REGEX.exec(text)) !== null) {
                const uId = parseInt(match[1]);
                const count = parseInt(match[2]);
                if (ANIMAL_STATS[uId]) {
                    unitsFound.push({ id: uId, count: count });
                }
            }

            if(unitsFound.length === 0) return;

            resultsMap.set(key, { x: normX, y: normY, animals: unitsFound });
        });

        if (dbUpdated) saveDatabase();
        if (resultsMap.size % 20 === 0) saveScanData();
    }

    function calculateMetrics(oasis, s) {
        let dx = Math.abs(oasis.x - s.cx);
        let dy = Math.abs(oasis.y - s.cy);
        if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
        if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
        const dist = Math.sqrt(dx*dx + dy*dy);

        let totalDef = 0;
        oasis.animals.forEach(u => totalDef += (ANIMAL_STATS[u.id].def * u.count));
        
        const finalDef = totalDef + OASIS_BASE_DEF;
        const heroOff = Math.max(1, s.heroOff);
        const isHeroStronger = heroOff > finalDef;
        const ratio = isHeroStronger ? (finalDef / heroOff) : (heroOff / finalDef);
        const L = Math.pow(ratio, 1.5);
        const NKP = isHeroStronger ? (1 / (1 + L)) : (L / (1 + L));

        let realizedRes = 0, realizedXP = 0;
        oasis.animals.forEach(u => {
            const stats = ANIMAL_STATS[u.id];
            const killed = Math.round(u.count * NKP);
            realizedRes += (stats.res * killed);
            realizedXP += (stats.xp * killed);
        });

        let hpLoss = isHeroStronger ? (100 * L / (1 + L)) : (100 * (1 - (L / (1 + L))));
        hpLoss = Math.max(0, Math.min(100, hpLoss - s.dmgRed));

        let timeHours = 0;
        if (dist <= 20) timeHours = dist / s.speed;
        else timeHours = (20 / s.speed) + ((dist - 20) / (s.speed * (1 + 0.1 * s.tsLvl)));
        
        const roundTripMinutes = Math.max(1, Math.round(timeHours * 60) * 2);
        const rpm = realizedRes / roundTripMinutes;

        const hpPenalty = 1 + Math.pow(hpLoss / 100, 2);
        const finalScore = realizedRes / (roundTripMinutes * hpPenalty);

        return {
            dist: dist.toFixed(1),
            res: realizedRes,
            rpm: rpm,
            xp: realizedXP,
            hp: hpLoss.toFixed(0),
            time: (timeHours*60).toFixed(1),
            score: finalScore,
            grade: ''
        };
    }

    function calculateTroopMetrics(oasis, troopUnits, cx, cy, tsLvl) {
        let dx = Math.abs(oasis.x - cx);
        let dy = Math.abs(oasis.y - cy);
        if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
        if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        let totalAtk = 0;
        troopUnits.forEach(({ unit, count }) => { totalAtk += unit.atk * count; });

        if (totalAtk === 0) return null;

        let totalDef = 0;
        oasis.animals.forEach(u => { totalDef += ANIMAL_STATS[u.id].def * u.count; });
        const oasisDef = totalDef + OASIS_BASE_DEF;

        const stronger = totalAtk > oasisDef;
        const ratio = stronger ? (oasisDef / totalAtk) : (totalAtk / oasisDef);
        const L = Math.pow(ratio, 1.5);
        const NKP = stronger ? (1 / (1 + L)) : (L / (1 + L));
        const troopLossFrac = stronger ? (L / (1 + L)) : (1 / (1 + L));

        let oasisRes = 0;
        oasis.animals.forEach(u => {
            const killed = Math.round(u.count * NKP);
            oasisRes += ANIMAL_STATS[u.id].res * killed;
        });

        let troopLossRes = 0;
        troopUnits.forEach(({ unit, count }) => {
            const lost = Math.round(count * troopLossFrac);
            troopLossRes += lost * TROOP_UNIT_COST(unit.cost);
        });

        const netRes = oasisRes - troopLossRes;

        const speeds = troopUnits.filter(({ count }) => count > 0).map(({ unit }) => unit.spd);
        const marchSpd = speeds.length > 0 ? Math.min(...speeds) : 1;

        let timeHours = 0;
        if (dist <= 20) timeHours = dist / marchSpd;
        else timeHours = (20 / marchSpd) + ((dist - 20) / (marchSpd * (1 + 0.1 * tsLvl)));

        const roundTripMinutes = Math.max(1, Math.round(timeHours * 60) * 2);
        const rpm = netRes / roundTripMinutes;

        return {
            dist: dist.toFixed(1),
            oasisRes,
            troopLossRes,
            netRes,
            rpm,
            time: (timeHours * 60).toFixed(1),
            score: rpm,
            grade: ''
        };
    }

    function assignGrades(list) {
        if (list.length === 0) return;
        const scores = list.map(o => o.score).sort((a, b) => b - a);
        const top25 = scores[Math.floor(scores.length * 0.25)] ?? scores[0];
        const top50 = scores[Math.floor(scores.length * 0.50)] ?? scores[0];
        const top75 = scores[Math.floor(scores.length * 0.75)] ?? scores[0];

        list.forEach(o => {
            if (o.score >= top25) o.grade = 'S';
            else if (o.score >= top50) o.grade = 'A';
            else if (o.score >= top75) o.grade = 'B';
            else o.grade = 'C';
        });
    }

    function renderResults() {
        const activeTab = document.querySelector('.oh-tab.active')?.dataset.tab || 'hero';
        if (activeTab === 'troops') {
            renderTroopTab();
        } else {
            renderHeroTab();
        }
    }

    function renderHeroTab() {
        const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
        const settings = {
            cx: centerVal[0] || 0,
            cy: centerVal[1] || 0,
            radius: parseInt(document.getElementById('oh-radius').value) || 25,
            heroOff: parseInt(document.getElementById('oh-hero-off').value) || 1000,
            dmgRed: parseInt(document.getElementById('oh-dmg-red').value) || 0,
            maxHp: parseInt(document.getElementById('oh-max-hp').value) || 100,
            tsLvl: parseInt(document.getElementById('oh-ts-lvl').value) || 0,
            speed: parseInt(document.getElementById('oh-speed').value) || 7
        };

        const sortMode = document.getElementById('oh-sort-order').value || 'rpm';
        skippedOases = [];

        const list = [];
        resultsMap.forEach(o => {
            const m = calculateMetrics(o, settings);
            const inRadius = parseFloat(m.dist) <= settings.radius;
            const validHp = parseInt(m.hp) <= settings.maxHp;
            if (inRadius && validHp) {
                list.push({ ...o, ...m });
            } else {
                const reason = !inRadius
                    ? `Dist ${m.dist} > ${settings.radius}`
                    : `HP -${m.hp}% > ${settings.maxHp}%`;
                skippedOases.push({ x: o.x, y: o.y, reason });
            }
        });

        list.sort((a, b) => {
            switch (sortMode) {
                case 'dist':  return parseFloat(a.dist) - parseFloat(b.dist);
                case 'res':   return b.res - a.res;
                case 'score': return b.score - a.score;
                case 'rpm':
                default:      return b.rpm - a.rpm;
            }
        });

        assignGrades(list);

        const container = document.getElementById('oh-results-container');
        if (list.length === 0 && resultsMap.size > 0) {
            container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">Hidden by filters (HP/Radius)<br>Total found: ${resultsMap.size}</div>`;
            return;
        }
        if (list.length === 0) {
            container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
            return;
        }

        let html = '';
        list.slice(0, 20).forEach((o, i) => {
            const hpNum = parseInt(o.hp);
            let hpClass = 'oh-hp-ok';
            if (hpNum > 50) hpClass = 'oh-hp-high';
            else if (hpNum > 25) hpClass = 'oh-hp-mid';
            else if (hpNum > 10) hpClass = 'oh-hp-low';

            const g = o.grade.toLowerCase();
            html += `
                <div class="oh-result-row oh-grade-${g}">
                    <div class="oh-rank">#${i + 1}</div>
                    <div class="oh-result-info">
                        <div class="oh-result-main">
                            ${escapeHTML(o.res.toLocaleString())}&#x20;res
                            <span class="oh-result-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                            <span class="oh-grade-badge">${escapeHTML(o.grade)}</span>
                        </div>
                        <div class="oh-result-meta">
                            <span>📏${escapeHTML(o.dist)}</span>
                            <span>⏳${escapeHTML(o.time)}m</span>
                            <span class="${hpClass}">💔-${escapeHTML(o.hp)}%</span>
                            <span>🎓${escapeHTML(o.xp)}xp</span>
                        </div>
                    </div>
                    <a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" class="oh-result-link" target="_blank">Go</a>
                </div>`;
        });

        container.innerHTML = html;
    }

    function renderTroopTab() {
        const container = document.getElementById('oh-results-container');
        const tribeId = detectTribe();

        if (!tribeId || !TROOP_DATA[tribeId]) {
            container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Tribe not detected</div>';
            return;
        }

        const tribe = TROOP_DATA[tribeId];
        const troopUnits = [];
        tribe.units.forEach(unit => {
            const el = document.getElementById(`oh-troop-${unit.id}`);
            const count = el ? (parseInt(el.value) || 0) : 0;
            if (count > 0) troopUnits.push({ unit, count });
        });

        if (troopUnits.length === 0) {
            container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Enter troop counts above</div>';
            return;
        }

        const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
        const cx = centerVal[0] || 0;
        const cy = centerVal[1] || 0;
        const radius = parseInt(document.getElementById('oh-radius').value) || 25;
        const tsLvl = parseInt(document.getElementById('oh-ts-lvl').value) || 0;
        const sortMode = document.getElementById('oh-sort-order').value || 'rpm';

        const list = [];
        resultsMap.forEach(o => {
            const m = calculateTroopMetrics(o, troopUnits, cx, cy, tsLvl);
            if (!m) return;
            if (parseFloat(m.dist) <= radius) {
                list.push({ ...o, ...m });
            }
        });

        list.sort((a, b) => {
            if (a.netRes < 0 && b.netRes >= 0) return 1;
            if (b.netRes < 0 && a.netRes >= 0) return -1;
            switch (sortMode) {
                case 'dist':  return parseFloat(a.dist) - parseFloat(b.dist);
                case 'res':   return b.oasisRes - a.oasisRes;
                case 'score':
                case 'rpm':
                default:      return b.rpm - a.rpm;
            }
        });

        assignGrades(list.filter(o => o.netRes >= 0));
        list.filter(o => o.netRes < 0).forEach(o => { o.grade = 'C'; });

        if (list.length === 0 && resultsMap.size > 0) {
            container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">No oases in radius. Found ${resultsMap.size} total.</div>`;
            return;
        }
        if (list.length === 0) {
            container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
            return;
        }

        let html = '';
        list.slice(0, 20).forEach((o, i) => {
            const g = o.grade.toLowerCase();
            const netClass = o.netRes >= 0 ? 'oh-result-positive' : 'oh-result-negative';
            const netSign = o.netRes >= 0 ? '+' : '';

            html += `
                <div class="oh-result-row oh-grade-${g}">
                    <div class="oh-rank">#${i + 1}</div>
                    <div class="oh-result-info">
                        <div class="oh-result-main">
                            <span class="${netClass}">${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                            <span class="oh-result-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                            <span class="oh-grade-badge">${escapeHTML(o.grade)}</span>
                        </div>
                        <div class="oh-result-meta">
                            <span>📏${escapeHTML(o.dist)}</span>
                            <span>⏳${escapeHTML(o.time)}m</span>
                            <span class="oh-result-negative">💀-${escapeHTML(o.troopLossRes.toLocaleString())}</span>
                        </div>
                    </div>
                    <a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" class="oh-result-link" target="_blank">Go</a>
                </div>`;
        });

        container.innerHTML = html;
    }

    function stopScan() {
        isScanning = false;
        if (screenLock) screenLock.release();
        if (tickerWorker) { tickerWorker.terminate(); tickerWorker = null; }
        document.getElementById('oh-start-btn').style.display = 'block';
        document.getElementById('oh-stop-btn').style.display = 'none';
        const msg = stats.skippedBlocks > 0 ? `Scan Done. Found ${resultsMap.size}. ⚠️ Skipped ${stats.skippedBlocks}.` : `Scan Done. Found ${resultsMap.size} oases.`;
        document.getElementById('oh-status').innerText = msg;
        saveScanData(); 
    }

    function updateStatusText() {
        const ghost = stats.ghostBlocks > 0 ? ` 👻${stats.ghostBlocks}` : '';
        const skipped = stats.skippedBlocks > 0 ? ` ⚠️${stats.skippedBlocks}` : '';
        let pct = 0;
        if (stats.totalExpected > 0) {
            pct = Math.round((stats.validScanned / stats.totalExpected) * 100);
        }
        document.getElementById('oh-status').innerText = `Progress: ${stats.validScanned} / ${stats.totalExpected} (${pct}%) | Found: ${resultsMap.size}${ghost}${skipped}`;
    }

    function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

    if (location.pathname.includes('karte.php') || location.pathname.includes('map')) setTimeout(createUI, 800);

})();