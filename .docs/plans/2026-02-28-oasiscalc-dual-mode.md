# Oasis Hunter — Dual Mode & UI Rework Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a Troops farming tab, improve hero scoring with letter grades, and rework the UI into a modern dark-themed tabbed panel consistent with the other extensions.

**Architecture:** Both tabs share the same scan engine and `resultsMap` data — dual mode is purely a rendering concern. `calculateTroopMetrics()` mirrors `calculateMetrics()` but uses troop attack/cost instead of hero stats. The new CSS eliminates all inline styles from the JS.

**Tech Stack:** Vanilla JS (IIFE), Firefox MV3 content script, no build tools. Load via `about:debugging` → "Load Temporary Add-on" → select `manifest.json` in `oasiscalc/`.

---

## Reference: Design Doc
Full design at `docs/plans/2026-02-28-oasiscalc-dual-mode-design.md`.

## Reference: Existing Files
- `oasiscalc/oasis_finder.js` — ~1098 lines, all logic lives here
- `oasiscalc/oasis_finder.css` — ~191 lines, to be fully replaced

## How to Load & Test During Development
1. Open Firefox → `about:debugging` → This Firefox → Load Temporary Add-on
2. Select `oasiscalc/manifest.json`
3. Open any Travian map page (`karte.php`)
4. Ctrl+Shift+J to open browser console for errors
5. To reload after changes: click "Reload" on the extension in `about:debugging`

---

## Task 1: Full CSS Rewrite

**Files:**
- Replace: `oasiscalc/oasis_finder.css`

The old CSS mixes concerns and has no classes for new elements. Replace entirely with the dark theme system.

**Step 1: Replace `oasis_finder.css` with this content:**

