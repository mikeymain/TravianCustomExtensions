# TravAlarm attack lifecycle rework

**Goal:** Stop repeated attack alarms while retaining an initial alert and a useful 20-second warning.

**Design:** Keep detection and imminent cards for the existing interface, but give both structured server/village/headline scope, absolute impact timestamps and explicit phases. The background owns deduplication and persisted notification/dismissal state. Audio consumes one-shot attack events; ordinary alarm audio retains its existing repeating behavior. Expire attack cards at impact, and retain bounded dismissal tombstones so stale tabs cannot recreate them.

Alternatives considered: patching name matching leaves lifecycle and audio repeats unresolved; replacing the entire alarm UI adds unrelated scope. Rework the lifecycle behind the existing cards.

## Implementation and verification

1. Add a simulated-clock worker harness and regression tests for repeats, imminent delivery, dismissal, restarts, cross-server identity, impact expiry and cold-start mutations. Run against the current implementation to establish failures.
2. Add a focused attack-state module and integrate it with worker persistence, precise wakeups and serialized sound updates. Migrate old cards using their original date, preserving notified/silenced state.
3. Make the existing rally parser emit structured observations with absolute deadlines; preserve the existing village lock and request cadence. Fix passive sidebar false negatives and avoid interpreting unknown sidebar state as a confirmed clear.
4. Replace offscreen attack repetition with one-shot, deduplicated playback, attack priority and expiry. Verify audio with a controlled Audio implementation and clock.
5. Run all targeted regressions, syntax checks and inspect the final diff. Record findings and limitations. No live game actions are needed for regression tests.

**Behavior:** Each detected wave plays once, then once at 20 seconds remaining. Detection inside that final window produces one alert. Dismissing a card suppresses that phase; clearing both suppresses that wave, while future waves still alert. Refreshes, multiple tabs and worker restarts do not re-arm consumed phases. Attack sound stops on dismissal/expiry or when disabled. Unknown/missing sidebar data does not clear attacks.

**Verification limits:** Browser scheduling can delay wakeups during sleep. Persisting notification state before sending audio favors avoiding repeats; a browser crash in that small interval can lose one sound. Live Travian markup and actual speakers require a browser smoke check.

## Review and outcome

The review identified ordinary-audio reset/cleanup and wave-count update regressions; both received failing tests and fixes. Additional tests cover arrival-order message handling, migration across midnight, stale-tab cleanup and dismissal during offscreen creation. The final changed-code audit found passive DOM parsing, extension-owned state/audio timers and existing fetch cadence; no new game actions or request paths were introduced. The pre-existing incoming-icon selector change was preserved.

Known tradeoff: sidebar absence is not treated as proof of cancellation. Recalled attacks can be dismissed manually and otherwise expire at the recorded impact. Audible delivery was tested with a simulated Audio implementation, not live speakers. The existing 60-second rally-fetch cooldown remains.
