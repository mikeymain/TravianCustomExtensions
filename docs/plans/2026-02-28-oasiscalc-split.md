# OasisCalc File Split — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Split `oasis_finder.js` (1500 lines, one IIFE) into 9 focused files without changing any behaviour.

**Architecture:** All content script files loaded in sequence share the same content-script sandbox scope, so top-level `let`/`const`/`function` declarations are visible across files. The refactor simply removes the outer IIFE wrapper and splits each logical section into its own file.

**Tech Stack:** Vanilla JS, Firefox MV3 content scripts, `browser.storage.local`

---

## Key Rule

Every extracted file must:
1. **Remove the 4-space leading indent** added by the original IIFE.
2. **Not** add any new `window` namespacing — the sandbox scope is enough.
3. Preserve every blank line and comment as-is.

The original file opens with `(() => {` on line 5 and closes with `})();` on line 1500. Both are **deleted**. Everything between becomes top-level code spread across files.

---

### Task 1: Create `constants.js`

**Files:**
- Create: `oasiscalc/constants.js`

Extract lines **6–86** from `oasis_finder.js`. Remove 4-space indent from each line.

Content includes: the block comment header, `MAP_SIZE`, `OASIS_BASE_DEF`, storage key `const`s, `UNIT_REGEX`, `ANIMAL_STATS`, `TROOP_UNIT_COST`, `TROOP_DATA`, and all mutable state `let` declarations (`isScanning`, `requestBlueprint`, `resultsMap`, `knownOases`, `scannedKeys`, `skippedOases`, `failedBlocks`, `stats`, `tickerWorker`, `screenLock`, `mapState`).

The file should start with:
```js
/**
 * TRAVIAN OASIS HUNTER (FIREFOX EDITION)
 * constants.js — Static data, storage keys, and shared mutable state
 */

const MAP_SIZE = 401;
const OASIS_BASE_DEF = 10;

const STORAGE_KEY    = "OH_DB_"        + window.location.hostname;
const SCAN_DATA_KEY  = "OH_LAST_SCAN_" + window.location.hostname;
const SETTINGS_KEY   = "OH_SETTINGS_"  + window.location.hostname;

const UNIT_REGEX = /u(\d+)["'].*?class=["']val(?:ue)?\s*["']>(\d+)/g;

const ANIMAL_STATS = { /* ... exact from source ... */ };

const TROOP_UNIT_COST = (arr) => arr.reduce((a, b) => a + b, 0);

const TROOP_DATA = { /* ... exact from source ... */ };

// Global State
let isScanning       = false;
let requestBlueprint = null;
let resultsMap       = new Map();
let knownOases       = new Set();
let scannedKeys      = new Set();
let skippedOases     = [];
let failedBlocks     = [];
let stats = { tilesChecked: 0, skippedBlocks: 0, ghostBlocks: 0, totalExpected: 0, validScanned: 0 };
let tickerWorker     = null;
let screenLock       = null;
let mapState         = 'IDLE';
```

**Step 1: Extract and write the file**

Open `oasis_finder.js`, copy lines 6–86, de-indent 4 spaces per line, save as `oasiscalc/constants.js`.

**Step 2: Commit**
```bash
git add oasiscalc/constants.js
git commit -m "refactor(oasiscalc): extract constants and shared state to constants.js"
```

---

### Task 2: Create `utils.js`

**Files:**
- Create: `oasiscalc/utils.js`

Extract from `oasis_finder.js`:
- Lines **88–144**: `escapeHTML`, `detectTribe`, `debug`
- Line **1497**: `function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }`
- Lines **487–490**: `function log(msg) { ... }` (the debug-log UI helper)

File header:
```js
/**
 * utils.js — Pure utilities: escapeHTML, detectTribe, debug, log, sleep
 */
```

**Step 1: Extract and write the file** (5 functions, ~65 lines total).

**Step 2: Commit**
```bash
git add oasiscalc/utils.js
git commit -m "refactor(oasiscalc): extract utility functions to utils.js"
```

---

### Task 3: Create `bridge.js`

**Files:**
- Create: `oasiscalc/bridge.js`

Extract lines **149–218** from `oasis_finder.js`:
- `function injectBridge() { ... }` (the XHR monkey-patch injected into page scope)
- `window.addEventListener('message', ...)` listener that captures `OH_BLUEPRINT_CAPTURE` and `OH_ACK`

File header:
```js
/**
 * bridge.js — Network interceptor injection and message listener
 */
```

**Step 1: Extract and write the file** (~70 lines).

**Step 2: Commit**
```bash
git add oasiscalc/bridge.js
git commit -m "refactor(oasiscalc): extract network bridge to bridge.js"
```

---

### Task 4: Create `ui.js`

**Files:**
- Create: `oasiscalc/ui.js`

Extract lines **224–485** from `oasis_finder.js`:
- `function getVillages() { ... }`
- `function updateVillageDropdown() { ... }`
- `function buildUnitGrid() { ... }`
- `function createUI() { ... }` (the main panel builder and event wiring)

> **Note:** `log` is referenced inside these functions — it will be defined in `utils.js` which loads first. No changes needed.

File header:
```js
/**
 * ui.js — Panel creation, village dropdown, unit grid, and event handlers
 */
```

**Step 1: Extract and write the file** (~265 lines).

**Step 2: Commit**
```bash
git add oasiscalc/ui.js
git commit -m "refactor(oasiscalc): extract UI layer to ui.js"
```

