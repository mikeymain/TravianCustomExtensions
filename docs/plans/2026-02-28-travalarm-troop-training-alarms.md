# Troop Training Alarms Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add automatic troop training queue tracking to TravAlarm — one alarm per training building per village, updated via periodic background fetch and on-page detection.

**Architecture:** `fetchTrainingData()` in content.js fetches `/village/statistics/troops/training`, groups rows by [building, village], takes the max timer per group, and sends `REFRESH_ALARMS` with `customType: 'training'`. Background.js gets a new update-by-name path for training alarms and a `CLEAR_STALE_TRAINING` handler to remove empty queues. The fetch fires every 5 min via `setInterval` and instantly (30s cooldown) when the user is on the training stats page or a training building page.

**Tech Stack:** Firefox MV3 extension — `content.js` (DOM + fetch), `background.js` (alarm state). No new files, no manifest changes.

---

### Task 1: Add training state vars and fetch function to content.js

**Files:**
- Modify: `travalarm/content.js` — after `let isFetchingProd = false; let lastProdFetchTime = 0;` (lines 34-35) and after `fetchProductionData()` block (~line 309)

**Step 1: Add state vars after the existing prod fetch vars**

Find this block (lines 34-35):
```js
let isFetchingProd = false;
let lastProdFetchTime = 0;
```

Add immediately after:
```js
let isFetchingTraining = false;
let lastTrainingFetchTime = 0;
```

**Step 2: Add `fetchTrainingData()` after `fetchProductionData()` ends**

`fetchProductionData()` ends around line 309 with `}`. Add the new function immediately after:

```js
// ==========================================
// TRAINING QUEUE FETCHER
// ==========================================
async function fetchTrainingData() {
    const now = Date.now();
    if (isFetchingTraining || (now - lastTrainingFetchTime < 30000)) return;
    isFetchingTraining = true;
    lastTrainingFetchTime = now;

    try {
        const res = await fetch(window.location.origin + '/village/statistics/troops/training');
        const text = await res.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        // Group rows by [buildingName, villageName], keep max seconds (last in queue)
        const queueMap = {};

        doc.querySelectorAll('table').forEach(table => {
            const thead = table.querySelector('thead');
            if (!thead) return;

            const headerCell = thead.querySelector('th, td');
            if (!headerCell) return;
            const buildingName = cleanText(headerCell.innerText || headerCell.textContent || '');
            if (!buildingName) return;

            table.querySelectorAll('tbody tr').forEach(row => {
                const vilNode = row.querySelector('.vil a') || row.querySelector('.vil');
                if (!vilNode) return;
                const vName = cleanText(vilNode.innerText || vilNode.textContent || '');
                if (!vName) return;

                const timer = row.querySelector('.timer');
                if (!timer) return;
                const seconds = parseInt(timer.getAttribute('value'), 10);
                if (isNaN(seconds) || seconds <= 0) return;

                const key = `${buildingName}__${vName}`;
                if (!queueMap[key] || seconds > queueMap[key].seconds) {
                    queueMap[key] = { buildingName, vName, seconds };
                }
            });
        });

        const newAlarms = [];
        const activeNames = [];

        Object.values(queueMap).forEach(({ buildingName, vName, seconds }) => {
            const alarmName = `Troop Queue - ${buildingName} (${vName}) ${serverTag}`;
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay: seconds * 1000, customType: 'training' });
        });

        if (newAlarms.length > 0) {
            api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: newAlarms });
        }

        // Remove alarms for queues that are now empty
        api.runtime.sendMessage({ type: "CLEAR_STALE_TRAINING", activeNames, serverTag });

    } catch (e) {
        console.error("Watchman: Failed to fetch training data", e);
    } finally {
        isFetchingTraining = false;
    }
}
```

**Step 3: Verify the file looks correct**

Run: open `travalarm/content.js` and confirm:
- `isFetchingTraining` and `lastTrainingFetchTime` exist after the prod vars
- `fetchTrainingData()` is defined before `scanForSidebarAttacksAndFetch`
- No syntax errors (check for unmatched braces)

**Step 4: Commit**

```bash
cd travalarm
git add content.js
git commit -m "feat(travalarm): add fetchTrainingData() with periodic+onpage hybrid fetch"
```

---

### Task 2: Hook fetchTrainingData into scan() and startLoops()

**Files:**
- Modify: `travalarm/content.js` — `scan()` function (~line 209) and `startLoops()` (~line 1436)

**Step 1: Add on-page trigger inside scan()**

In `scan()`, find the block that calls `scanCulturePoints` (~line 253):
```js
        try {
            const celebrations = scanCulturePoints();
            if (celebrations.length > 0) found.push(...celebrations);
        } catch (e) { console.error("CP Scan Error:", e); }
```

