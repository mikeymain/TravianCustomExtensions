# Debug Session Learnings

This file is automatically maintained by the extension-debugger agent. Each entry records what was learned from a debugging session so future sessions can resolve similar issues faster.

**Format**: Entries are appended chronologically. Each entry is tagged with a pattern category for searchability.

**Pattern tags**: `injection-failure`, `selector-breakage`, `storage-corruption`, `message-passing-failure`, `timing-race`, `service-worker-death`, `permission-gap`, `cross-extension-conflict`

---

<!-- New entries are appended below this line -->

## 2026-04-03 — OasisCalc — Sort-by-distance silently drops oases due to unconditional profitability partition
- **Symptom**: Some oases not appearing when sorting by distance in the Troops tab; same oases visible in Hero tab
- **Misleading signals**: None — no recent logic changes in git; data collection and filtering were correct. The Hero and Preview tabs worked fine, masking that the issue was Troops-tab-specific
- **Actual root cause**: `renderTroopTab()` in `analyzer.js` (lines 931-932) unconditionally partitioned the sort result into "profitable first, unprofitable second" before applying `sortMode`. When `sortMode === "dist"`, the partition overrode pure distance order. `list.slice(0, 20)` then silently cut off all unprofitable oases when ≥20 profitable ones existed, even if the unprofitable ones were geographically nearer
- **Fix**: `analyzer.js` — wrapped the `netRes` guard in `if (sortMode !== "dist")`. Profitable-first ordering preserved for all score-based modes; pure distance sort is unaffected
- **Prevention**: When a comparator has a pre-guard that overrides the primary sort key, ensure the guard is conditioned on the sort mode. Pre-guards that run unconditionally will silently corrupt any sort mode where their ranking dimension is irrelevant. Cross-check tabs that share the same underlying data but use different renderers — discrepancies between tabs are a strong signal the bug is in one renderer's sort/filter, not in data collection
- **Pattern tag**: `selector-breakage`

## 2026-04-03 — OasisCalc — Sort-by-distance in troop tab omits unprofitable oases due to unconditional netRes pre-guard
- **Symptom**: Some oases missing when sorting by distance — list appears incomplete; closer oases hidden behind farther ones
- **Misleading signals**: Hero tab and preview tab show all oases correctly at the same distance sort, making it look like a data collection issue. `resultsMap` contains all the oases. The radius filter is correct. No recent code changes to the sort logic.
- **Actual root cause**: `renderTroopTab()` in `analyzer.js` (lines 930-932) has an unconditional pre-sort guard `if (a.netRes < 0 && b.netRes >= 0) return 1` that partitions the list into "profitable first, unprofitable second" regardless of `sortMode`. When `sortMode === "dist"`, the list is not sorted by pure distance — it is sorted by [profitable-by-distance, then unprofitable-by-distance]. The `list.slice(0, 20)` display cap then cuts off the unprofitable partition entirely if ≥20 profitable oases exist. Closer unprofitable oases silently vanish.
- **Fix**: `analyzer.js` lines 930-932 — wrap the two `netRes` guard lines in `if (sortMode !== "dist") { ... }`. This preserves profitable-first ordering for all score-based sorts while allowing distance sort to operate on the full unpartitioned list.
- **Prevention**: Any pre-sort guard that overrides the user-selected sort mode must be conditional on that sort mode. A pre-guard that runs unconditionally before a `switch (sortMode)` is a red flag — check every such pattern across all render functions. Also note that `renderHeroTab` and `renderTroopTabPreview` have no such guard, creating an inconsistency that was the tell-tale sign during investigation.
- **Pattern tag**: `selector-breakage`

## 2026-03-29 — travAlarm — Storage alarms randomly wiped by unconditional CLEAR_STALE_STORAGE with empty activeNames
- **Symptom**: All storage alarms (📦 Warehouse Full / Granary Full) disappear without user action, seemingly at random
- **Misleading signals**: "Random" appearance suggested service-worker-death or storage key collision; neither was the cause. The wipe is deterministic — it happens on any fetch cycle where all storages are above the 1h30m threshold
- **Actual root cause**: `fetchWarehouseData` in `fetchers.js` sent `CLEAR_STALE_STORAGE` unconditionally after every successful fetch, even when `activeNames` was empty (no near-full storages found). The background `filterStaleAlarms("storage", [], serverTag, false)` interpreted an empty `activeNames` as "no storage alarms are valid" and deleted all unexpired, non-silenced storage alarms for the server, then persisted the empty state via `saveState()`
- **Fix**: `fetchers.js` lines ~293-297 — wrapped `CLEAR_STALE_STORAGE` send in `if (activeNames.length > 0)`. Empty-result fetches no longer trigger a wipe. Mirrors the existing guard pattern in `fetchTrainingData` (line 170)
- **Prevention**: Every `CLEAR_STALE_*` message must be gated on a non-empty `activeNames` unless the fetcher explicitly intends to wipe all alarms of that type (which `fetchCelebrationsData` does, intentionally, using `keepExpired=true` for safety). Before sending any cleanup message, ask: "Is an empty result here authoritative evidence that no such alarms exist, or just evidence that none qualified this cycle?" If the latter, gate the send
- **Pattern tag**: `storage-corruption`