---

### Task 5: Create `storage.js`

**Files:**
- Create: `oasiscalc/storage.js`

Extract lines **496–680** from `oasis_finder.js`:
- `saveScanData`, `loadScanData`
- `loadDatabase`, `saveDatabase`, `clearDatabase`, `updateDBCount`
- `showErrors`, `viewDatabase`, `closeDatabaseView`
- `saveSettings`, `loadSettings`

File header:
```js
/**
 * storage.js — browser.storage.local persistence and DB/settings UI modals
 */
```

**Step 1: Extract and write the file** (~185 lines).

**Step 2: Commit**
```bash
git add oasiscalc/storage.js
git commit -m "refactor(oasiscalc): extract storage and settings to storage.js"
```

---

### Task 6: Create `hero-sync.js`

**Files:**
- Create: `oasiscalc/hero-sync.js`

Extract lines **685–826** from `oasis_finder.js`:
- `async function syncHeroStats() { ... }` (hidden iframe strategy, ~141 lines)

File header:
```js
/**
 * hero-sync.js — Auto-fetch hero stats via hidden iframe
 */
```

**Step 1: Extract and write the file** (~143 lines).

**Step 2: Commit**
```bash
git add oasiscalc/hero-sync.js
git commit -m "refactor(oasiscalc): extract hero stat sync to hero-sync.js"
```

---

### Task 7: Create `scanner.js`

**Files:**
- Create: `oasiscalc/scanner.js`

Extract from `oasis_finder.js`:
- Lines **831–1098**: `calculateTotalExpectedTiles`, `safeMoveTo`, `startScan`, `processBlock`, `fetchMapData`, `extractTileArray`
- Lines **1476–1495**: `stopScan`, `updateStatusText`

File header:
```js
/**
 * scanner.js — Core scan engine: grid/DB targeting, map navigation, tile fetching
 */
```

**Step 1: Extract and write the file** (~290 lines).

**Step 2: Commit**
```bash
git add oasiscalc/scanner.js
git commit -m "refactor(oasiscalc): extract scan engine to scanner.js"
```

---

### Task 8: Create `analyzer.js`

**Files:**
- Create: `oasiscalc/analyzer.js`

Extract lines **1104–1474** from `oasis_finder.js`:
- `analyzeTiles`, `calculateMetrics`, `calculateTroopMetrics`, `assignGrades`
- `renderResults`, `renderHeroTab`, `renderTroopTab`

File header:
```js
/**
 * analyzer.js — Tile analysis, metrics calculation, grading, and result rendering
 */
```

**Step 1: Extract and write the file** (~372 lines).

**Step 2: Commit**
```bash
git add oasiscalc/analyzer.js
git commit -m "refactor(oasiscalc): extract analysis and rendering to analyzer.js"
```

---

### Task 9: Create `main.js`

**Files:**
- Create: `oasiscalc/main.js`

This file is just the entry point — the last line of the original IIFE:

```js
/**
 * main.js — Entry point: initialise the panel when on the map page
 */
if (location.pathname.includes('karte.php') || location.pathname.includes('map')) {
    setTimeout(createUI, 800);
}
```

**Step 1: Write the file** (5 lines).

**Step 2: Commit**
```bash
git add oasiscalc/main.js
git commit -m "refactor(oasiscalc): add main.js entry point"
```

---

### Task 10: Update `manifest.json` and remove `oasis_finder.js`

**Files:**
- Modify: `oasiscalc/manifest.json`
- Delete: `oasiscalc/oasis_finder.js`

Replace the `js` array in `manifest.json`:

```json
"content_scripts": [
  {
    "matches": ["*://*.travian.com/karte.php*"],
    "js": [
      "constants.js",
      "utils.js",
      "bridge.js",
      "storage.js",
      "hero-sync.js",
      "ui.js",
      "scanner.js",
      "analyzer.js",
      "main.js"
    ],
    "css": ["oasis_finder.css"]
  }
]
```

**Load order rationale:**
- `constants.js` first — defines all data and state vars
- `utils.js` — pure helpers used by everything
- `bridge.js` — registers the message listener early
- `storage.js` — persistence functions (called by ui.js and scanner)
- `hero-sync.js` — uses sleep (utils), saveSettings/renderResults (storage/analyzer)
- `ui.js` — builds the panel, calls storage.js and scanner.js functions by name
- `scanner.js` — calls analyzeTiles (analyzer) and storage functions
- `analyzer.js` — calls calculateMetrics, renderResults, etc.
- `main.js` — calls createUI after DOM ready

**Step 1: Edit manifest.json** with the new `js` array.

**Step 2: Delete the old file**
```bash
git rm oasiscalc/oasis_finder.js
```

**Step 3: Commit**
```bash
git add oasiscalc/manifest.json
git commit -m "refactor(oasiscalc): wire up split files in manifest, remove oasis_finder.js"
```

---

## Verification

After all tasks:
1. Load the extension in Firefox (`about:debugging` → Load Temporary Add-on → `manifest.json`)
2. Navigate to `karte.php` on any Travian server
3. Confirm the Oasis Hunter panel appears
4. Move the map — confirm Blueprint Ready status
5. Run a short scan — confirm results render in both Hero and Troops tabs
6. Reload Firefox and confirm scan data and settings persist

No behaviour changes are expected — this is a pure structural refactor.
