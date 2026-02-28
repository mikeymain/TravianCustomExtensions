# Design: Troop Training Alarms for TravAlarm

**Date:** 2026-02-28
**Status:** Approved

## Overview

Add automatic troop training queue tracking to TravAlarm. One alarm per training building per village fires when that building's queue finishes. Works across all servers via the existing `serverTag` isolation pattern.

## Fetch Triggers (Hybrid)

`fetchTrainingData()` is triggered two ways, sharing a single `lastTrainingFetchTime` timestamp:

| Trigger | Condition | Cooldown |
|---|---|---|
| Periodic (background) | Every 5 minutes via existing `setInterval` | 300 000 ms |
| On-page (immediate) | `scan()` detects current URL is `/village/statistics/troops/training` OR a `build.php` page whose DOM contains a training queue table | 30 000 ms |

On-page detection uses a DOM sentinel class (not hardcoded GIDs) so it covers Barracks, Stable, Great Barracks, Great Stable, Workshop, Residence, and Palace automatically.

`window.location.origin` is used for the fetch URL so it always hits the correct Travian server.

## Parsing

Fetch `/village/statistics/troops/training` and parse with `DOMParser`.

Group rows by `[building section header, village name]`. For each group take the row with the **maximum `timer.value`** (seconds remaining) — the last item in that building's queue.

## Alarm Naming

```
Troop Queue - Barracks (VillageName) [serverTag]    ← internal key
Troop Queue - Barracks (VillageName)                 ← displayed (serverTag stripped by getStyledDisplayName)
```

Building label comes from the section header in the page HTML — no hardcoded GID-to-name mapping.

## Update Semantics (background.js)

New `customType: 'training'` introduced. In `REFRESH_ALARMS`:

- Alarm name already exists → update `scheduledTime`, reset `notified` and `silenced` to `false`
- Alarm name not found → create fresh entry

New message `CLEAR_STALE_TRAINING`:
- Sent after each **successful** fetch with the list of currently-active training alarm names for this server
- Background deletes any `customType: 'training'` alarm for this `serverTag` not in the list

Sound: uses existing `normal` sound, same as building queue alarms.

## Error Handling

- Fetch fails → silent fail, no stale cleanup triggered, existing alarms preserved, retry on next cycle
- Training page returns no rows → `CLEAR_STALE_TRAINING` fires with empty list, removes all training alarms for this server
- Multi-server tabs → `serverTag` in alarm name provides full isolation

## Files Changed

| File | Change |
|---|---|
| `travalarm/content.js` | Add `fetchTrainingData()`, hook into `scan()` for on-page trigger, add to periodic interval |
| `travalarm/background.js` | Add `customType: 'training'` update-by-name in `REFRESH_ALARMS`, add `CLEAR_STALE_TRAINING` handler |

No manifest changes. No new files. No UI changes — training alarms appear in the existing alarm list.