## 2026-03-29 — travAlarm — Storage alarms and attack sound re-trigger every tick due to broken condition in runAlarmTick()
- **Symptom**: Storage alarms fire sound repeatedly; attack sound triggers randomly even with no active attack
- **Misleading signals**: Looked like a regression of the 2026-03-28 orphaned siren fix — same symptoms, but previous fix was fully present and correct
- **Actual root cause**: `runAlarmTick()` had a two-branch OR condition: `(now >= scheduledTime && !notified && !silenced) || (notified && !silenced)`. The second branch fired sound for ANY previously-triggered, unsilenced alarm on EVERY tick, regardless of how long ago it fired. Attack alarms stuck in this state escalated sound type to "attack" on every tick.
- **Fix**: `background.js` line 237-239 — replaced the two-branch condition with `now >= a.scheduledTime && !a.silenced`. Simpler, correct, preserves re-trigger intent (past-due + unsilenced = keep sounding) without spurious re-fires.
- **Prevention**: Alarm trigger conditions should use the scheduled time as the single source of truth. The `notified` flag is for state tracking only — never use it as a sound trigger gate. Any OR branch in a sound trigger condition is a red flag.
- **Pattern tag**: `storage-corruption`, `service-worker-death`

## 2026-03-28 — travAlarm — Attack alarm fires randomly due to orphaned siren alarms
- **Symptom**: Attack alarm sound triggers when there is no actual incoming attack
- **Misleading signals**: Initially suspected timing-race or content script DOM selector reading `.attack` class incorrectly. The sidebar attack detection logic is actually correct.
- **Actual root cause**: Two interacting bugs: (1) Siren alarms (🚨) with `delay: 100` fire instantly and persist in storage with `notified: true`. The background cleanup only removes sirens inside a block gated by `expiredTrackers.length > 0` — if no tracker (⚠️) was ever created (rally point fetch failed), the gate never opens and the siren persists forever, re-triggering the attack sound on every `runAlarmTick()`. (2) The `ignoredAttacks` set (which prevents dismissed sirens from being recreated) was only in-memory and reset on every service worker restart, allowing content scripts to recreate dismissed sirens.
- **Fix**: (1) Added orphaned siren cleanup in `background.js` `runAlarmTick()` — removes sirens that have been notified for >60s with no corresponding tracker. (2) Persisted `ignoredAttacks` to `chrome.storage.local` under key `_w4ia`, restoring it on SW startup.
- **Prevention**: Any in-memory state in service workers that gates alarm behavior must be persisted to storage. Cleanup logic should not be gated solely on the existence of a companion entity — always have a timeout-based fallback.
- **Pattern tag**: `service-worker-death`, `storage-corruption`

## 2026-03-29 — travAlarm — Granary/warehouse alarm not created when storage is already full (server shows "-")
- **Symptom**: Granary is at 100% / full but no storage alarm appears in the alarm list
- **Misleading signals**: Alarm system and tick logic looked fine — the issue appeared to be a missing alarm entry, not a broken notification
- **Actual root cause**: Travian server renders `"-"` (a dash) in the fill-time column when a storage is already at capacity. `parseCellDelay("-")` returns `0` because no `HH:MM:SS` pattern matches. The gate `delay > 0 && delay < STORAGE_THRESHOLD` then rejects delay=0, so no alarm is ever created for full storages.
- **Fix**: `fetchers.js` primary path (lines ~226-241) and fallback path (line ~273) — added an explicit "already full" check: if cell text is `"-"` or `"–"`, treat as `alreadyFull=true` with `delay=0` and bypass the `delay > 0` gate. An alarm created with `delay=0` fires immediately on the next `runAlarmTick()` since `now >= scheduledTime` is immediately true.
- **Prevention**: When parsing time values from server-rendered tables, always handle the "already complete" sentinel value (`"-"` or similar) explicitly. Do not rely solely on a countdown timer being present — the absence of a timer can mean "done" not "no data".
- **Pattern tag**: `selector-breakage`