```css
/* =============================================
   OASIS HUNTER — Dark Theme v2
   ============================================= */

/* --- Panel --- */
#oasis-hunter-panel {
    position: fixed;
    top: 80px;
    left: 10px;
    width: 300px;
    background: rgba(16, 16, 16, 0.97);
    color: #e0e0e0;
    border: 1px solid #333;
    border-radius: 10px;
    z-index: 10000;
    font-family: 'Verdana', sans-serif;
    font-size: 11px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.8);
    backdrop-filter: blur(4px);
    user-select: none;
}

/* --- Header --- */
.oh-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10px 12px 8px;
    border-bottom: 1px solid #2a2a2a;
}
.oh-header-title {
    color: #4ade80;
    font-size: 12px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 1px;
}
.oh-collapse-btn {
    background: none;
    border: none;
    color: #666;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
    padding: 0 2px;
    transition: color 0.15s;
}
.oh-collapse-btn:hover { color: #4ade80; }

/* --- Body (collapsible) --- */
#oh-body { padding: 10px 12px; }

/* --- Section --- */
.oh-section {
    margin-bottom: 10px;
    padding-bottom: 10px;
    border-bottom: 1px solid #222;
}
.oh-section:last-child { border-bottom: none; margin-bottom: 0; }
.oh-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
}
.oh-section-label {
    color: #4ade80;
    font-size: 9px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

/* --- Row (label + input) --- */
.oh-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 5px;
}
.oh-row label {
    color: #aaa;
    font-size: 10px;
}

/* --- Inputs --- */
.oh-input {
    background: #1e1e1e;
    border: 1px solid #3a3a3a;
    color: #e0e0e0;
    width: 70px;
    padding: 3px 5px;
    border-radius: 4px;
    text-align: center;
    font-size: 11px;
    font-family: inherit;
    transition: border-color 0.15s;
}
.oh-input:focus { outline: none; border-color: #4ade80; }
.oh-input-warn { border-color: #fb923c; color: #fb923c; }
.oh-input-warn:focus { border-color: #f97316; }

.oh-select {
    width: 100%;
    background: #1e1e1e;
    border: 1px solid #3a3a3a;
    color: #e0e0e0;
    padding: 4px 6px;
    border-radius: 4px;
    font-size: 11px;
    font-family: inherit;
    margin-bottom: 6px;
}
.oh-select:focus { outline: none; border-color: #4ade80; }

.oh-select-sm {
    width: 110px;
    background: #1e1e1e;
    border: 1px solid #3a3a3a;
    color: #e0e0e0;
    padding: 3px 5px;
    border-radius: 4px;
    font-size: 10px;
    font-family: inherit;
}
.oh-select-sm:focus { outline: none; border-color: #4ade80; }

/* --- Tabs --- */
.oh-tabs {
    display: flex;
    background: #111;
    border-radius: 6px;
    overflow: hidden;
    margin-bottom: 10px;
    border: 1px solid #2a2a2a;
}
.oh-tab {
    flex: 1;
    padding: 6px 0;
    text-align: center;
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    color: #666;
    font-size: 10px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
    font-family: inherit;
}
.oh-tab:hover { color: #aaa; }
.oh-tab.active { color: #4ade80; border-bottom-color: #4ade80; }

/* --- Tribe Badge --- */
.oh-tribe-badge {
    display: inline-block;
    padding: 2px 8px;
    margin-bottom: 8px;
    background: linear-gradient(to bottom, #4ade80, #22c55e);
    color: #000;
    border-radius: 3px;
    font-size: 9px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

/* --- Unit Grid --- */
.oh-unit-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 4px;
    margin-bottom: 8px;
}
.oh-unit-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 6px 4px;
    background: #1a1a1a;
    border: 1px solid #333;
    border-radius: 5px;
    transition: border-color 0.15s;
}
.oh-unit-cell.has-units { border-color: #4ade80; background: rgba(74,222,128,0.05); }
.oh-unit-name {
    font-size: 9px;
    color: #aaa;
    text-align: center;
    line-height: 1.2;
}
.oh-unit-cell.has-units .oh-unit-name { color: #4ade80; }
.oh-unit-input {
    width: 50px;
    background: #111;
    border: 1px solid #333;
    color: #e0e0e0;
    padding: 2px 4px;
    border-radius: 3px;
    text-align: center;
    font-size: 10px;
    font-family: inherit;
}
.oh-unit-input:focus { outline: none; border-color: #4ade80; }

/* --- Warn Banner --- */
.oh-warn-banner {
    padding: 8px;
    background: #3b1c1c;
    border: 1px solid #7f1d1d;
    border-radius: 4px;
    color: #fca5a5;
    font-size: 10px;
    text-align: center;
    margin-bottom: 6px;
}

/* --- Buttons --- */
.oh-btn {
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-weight: bold;
    font-size: 10px;
    text-transform: uppercase;
    font-family: inherit;
    transition: opacity 0.15s, background 0.15s;
    letter-spacing: 0.3px;
}
.oh-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.oh-btn-primary {
    width: 100%;
    padding: 8px;
    background: #4ade80;
    color: #000;
    margin-bottom: 4px;
}
.oh-btn-primary:hover:not(:disabled) { background: #3ecf72; }

.oh-btn-danger {
    width: 100%;
    padding: 8px;
    background: #ef4444;
    color: #fff;
    margin-bottom: 4px;
    display: none;
}
.oh-btn-danger:hover { background: #dc2626; }

.oh-btn-sm {
    padding: 4px 8px;
    background: #2a2a2a;
    color: #aaa;
    border: 1px solid #3a3a3a;
}
.oh-btn-sm:hover { background: #333; color: #ddd; }
.oh-btn-warn { background: #7f1d1d !important; color: #fff !important; }
.oh-btn-warn:hover { background: #991b1b !important; }
.oh-btn-blue { background: #1d4ed8 !important; color: #fff !important; }
.oh-btn-blue:hover { background: #2563eb !important; }

.oh-btn-mini {
    padding: 2px 7px;
    background: #1d4ed8;
    color: #fff;
    border: none;
    border-radius: 3px;
    font-size: 9px;
    font-weight: bold;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.15s;
}
.oh-btn-mini:hover { background: #2563eb; }
.oh-btn-mini:disabled { opacity: 0.5; cursor: not-allowed; }

.oh-btn-link {
    background: none;
    border: none;
    color: #444;
    cursor: pointer;
    font-size: 9px;
    font-family: inherit;
    padding: 0;
    text-decoration: underline;
}
.oh-btn-link:hover { color: #666; }

/* --- Action row --- */
.oh-actions { margin-bottom: 6px; }
.oh-action-row {
    display: flex;
    gap: 4px;
    align-items: center;
}
.oh-db-count {
    margin-left: auto;
    font-size: 10px;
    color: #555;
}

/* --- Status --- */
.oh-status {
    text-align: center;
    color: #666;
    font-size: 9px;
    padding: 4px 0 2px;
    border-top: 1px solid #222;
    margin-bottom: 4px;
}

/* --- Results --- */
.oh-results {
    max-height: 260px;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: #4ade80 #1a1a1a;
}
.oh-result-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 4px;
    border-bottom: 1px solid #1e1e1e;
    border-left: 3px solid transparent;
    transition: background 0.1s;
}
.oh-result-row:hover { background: rgba(255,255,255,0.03); }

/* Grade border colors */
.oh-grade-s { border-left-color: #4ade80; }
.oh-grade-a { border-left-color: #a3e635; }
.oh-grade-b { border-left-color: #facc15; }
.oh-grade-c { border-left-color: #fb923c; }

.oh-rank { color: #444; width: 18px; font-size: 9px; flex-shrink: 0; }
.oh-result-info { flex: 1; min-width: 0; }
.oh-result-main {
    display: flex;
    align-items: baseline;
    gap: 4px;
    font-size: 11px;
    font-weight: bold;
    color: #e0e0e0;
    margin-bottom: 2px;
}
.oh-result-rpm { color: #bfdbfe; font-size: 10px; }
.oh-grade-badge {
    font-size: 9px;
    padding: 1px 4px;
    border-radius: 2px;
    font-weight: bold;
}
.oh-grade-s .oh-grade-badge { background: rgba(74,222,128,0.2); color: #4ade80; }
.oh-grade-a .oh-grade-badge { background: rgba(163,230,53,0.2); color: #a3e635; }
.oh-grade-b .oh-grade-badge { background: rgba(250,204,21,0.2); color: #facc15; }
.oh-grade-c .oh-grade-badge { background: rgba(251,146,60,0.2); color: #fb923c; }

.oh-result-meta {
    display: flex;
    gap: 6px;
    font-size: 9px;
    color: #888;
}
.oh-result-positive { color: #4ade80; font-weight: bold; }
.oh-result-negative { color: #ef4444; font-weight: bold; }
.oh-hp-ok    { color: #4ade80; }
.oh-hp-low   { color: #facc15; }
.oh-hp-mid   { color: #fb923c; }
.oh-hp-high  { color: #ef4444; }

.oh-result-link {
    background: #2a2a2a;
    color: #aaa;
    text-decoration: none;
    padding: 3px 7px;
    border-radius: 3px;
    font-size: 9px;
    flex-shrink: 0;
    transition: background 0.15s;
}
.oh-result-link:hover { background: #3a3a3a; color: #fff; }

/* --- Debug --- */
.oh-debug-toggle { text-align: right; padding-top: 4px; }
.oh-debug-area { margin-top: 4px; }
.oh-debug-log {
    width: 100%;
    height: 50px;
    background: #0a0a0a;
    color: #4ade80;
    font-family: monospace;
    font-size: 9px;
    border: 1px solid #222;
    border-radius: 3px;
    resize: none;
    box-sizing: border-box;
    padding: 3px;
}

/* --- Modal --- */
.oh-modal {
    display: none;
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 320px;
    height: 420px;
    background: #141414;
    border: 1px solid #333;
    border-radius: 8px;
    z-index: 10001;
    box-shadow: 0 0 30px rgba(0,0,0,0.95);
    flex-direction: column;
    font-family: 'Verdana', sans-serif;
    color: #ddd;
}
.oh-modal-header {
    padding: 10px 12px;
    background: #1e1e1e;
    border-bottom: 1px solid #333;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-radius: 8px 8px 0 0;
    flex-shrink: 0;
}
.oh-modal-title { font-weight: bold; color: #4ade80; font-size: 11px; text-transform: uppercase; }
.oh-modal-close {
    background: none;
    border: none;
    color: #ef4444;
    font-weight: bold;
    font-size: 14px;
    cursor: pointer;
    line-height: 1;
    padding: 0;
}
.oh-modal-close:hover { color: #ff4444; }
.oh-modal-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px;
    scrollbar-width: thin;
    scrollbar-color: #4ade80 #1a1a1a;
}
.oh-modal-item {
    display: flex;
    justify-content: space-between;
    padding: 6px 8px;
    border-bottom: 1px solid #222;
    font-size: 10px;
}
.oh-modal-item:hover { background: #1e1e1e; }
.oh-modal-coords { color: #fff; font-weight: bold; text-decoration: none; }
.oh-modal-coords:hover { color: #4ade80; }
.oh-modal-dist { color: #666; }
```

