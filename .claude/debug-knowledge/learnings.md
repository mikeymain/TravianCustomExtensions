# Debug Session Learnings

This file is automatically maintained by the extension-debugger agent. Each entry records what was learned from a debugging session so future sessions can resolve similar issues faster.

**Format**: Entries are appended chronologically. Each entry is tagged with a pattern category for searchability.

**Pattern tags**: `injection-failure`, `selector-breakage`, `storage-corruption`, `message-passing-failure`, `timing-race`, `service-worker-death`, `permission-gap`, `cross-extension-conflict`

---

<!-- New entries are appended below this line -->

## 2026-03-28 — travAlarm — Attack alarm fires randomly due to orphaned siren alarms
- **Symptom**: Attack alarm sound triggers when there is no actual incoming attack
- **Misleading signals**: Initially suspected timing-race or content script DOM selector reading `.attack` class incorrectly. The sidebar attack detection logic is actually correct.
- **Actual root cause**: Two interacting bugs: (1) Siren alarms (🚨) with `delay: 100` fire instantly and persist in storage with `notified: true`. The background cleanup only removes sirens inside a block gated by `expiredTrackers.length > 0` — if no tracker (⚠️) was ever created (rally point fetch failed), the gate never opens and the siren persists forever, re-triggering the attack sound on every `runAlarmTick()`. (2) The `ignoredAttacks` set (which prevents dismissed sirens from being recreated) was only in-memory and reset on every service worker restart, allowing content scripts to recreate dismissed sirens.
- **Fix**: (1) Added orphaned siren cleanup in `background.js` `runAlarmTick()` — removes sirens that have been notified for >60s with no corresponding tracker. (2) Persisted `ignoredAttacks` to `chrome.storage.local` under key `_w4ia`, restoring it on SW startup.
- **Prevention**: Any in-memory state in service workers that gates alarm behavior must be persisted to storage. Cleanup logic should not be gated solely on the existence of a companion entity — always have a timeout-based fallback.
- **Pattern tag**: `service-worker-death`, `storage-corruption`