## 2026-03-29 — travAlarm — Full reset (all alarms + sound mode) on service worker cold wake
- **Symptom**: All alarms disappeared and sound settings reset to default, seemingly at random
- **Misleading signals**: Previous `CLEAR_STALE_STORAGE` bug was fixed (guarded by `activeNames.length > 0`), so that was not the cause. Reset also cleared sound mode, which `CLEAR_STALE_*` never touches.
- **Actual root cause**: Two bugs: (1) The `stateReady` promise only gated `GET_ACTIVE_ALARMS` and `runAlarmTick`, but NOT `saveState`. Content scripts send messages immediately on page load. If any arrived before `chrome.storage.local.get().then()` resolved, `saveState()` persisted empty defaults (`alarms=[]`, `soundMode="all"`), overwriting all stored data. (2) `REFRESH_ALARMS` had `delay <= 0` guard that dropped `delay=0` alarms needed for already-full storage alarms.
- **Fix**: `background.js` added `_stateLoaded` flag (set `true` inside storage `.then()`). `saveState()` returns early if `\!_stateLoaded`. Also changed `delay <= 0` to `delay < 0` in `REFRESH_ALARMS`.
- **Prevention**: In MV3 service workers every write path (`saveState`) must be gated on state having loaded from storage. The `stateReady` promise only covers read paths. A cold SW wake races against incoming messages from content scripts.
- **Pattern tag**: `service-worker-death`, `storage-corruption`

## 2026-03-30 — travAlarm — Hero oasis movement triggers attack alarm due to shared .attack CSS class
- **Symptom**: Attack alarm sounds every time the user sends their hero to an oasis
- **Misleading signals**: Looked related to the 2026-03-28 orphaned siren bug (same attack sound symptom), but that fix was intact. No code regression found in git log.
- **Actual root cause**: Travian marks the hero's home village `.listEntry` in the sidebar with the `.attack` CSS class for outbound hero movements (to oases, adventures, etc.) — the same class used for genuine incoming enemy attacks. `scanForSidebarAttacksAndFetch()` only checked `entry.classList.contains("attack")` with no movement-type discrimination, so hero oasis trips instantly created a siren alarm (`🚨`, `customType: "attack"`, `delay: 100`) and triggered the attack sound.
- **Fix**: `fetchers.js` — added a guard after the `.attack` class check: `if (entry.querySelector(".hero-icon, .unit.hero")) return;`. Hero movement entries contain a `.hero-icon` span (confirmed in `helpers.js` line 149 which strips this class). Enemy attack entries do not.
- **Prevention**: When using CSS class presence as a detection signal, always check if that class is reused for semantically different states. In Travian's DOM, `.attack` on a listEntry means "this village has outgoing attack-type movement OR is under attack" — not just the latter. Verify the selector against hero/reinforcement/attack movement types before treating it as authoritative.
- **Pattern tag**: `selector-breakage`

## 2026-04-03 — travAlarm — Guard in startAlarmSound() silenced the 60s safety-net tick
- **Symptom**: Alarm sound doesn't go off right away / fails to replay after cooldown in some cases
- **Misleading signals**: The SOUND_RECHECK loop (content.js cooldown → recheck → PLAY_SOUND) still worked correctly on its own. The bug only manifests when the recheck message is missed (SW sleeping, network hiccup) and the 60s chrome.alarms tick is the fallback.
- **Actual root cause**: During the sound architecture refactor, a guard `if (soundBroadcastState === type && !_recheckPending) return;` was added to `startAlarmSound()` to prevent "redundant" PLAY_SOUND messages on every 60s tick. The guard fires exactly when `soundBroadcastState` already equals the type AND no recheck is pending — which is normal during an active alarm. The 60s tick was always intentional as a safety-net fallback in case `onended`/SOUND_RECHECK is missed. The guard disabled that fallback entirely.
- **Fix**: `background.js` — removed the early-return guard from `startAlarmSound()`. The function always broadcasts PLAY_SOUND when called. `_recheckPending` is still cleared inside the function for bookkeeping but is no longer used as a guard condition.
- **Prevention**: Do not add guards to functions whose "redundant" calls are intentional fault-tolerance. The old comment said "Always re-broadcast on every tick so the content script replays after the previous sound ended." When a comment says "always", a conditional return is a red flag. Distinguish "unnecessary work" (efficiency gain) from "intentional redundancy" (fault tolerance) before adding guards.
- **Pattern tag**: `timing-race`