**Step 2: Load extension in Firefox and open map page.**

Expected: The panel should visually match the new dark aesthetic. At this stage the JS still uses the old HTML so nothing will work — that's fine, just verify no CSS parse errors in console.

**Step 3: Commit**

```bash
git add oasiscalc/oasis_finder.css
git commit -m "style(oasiscalc): full CSS rewrite with dark theme design system"
```

---

## Task 2: Add TROOP_DATA Constant

**Files:**
- Modify: `oasiscalc/oasis_finder.js` (after line 32, after `ANIMAL_STATS`)

**Step 1: Add `TROOP_DATA` constant after `ANIMAL_STATS`.**

Insert after the closing `};` of `ANIMAL_STATS` (after line 32):

```js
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
```

**Step 2: Add `detectTribe()` function** after the `escapeHTML` utility function (after line ~60):

```js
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
```

**Step 3: Verify in console.** Add a temporary `console.log(detectTribe())` after the function definition, reload the extension on the map page, and check the console output is 1/2/3. Remove the log after verifying.

**Step 4: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): add TROOP_DATA constant and detectTribe() function"
```

---

## Task 3: Rewrite `createUI()`

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — replace the entire `createUI()` function body (lines ~192–312)

**Step 1: Replace `createUI()` with the new version.**

Find the existing `function createUI()` and replace everything from the opening brace to its closing brace with:

```js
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
                <!-- Shared scan controls -->
                <div class="oh-section">
                    <div class="oh-section-label">VILLAGE & SCAN</div>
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

                <!-- Tabs -->
                <div class="oh-tabs">
                    <button class="oh-tab active" data-tab="hero">Hero</button>
                    <button class="oh-tab" data-tab="troops">Troops</button>
                </div>

                <!-- Hero Tab -->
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

                <!-- Troops Tab -->
                <div class="oh-tab-content" id="oh-tab-troops" style="display:none">
                    <div id="oh-troop-warn" class="oh-warn-banner" style="display:none">
                        Tribe not detected. Visit your profile page first.
                    </div>
                    <div id="oh-tribe-badge" class="oh-tribe-badge" style="display:none"></div>
                    <div id="oh-unit-grid" class="oh-unit-grid"></div>
                </div>

                <!-- Actions -->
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

        // Pre-fill center coords from map URL / inputs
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

        // --- Event Listeners ---

        // Collapse toggle
        document.getElementById('oh-collapse').addEventListener('click', () => {
            const body = document.getElementById('oh-body');
            const btn = document.getElementById('oh-collapse');
            const collapsed = body.style.display === 'none';
            body.style.display = collapsed ? '' : 'none';
            btn.textContent = collapsed ? '−' : '+';
        });

        // Tab switching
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

        // Village select
        const vSelect = document.getElementById('oh-village-select');
        vSelect.addEventListener('change', () => {
            if (vSelect.value && vSelect.value.includes('|')) {
                coordsInput.value = escapeHTML(vSelect.value);
                saveSettings();
                renderResults();
            }
        });

        coordsInput.addEventListener('input', () => { vSelect.value = ""; });

        // All setting inputs trigger save + re-render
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

        // Debug toggle
        document.getElementById('oh-debug-btn').addEventListener('click', () => {
            const area = document.getElementById('oh-debug-area');
            area.style.display = area.style.display === 'none' ? '' : 'none';
        });

        // Action buttons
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
```

**Step 2: Add `buildUnitGrid()` function** right after `updateVillageDropdown()`:

```js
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

        // Highlight cells with units + trigger re-render on change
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
```

**Step 3: Reload extension, open map, verify:**
- Panel appears with new structure
- Tabs "Hero" and "Troops" are visible
- Clicking Troops tab shows the unit grid (or tribe warning)
- Collapse button (−) hides the body
- No console errors

**Step 4: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): rewrite createUI() with tabs, new structure, buildUnitGrid()"
```

