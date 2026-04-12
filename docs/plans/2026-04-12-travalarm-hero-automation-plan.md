# travAlarm Hero Automation & Building Replace — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace DOM-only hero scanning with a periodic `/hero/adventures` fetcher, and fix building alarms to replace silenced/done entries when new ones arrive.

**Architecture:** `fetchHeroData()` follows the exact same pattern as `fetchTrainingData` — periodic fetch, parse, `REFRESH_ALARMS` + `CLEAR_STALE_HERO`. Building fix is a one-line removal in the background replace guard. No new files needed.

**Tech Stack:** Chrome MV3 content script, service worker background.js, vanilla JS.

---

### Task 1: Add `hero` to fetchState and remove old hero state vars

**Files:**
- Modify: `extensions/travAlarm/state.js`

**Step 1: Make the changes**

In `state.js`:

1. Remove `lastHeroStatusText` variable (line ~31):
```js
// DELETE this line:
let lastHeroStatusText = "";
```

2. Remove `heroScanReady` variable (line ~33):
```js
// DELETE this line:
let heroScanReady = false;
```

3. Add `hero` entry to `fetchState` object after `attackCheck`:
```js
const fetchState = {
  prod: { isFetching: false, lastTime: 0 },
  training: { isFetching: false, lastTime: 0 },
  warehouse: { isFetching: false, lastTime: 0 },
  celebrations: { isFetching: false, lastTime: 0 },
  attackCheck: { isFetching: false, lastTime: 0 },
  hero: { isFetching: false, lastTime: 0 },   // ← add this
};
```

**Step 2: Commit**
```bash
git add extensions/travAlarm/state.js
git commit -m "refactor(travAlarm): add hero fetchState, remove heroScanReady + lastHeroStatusText"
```

---

### Task 2: Add `fetchHeroData()` to fetchers.js

**Files:**
- Modify: `extensions/travAlarm/fetchers.js`

**Step 1: Add the fetcher at the bottom of fetchers.js** (before the closing of the file, after `checkResourceVillageAttacks`):

```js
// ==========================================
// HERO FETCHER
// ==========================================
async function fetchHeroData() {
  if (!canFetch("hero", 60000)) return;

  try {
    const res = await fetch(window.location.origin + "/hero/adventures");
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, "text/html");

    const heroStateEl = doc.querySelector(".heroState");
    const heroText = heroStateEl ? heroStateEl.textContent : "";
    const arrivalMatch = heroText.match(/Arrival in (\d+:\d+:\d+)/);

    if (!arrivalMatch) {
      // Hero is home — clear any stale hero alarms
      api.runtime.sendMessage({
        type: "CLEAR_STALE_HERO",
        activeNames: [],
        serverTag,
      });
      return;
    }

    const delay = parseSmartDuration(arrivalMatch[1]);
    if (!delay || delay <= 0) return;

    const heroTextLower = heroText.toLowerCase();
    let actionLabel;
    if (heroTextLower.includes("oasis")) {
      actionLabel = "Going to Oasis";
    } else if (heroTextLower.includes("adventure")) {
      actionLabel = "Going to Adventure";
    } else if (heroTextLower.includes("reinforce")) {
      actionLabel = "Reinforcing";
    } else if (heroTextLower.includes("attack")) {
      actionLabel = "Attacking";
    } else {
      actionLabel = "Returning";
    }

    const alarmName = `⚔️ ${actionLabel} ${serverTag}`;
    const activeNames = [alarmName];

    await api.runtime.sendMessage({
      type: "REFRESH_ALARMS",
      buildings: [{ name: alarmName, delay, customType: "hero" }],
    });

    api.runtime.sendMessage({
      type: "CLEAR_STALE_HERO",
      activeNames,
      serverTag,
    });
  } catch {
    // Fetch errors are non-critical
  } finally {
    fetchState.hero.isFetching = false;
  }
}
```

**Step 2: Commit**
```bash
git add extensions/travAlarm/fetchers.js
git commit -m "feat(travAlarm): add fetchHeroData() periodic hero fetcher"
```

---

### Task 3: Update background.js — refreshTypes, CLEAR_STALE_HERO, building replace fix

**Files:**
- Modify: `extensions/travAlarm/background.js`

**Step 1: Add `"hero"` to refreshTypes array**

Find the `refreshTypes` array (around line 395):
```js
const refreshTypes = [
  "training",
  "resource",
  "storage",
  "culture",
  "farmlist",
  "daily",
];
```
Change to:
```js
const refreshTypes = [
  "training",
  "resource",
  "storage",
  "culture",
  "farmlist",
  "daily",
  "hero",
];
```

**Step 2: Add CLEAR_STALE_HERO message handler**