## 2026-04-03 — OmniView — Merchants column "12/12" concatenated to "1212" on Overview tab due to blocklist URL guard
- **Symptom**: Village overview tab shows "1212" injected into the village name cell instead of nothing; merchant count column contains "12/12"
- **Misleading signals**: None — the symptom directly pointed at the URL guard logic
- **Actual root cause**: `calculateVillageSums()` used a blocklist guard (blocking `warehouse`, `capacity`, `culture`, `troops`) instead of an allowlist. The Overview tab URL (`/village/statistics/resources/resources` minus the tab segment) passes all blocklist checks and falls through. `text.replace(/[^\d]/g, "")` strips the `/` from "12/12" → "1212", which gets summed and injected into the name cell.
- **Fix**: `content.js` — replaced blocklist with allowlist: `if (!url.includes("resources") && !isProduction) return;`
- **Prevention**: URL guards for content scripts that should only run on specific tabs must be allowlists, not blocklists. A blocklist will always have gaps for new or unexpected tab URLs. If only 2 tabs are valid, explicitly check for those 2.
- **Pattern tag**: `selector-breakage`

## 2026-04-03 — travAlarm — Hero oasis movement triggers attack siren on hover due to transient DOM gap in .hero-icon guard
- **Symptom**: Attack siren sounds when user hovers over the hero icon in the Travian sidebar while hero is en route to an oasis. Bug does NOT trigger at hero departure — only on hover.
- **Misleading signals**: The 2026-03-30 `.hero-icon` DOM guard fix was confirmed still present and intact. A `currentAlarms` secondary guard was also attempted but failed: both `scanHero()` and `scanForSidebarAttacksAndFetch()` run in the same `scan()` call, so `currentAlarms` is stale when the guard checks it — the hero alarm hasn't been synced back from the background yet.
- **Actual root cause**: Hovering the hero icon causes Travian's Tippy.js to append `.tippy-content` to `document.body`. This childList mutation fires the MutationObserver → `scan()` → `scanForSidebarAttacksAndFetch()`. Simultaneously, Travian re-renders the sidebar `.listEntry`, transiently removing `.hero-icon` in the same event-loop tick. The DOM guard misses. The `currentAlarms` fallback also misses because the hero alarm is created in the same tick but not yet persisted.
- **Fix**: `fetchers.js` — replaced the `currentAlarms` secondary guard with a live tooltip DOM check. If `.tippy-content` or `#travian_tooltip` is present in the DOM containing "oasis", "adventure", or "reinforc", skip the `.attack` entry. The tooltip node is already in the DOM when `scan()` fires (it's what triggered the MutationObserver), so this check is always reliable.
- **Prevention**: When a MutationObserver fires because of a DOM insertion, both the cause (the inserted node) and the scan run in the same tick. Guards that depend on async state (currentAlarms, storage) are always stale at that moment. Use the triggering DOM node itself as the guard — it's the only thing guaranteed to be present.
- **Pattern tag**: `selector-breakage`, `timing-race`
- **Update to 2026-03-30 entry**: Same symptom, different trigger path (hover vs departure). The `.hero-icon` DOM guard handles departure; the tooltip live DOM check handles hover. `currentAlarms` is NOT a reliable secondary guard here.

## 2026-04-04 — OasisCalc — Stale oasis data persists across map sessions (two causes)
- **Symptom**: Oasis results list retains old entries from previous scans; opening the map does not clear the list
- **Misleading signals**: None — git history showed the `loadScanData()` regression clearly. The SPA navigation issue required tracing the `resultsMap` lifecycle.
- **Actual root cause**: Two interacting issues: (1) Commit `300f534` ("newnew") re-added `loadScanData()` to `createUI()`, undoing the intentional removal from commit `535331c`. This restored all historical scan data from `chrome.storage.local` into `resultsMap` on every page load. (2) `resultsMap` was never `.clear()`-ed on map open. Because Travian is a SPA, navigating away from the map and back does not reload content scripts — `resultsMap` retains data from all previous map visits in the same tab session.
- **Fix**: (1) `ui.js` — removed `loadScanData()` from `createUI()`. (2) `main.js` — added `resultsMap.clear()` before `createUI()` so each map visit starts with a fresh empty map.
- **Prevention**: In SPA-injected extensions, any in-memory collection (Map, Array, Set) used for scan results must be explicitly cleared when the target page is entered, not just initialized at script load time. Script load happens once per tab; page entry can happen many times. Also: when a commit intentionally removes a function call, document why with a comment to prevent regression.
- **Pattern tag**: `storage-corruption`