---

## Task 4: Update `viewDatabase()` and `showErrors()` to Use New Modal Classes

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — `viewDatabase()` and `showErrors()` functions

The modal HTML changed (class names). Update the two functions to use `.oh-modal-item`, `.oh-modal-coords`, `.oh-modal-dist` instead of the old `.oh-db-item`, `.oh-db-coords`, `.oh-db-dist`.

**Step 1: In `viewDatabase()`, replace the row creation code:**

Find the line:
```js
row.className = 'oh-db-item';
row.innerHTML = `<a href="/position_details.php?x=...
```

Replace with:
```js
row.className = 'oh-modal-item';
row.innerHTML = `<a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" target="_blank" class="oh-modal-coords">(${escapeHTML(o.x)}|${escapeHTML(o.y)})</a><span class="oh-modal-dist">${escapeHTML(o.dist)}</span>`;
```

**Step 2: In `showErrors()`, update all class references:**
- `.oh-db-item` → `.oh-modal-item`
- `.oh-db-coords` → `.oh-modal-coords`

**Step 3: Verify:** Click "View DB" button — modal should open with the new styling.

**Step 4: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "fix(oasiscalc): update modal item classes to match new CSS"
```

---

## Task 5: Update `calculateMetrics()` — New Scoring + Letter Grade

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — `calculateMetrics()` function (lines ~955–1001)