After the `CLEAR_STALE_CELEBRATIONS` case (around line 574), add:
```js
case "CLEAR_STALE_HERO":
  // keepExpired=true: fired hero alarms stay until user dismisses them
  filterStaleAlarms("hero", msg.activeNames, msg.serverTag, true);
  saveState();
  break;
```

**Step 3: Fix building replace — remove `!a.silenced` guard**

Find the building replace `findIndex` block in the `REFRESH_ALARMS` handler (around line 452). Change:
```js
const idx = alarms.findIndex(
  (a) =>
    a.customType == null &&
    !a.name.includes("⚔️") &&
    !a.isPinned &&
    !a.silenced &&
    a.name.includes(`(${villagePart})`) &&
    a.name.includes(serverTagPart) &&
    a.scheduledTime <= now,
);
```
To (remove the `!a.silenced &&` line):
```js
const idx = alarms.findIndex(
  (a) =>
    a.customType == null &&
    !a.name.includes("⚔️") &&
    !a.isPinned &&
    a.name.includes(`(${villagePart})`) &&
    a.name.includes(serverTagPart) &&
    a.scheduledTime <= now,
);
```

**Step 4: Commit**
```bash
git add extensions/travAlarm/background.js
git commit -m "feat(travAlarm): hero refreshType + CLEAR_STALE_HERO + building replace silenced fix"
```

---

### Task 4: Remove scanHero() from scanners.js

**Files:**
- Modify: `extensions/travAlarm/scanners.js`

**Step 1: Remove the `scanHero()` call from `scan()`**

In `scan()`, find and remove these lines (around line 60-61):
```js
const heroStatuses = tryScan(scanHero, activeVillage, villageMap);
if (heroStatuses && heroStatuses.length > 0) found.push(...heroStatuses);
```

**Step 2: Remove the `scanHero()` function**

Delete the entire `scanHero` function (lines ~567–653 in the current file). It starts with:
```js
function scanHero(activeVillage, villageMap) {
```
and ends with the closing `}` of that function.

**Step 3: Remove `NON_BUILDING_EMOJIS` hero emoji note** (optional cleanup — leave the array as-is since ⚔️ is still valid for `handleQueueCleanup` to skip)

**Step 4: Commit**
```bash
git add extensions/travAlarm/scanners.js
git commit -m "refactor(travAlarm): remove scanHero() — replaced by fetchHeroData()"
```

---

### Task 5: Wire fetchHeroData() into content.js, remove heroScanReady

**Files:**
- Modify: `extensions/travAlarm/content.js`

**Step 1: Add HERO timing constants to `TIMING_INTERVALS`**

Find the `TIMING_INTERVALS` object and add:
```js
const TIMING_INTERVALS = {
  STATE_SYNC: 200,
  TRAINING_INITIAL: 3000,
  TRAINING_REPEAT: 300000,
  WAREHOUSE_INITIAL: 5000,
  WAREHOUSE_REPEAT: 120000,
  CELEBRATIONS_INITIAL: 7000,
  CELEBRATIONS_REPEAT: 600000,
  STORAGE_REGEN: 90000,
  ATTACK_CHECK_INITIAL: 10000,
  ATTACK_CHECK_REPEAT: 120000,
  HERO_INITIAL: 3000,      // ← add
  HERO_REPEAT: 60000,      // ← add
};
```

**Step 2: Wire the fetcher in `startLoops()`**

Add after the attack check wiring:
```js
setTimeout(fetchHeroData, jitterMs(TIMING_INTERVALS.HERO_INITIAL));
_activeIntervals.push(
  setInterval(fetchHeroData, jitterMs(TIMING_INTERVALS.HERO_REPEAT)),
);
```

**Step 3: Remove `heroScanReady` timeout**

Find and delete:
```js
setTimeout(() => {
  heroScanReady = true;
}, jitterMs(TIMING_INTERVALS.HERO_SCAN_READY));
```

Also remove `HERO_SCAN_READY: 500` from `TIMING_INTERVALS` if it's still there.

**Step 4: Commit**
```bash
git add extensions/travAlarm/content.js
git commit -m "feat(travAlarm): wire fetchHeroData() intervals, remove heroScanReady timeout"
```

---

### Task 6: Manual smoke test in browser

**Step 1: Load the extension**

In Chrome: `chrome://extensions` → enable Developer Mode → Load Unpacked → select `extensions/travAlarm/`

**Step 2: Navigate to Travian and verify hero alarm**

- Open any Travian page with the extension loaded
- Wait ~3s for `fetchHeroData()` to fire
- If hero is on adventure: open the alarm widget and confirm a `⚔️ Going to Adventure [server]` alarm appears
- If hero is home: confirm no stale hero alarm accumulates

**Step 3: Verify building replace**

- Mute (silence) a building alarm in the widget
- Wait for the building to finish and a new one to appear in the DOM queue
- Confirm the silenced alarm is replaced by the new one (not stacked)

**Step 4: Final commit if any tweaks needed, then done**