Add immediately after that block, before `if (matchedBuildingIds !== null)`:
```js
        // Training queue on-page trigger
        try {
            const isTrainingStatsPage = window.location.pathname.includes('/village/statistics/troops/training');
            const isTrainingBuildingPage = window.location.pathname.includes('build.php')
                && !!document.querySelector('.trainBuilding');
            if (isTrainingStatsPage || isTrainingBuildingPage) {
                fetchTrainingData();
            }
        } catch (e) { console.error("Training Scan Error:", e); }
```

**Step 2: Add periodic fetch in startLoops()**

In `startLoops()`, find the existing setInterval line:
```js
    setInterval(syncState, 200);
```

Add a new line immediately after:
```js
    setInterval(fetchTrainingData, 300000); // Training queue: every 5 minutes
```

**Step 3: Guard training alarms in handleQueueCleanup()**

In `handleQueueCleanup()` (~line 909), find the first guard block:
```js
        if (a.name.includes('⚠️') || a.name.includes('⚔️') || a.name.includes('⭐') || a.name.includes('🌾') || a.name.includes('🎭') || a.name.includes('📦')) return;
        if (a.name.includes('🪵') || a.name.includes('🧱') || a.name.includes('🔩')) return;
```

Add a line immediately after those two guards:
```js
        if (a.customType === 'training') return;
```

**Step 4: Verify**

Check that:
- `scan()` now calls `fetchTrainingData()` when on training stats page or training building
- `startLoops()` has the 5-min interval
- `handleQueueCleanup` skips training alarms

**Step 5: Commit**

```bash
git add content.js
git commit -m "feat(travalarm): hook training fetch into scan() triggers and startLoops()"
```

---

### Task 3: Add training alarm update logic to background.js

**Files:**
- Modify: `travalarm/background.js` — `REFRESH_ALARMS` case (~line 147) and new `CLEAR_STALE_TRAINING` case

**Step 1: Add update-by-name path for training alarms in REFRESH_ALARMS**

In the `REFRESH_ALARMS` case, find the attack update block (~line 154):
```js
                if (newB.customType === 'attack') {
                    // FIX: Check if name is in ignored list.
                    ...
                    const existingAttack = alarms.find(a => a.name === newB.name);
                    if (existingAttack) { existingAttack.scheduledTime = newScheduledTime; return; }
                }
```

Add a training update block immediately after that attack block (before the `isDuplicate` check):
```js
                if (newB.customType === 'training') {
                    const existing = alarms.find(a => a.name === newB.name);
                    if (existing) {
                        existing.scheduledTime = newScheduledTime;
                        existing.notified = false;
                        existing.silenced = false;
                        return;
                    }
                }
```

**Step 2: Add CLEAR_STALE_TRAINING handler**

In the `browser.runtime.onMessage.addListener` switch statement, find the last `case` before the closing `}`:
```js
        case "SET_SOUND_MODE":
            ...
            return Promise.resolve({ soundMode });
    }
```

Add a new case before `SET_SOUND_MODE`:
```js
        case "CLEAR_STALE_TRAINING":
            const activeSet = new Set(msg.activeNames || []);
            alarms = alarms.filter(a => {
                if (a.customType !== 'training') return true;
                if (!a.name.includes(msg.serverTag)) return true;
                return activeSet.has(a.name);
            });
            saveState();
            break;

```

**Step 3: Verify**

Check that:
- Training alarms in `REFRESH_ALARMS` update `scheduledTime` + reset `notified`/`silenced` when name matches
- New alarms without a match fall through to normal `isDuplicate` creation
- `CLEAR_STALE_TRAINING` removes only training alarms for the matching serverTag

**Step 4: Commit**

```bash
git add background.js
git commit -m "feat(travalarm): add training alarm update-by-name and CLEAR_STALE_TRAINING handler"
```

---

### Task 4: Manual smoke test

No automated test framework exists — verify manually:

1. Load the extension in Firefox developer mode (`about:debugging`)
2. Navigate to a Travian server where you have troops in training
3. **Test periodic trigger:** Open any Travian page, wait up to 30 seconds — confirm `Troop Queue - Barracks (VillageName)` appears in the alarm widget
4. **Test on-page trigger (stats):** Navigate to `/village/statistics/troops/training` — alarm should appear/update within 1 second
5. **Test on-page trigger (building):** Navigate to your Barracks building page — alarm should appear/update within 1 second
6. **Test update semantics:** Queue more troops while an alarm exists — within 30s the alarm's countdown should push forward
7. **Test stale cleanup:** Let a training queue finish naturally — alarm should disappear after the next fetch cycle
8. **Test multi-server:** Open two different server tabs — confirm alarms are isolated by server tag and don't cross-contaminate
9. **Test failed fetch:** Temporarily go offline — confirm no alarms are deleted, no console errors crash the extension

**Step 5: Final commit if any fixups needed**

```bash
git add -p  # stage only what changed
git commit -m "fix(travalarm): training alarm smoke test fixups"
```