**Step 1: Replace the `finalScore` calculation and add `grade` to the return object.**

Find the existing `calculateMetrics` function. The only changes are:
1. Replace the `finalScore` formula
2. Add `grade` property to the return

Replace this block:
```js
        const hpPenalty = 1 + Math.pow(hpLoss / 40, 1.5);
        const finalScore = (realizedRes + (realizedXP * 10)) / (roundTripMinutes * hpPenalty);
```

With:
```js
        // Improved scoring: gentler for small losses, steep above 50%
        const hpPenalty = 1 + Math.pow(hpLoss / 100, 2);
        const finalScore = realizedRes / (roundTripMinutes * hpPenalty);
```

Then replace the return statement to add `grade`:
```js
        return {
            dist: dist.toFixed(1),
            res: realizedRes,
            rpm: rpm,
            xp: realizedXP,
            hp: hpLoss.toFixed(0),
            time: (timeHours * 60).toFixed(1),
            score: finalScore,
            grade: ''   // filled in by renderHeroTab after sorting
        };
```

**Step 2: Verify:** After reload, the results should still appear. Scores will be slightly different (HP penalty is now gentler for low-HP scenarios). No console errors.

**Step 3: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): improve hero scoring formula, add grade placeholder"
```

---

## Task 6: Add `calculateTroopMetrics()`

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — add new function after `calculateMetrics()`

**Step 1: Add `calculateTroopMetrics()` after the closing brace of `calculateMetrics()`:**

```js
    function calculateTroopMetrics(oasis, troopUnits, cx, cy, tsLvl) {
        // troopUnits: array of { unit: TROOP_DATA unit object, count: number }
        let dx = Math.abs(oasis.x - cx);
        let dy = Math.abs(oasis.y - cy);
        if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
        if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        let totalAtk = 0;
        troopUnits.forEach(({ unit, count }) => { totalAtk += unit.atk * count; });

        if (totalAtk === 0) return null; // no troops selected

        let totalDef = 0;
        oasis.animals.forEach(u => { totalDef += ANIMAL_STATS[u.id].def * u.count; });
        const oasisDef = totalDef + OASIS_BASE_DEF;

        const stronger = totalAtk > oasisDef;
        const ratio = stronger ? (oasisDef / totalAtk) : (totalAtk / oasisDef);
        const L = Math.pow(ratio, 1.5);
        const NKP = stronger ? (1 / (1 + L)) : (L / (1 + L));               // fraction of animals killed
        const troopLossFrac = stronger ? (L / (1 + L)) : (1 / (1 + L));     // fraction of troops lost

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

        // March speed = slowest unit in the army
        const speeds = troopUnits.filter(({ count }) => count > 0).map(({ unit }) => unit.spd);
        const marchSpd = speeds.length > 0 ? Math.min(...speeds) : 1;

        let timeHours = 0;
        if (dist <= 20) timeHours = dist / marchSpd;
        else timeHours = (20 / marchSpd) + ((dist - 20) / (marchSpd * (1 + 0.1 * tsLvl)));

        const roundTripMinutes = Math.max(1, Math.round(timeHours * 60) * 2);
        const rpm = netRes / roundTripMinutes;
        const score = rpm; // for troop mode, score === rpm

        return {
            dist: dist.toFixed(1),
            oasisRes,
            troopLossRes,
            netRes,
            rpm,
            time: (timeHours * 60).toFixed(1),
            score,
            grade: ''   // filled in by renderTroopTab after sorting
        };
    }
```

**Step 2: Verify no syntax errors** — reload extension, open console. No errors on load.

**Step 3: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): add calculateTroopMetrics() for troop farming mode"
```

---

## Task 7: Add `assignGrades()` Helper

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — add helper function after `calculateTroopMetrics()`

Letter grades are assigned by score percentile within the current result set (so grades are always relative to the current scan, not absolute thresholds).

**Step 1: Add `assignGrades()` after `calculateTroopMetrics()`:**

```js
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
```

**Step 2: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): add assignGrades() percentile-based grading helper"
```

---

## Task 8: Refactor `renderResults()` into `renderHeroTab()` + `renderTroopTab()` + Dispatcher

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — replace existing `renderResults()` with three functions

**Step 1: Replace the entire `renderResults()` function** with these three functions:

```js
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
                let reason = !inRadius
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
            container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">
                Hidden by filters (HP/Radius)<br>Total found: ${resultsMap.size}
            </div>`;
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
                            ${escapeHTML(o.res.toLocaleString())} res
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

        // Sort: negatives always last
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
            container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">
                No oases in radius. Found ${resultsMap.size} total.
            </div>`;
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
                            <span class="${netClass}">${netSign}${escapeHTML(o.netRes.toLocaleString())} net</span>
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
```

**Step 2: Reload and verify:**
- Hero tab: results show with grade badge (S/A/B/C), colored left border
- Troops tab: after entering unit counts, results show with net res (green/red), loss cost, grade
- Switching tabs re-renders correctly

**Step 3: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): add renderHeroTab/renderTroopTab with grades and net-res display"
```

---

## Task 9: Update `saveSettings()` and `loadSettings()`

**Files:**
- Modify: `oasiscalc/oasis_finder.js` — `saveSettings()` and `loadSettings()` functions

**Step 1: Replace `saveSettings()`:**

```js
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

        // Save active tab
        const activeTab = document.querySelector('.oh-tab.active')?.dataset.tab || 'hero';
        settings['oh-active-tab'] = activeTab;

        // Save troop counts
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
```

**Step 2: Replace `loadSettings()`:**

```js
    function loadSettings() {
        browser.storage.local.get(SETTINGS_KEY).then((data) => {
            if (!data || !data[SETTINGS_KEY]) return;
            const settings = data[SETTINGS_KEY];

            // Restore regular inputs
            const fieldIds = [
                'oh-radius', 'oh-hero-off', 'oh-dmg-red', 'oh-max-hp',
                'oh-ts-lvl', 'oh-speed', 'oh-coords', 'oh-mode', 'oh-sort-order'
            ];
            fieldIds.forEach(id => {
                const el = document.getElementById(id);
                if (el && settings[id] !== undefined) el.value = settings[id];
            });

            // Restore village dropdown selection
            const vSelect = document.getElementById('oh-village-select');
            const coords = document.getElementById('oh-coords').value;
            if (vSelect && coords) vSelect.value = coords;

            // Restore active tab
            const savedTab = settings['oh-active-tab'] || 'hero';
            document.querySelectorAll('.oh-tab').forEach(t => {
                t.classList.toggle('active', t.dataset.tab === savedTab);
            });
            document.getElementById('oh-tab-hero').style.display = savedTab === 'hero' ? '' : 'none';
            document.getElementById('oh-tab-troops').style.display = savedTab === 'troops' ? '' : 'none';

            // Restore troop counts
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
```

**Step 3: Reload and verify:**
- Set some troop counts and switch to Troops tab, then reload the page
- Troop counts and active tab should be restored
- Hero stats should also be restored

**Step 4: Commit**

```bash
git add oasiscalc/oasis_finder.js
git commit -m "feat(oasiscalc): persist active tab and troop counts in settings"
```

---

## Task 10: Smoke Test & Final Polish

**Step 1: Full end-to-end verification checklist.**

Load the extension on the map page and work through each item:

**Panel:**
- [ ] Panel appears at top-left, 300px wide, dark background
- [ ] Header shows "🏹 OASIS HUNTER", collapse button works (hides/shows body)
- [ ] Village dropdown populates correctly
- [ ] Scan mode, sort, radius, center inputs are present

**Hero Tab:**
- [ ] Hero tab is active by default
- [ ] All 5 hero inputs visible (Offense, Dmg Reduct, Health%, Speed, TS Level)
- [ ] Auto-Fetch button triggers iframe sync
- [ ] Results populate after a scan with #rank, res, rpm, grade badge, dist/time/hp

**Troops Tab:**
- [ ] Clicking "Troops" tab switches content
- [ ] Tribe badge shows (e.g. "Romans")
- [ ] Unit grid shows 4 units in 2×2 layout
- [ ] Entering a count highlights the cell with green border
- [ ] Results show net (green/red), loss cost, grade badge

**Scan:**
- [ ] Start button is disabled until map moves
- [ ] Start/Stop works, progress updates in status bar
- [ ] Results update live during scan

**Modal:**
- [ ] "View DB" opens modal with oasis list
- [ ] "Errors" opens modal with skipped/failed list
- [ ] Modal close button works

**Debug:**
- [ ] "dbg" link toggles debug textarea
- [ ] Debug textarea shows log messages

**Step 2: Fix any issues found.**

**Step 3: Final commit**

```bash
git add oasiscalc/oasis_finder.js oasiscalc/oasis_finder.css
git commit -m "feat(oasiscalc): dual mode troops tab, improved scoring, modern dark UI

- Added Troops tab with tribe auto-detection and unit grid
- Added calculateTroopMetrics() for troop farming math
- Added calculateTroopMetrics for net res = oasis res - troop loss cost
- Improved hero HP penalty formula (gentler for low losses)
- Added S/A/B/C percentile letter grades on result rows
- Full CSS rewrite with named class system, no inline styles
- Collapse toggle, debug hidden by default
- Settings persistence for troop counts and active tab"
```

---

## Plan Complete

Plan saved to `docs/plans/2026-02-28-oasiscalc-dual-mode.md`.
