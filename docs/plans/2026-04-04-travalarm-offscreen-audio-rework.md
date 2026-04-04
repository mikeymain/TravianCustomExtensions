# travAlarm: Offscreen Audio System Rework

**Date:** 2026-04-04
**Priority:** Reliability first, then volume control feature

## Context

The current alarm sound system delegates audio playback from the MV3 service worker to a single content script tab via `PLAY_SOUND`/`STOP_SOUND` messages. This architecture has caused 4 major sound bugs in the past week: orphaned sirens re-triggering, cooldown replay failures, hero oasis false positives, and stuck playback states. The root causes are scattered state management across files, fragile single-tab routing (tab closes/sleeps/navigates), and hacky autoplay unlock via muted play+pause on user gesture.

## Architecture

Replace tab-routed content script audio with the **Chrome Offscreen API** — a dedicated hidden extension document that owns all audio playback.

### Current flow (fragile)
```
background.js → picks a tab → PLAY_SOUND → content.js (Audio + unlock + state machine + cooldown → SOUND_RECHECK → background)
```

### New flow (reliable)
```
background.js → ensureOffscreen() → PLAY_SOUND → offscreen.js (Audio + state machine + cooldown → SOUND_RECHECK → background)
```

## New Files

### `offscreen.html`
Minimal shell — loads `offscreen.js`.

### `offscreen.js` (~70 lines)
Port of content.js audio code (lines 72-202) with key differences:
- **No autoplay unlock** — offscreen docs bypass Chrome's autoplay policy
- **No `api` shim** — extension page, uses `chrome.runtime` directly
- **Volume support** — `SET_VOLUME` message sets `audio.volume` on all cached elements
- Same state machine: `idle → playing → cooldown → idle`
- Same cooldowns: 3000ms (normal), 1000ms (attack)
- Same 15s safety timer for stuck playback
- Sends `SOUND_RECHECK` back to background after cooldown

## File Changes

### `manifest.json`
- Add `"offscreen"` to permissions array

### `background.js` (~30 added, ~35 removed)

**Remove:**
- `soundTabId` variable
- `broadcastToTravianTabs()` function
- `pickFallbackTab()` function
- `sendSoundToOneTab()` function
- `chrome.tabs.onRemoved` listener for soundTabId

**Add:**
- `ensureOffscreen()` — calls `chrome.offscreen.createDocument()` before every sound message. Uses try/catch; if doc already exists, the error is caught silently. No caching flag — always attempts creation for self-healing.
- `volume` state variable (default: 80%), persisted to storage key `_w4vol`
- `SET_VOLUME` message handler
- Volume included in `GET_ACTIVE_ALARMS` response
- Volume pushed to offscreen before every `PLAY_SOUND` (survives SW restart)

**Replace:**
- `startAlarmSound()` → `await ensureOffscreen()` then `chrome.runtime.sendMessage({ type: "PLAY_SOUND" })`
- `stopAlarmSound()` → `await ensureOffscreen()` then `chrome.runtime.sendMessage({ type: "STOP_SOUND" })`

### `content.js` (~130 lines removed)
Delete lines 72-202 entirely:
- `_audioCache`, `_playState`, `_audioUnlocked`
- `_requestSoundRecheck()`, `_getAudio()`, `_unlockAudio()`
- `_playSound()`, `_stopSound()`
- Three `addEventListener` calls for autoplay unlock
- `PLAY_SOUND`/`STOP_SOUND` message listener

### `ui.js` (~15 lines added)
- Volume slider (`<input type="range">`) in the sound mode panel after the 4 mode options
- `input` event handler sends `SET_VOLUME` to background in real-time
- Slider value synced from `GET_ACTIVE_ALARMS` response in `syncState()`

### `content.css` (~20 lines added)
- `.audio-volume-row` flex container with label, slider, value display
- Slider uses `accent-color: var(--tw-accent)` to match theme

## Message Protocol

| Direction | Message | Fields | Purpose |
|-----------|---------|--------|---------|
| bg → offscreen | `PLAY_SOUND` | `{ soundType: "normal"\|"attack" }` | Start playback |
| bg → offscreen | `STOP_SOUND` | `{}` | Stop all audio |
| bg → offscreen | `SET_VOLUME` | `{ volume: 0-100 }` | Update volume |
| offscreen → bg | `SOUND_RECHECK` | `{}` | Cooldown expired, re-evaluate |
| content → bg | `SET_VOLUME` | `{ volume: 0-100 }` | From UI slider |

**Key:** `chrome.runtime.sendMessage` from background reaches extension pages (offscreen) but NOT content scripts. PLAY_SOUND/STOP_SOUND naturally only reach offscreen.

## State Management

| State | Location | Persisted | Key |
|-------|----------|-----------|-----|
| `soundMode` | background.js | Yes | `_w4sm` |
| `volume` | background.js | Yes | `_w4vol` |
| `soundBroadcastState` | background.js | No (resets on SW wake — correct) | — |
| `_playState` | offscreen.js | No (resets on doc recreate — correct) | — |
| `_volume` | offscreen.js | No (re-sent before each play) | — |

## Reliability Properties

1. **No tab routing** — eliminates tab-close, tab-sleep, tab-navigate failures
2. **No autoplay unlock** — offscreen docs bypass Chrome's autoplay policy entirely
3. **Self-healing offscreen** — `ensureOffscreen()` before every message; recreates if document closed
4. **Volume sync before play** — survives SW restart without stale state
5. **Net code reduction** — ~24 fewer lines, less surface area for bugs

## Sound Modes (unchanged)

- `all` — play all alarm sounds
- `no_buildings` — skip standard building alarms, play attacks + special events
- `attacks` — attack sounds only
- `none` — mute all

## Verification

1. Load extension, trigger a building alarm → offscreen plays alarm.mp3
2. Trigger an attack alarm → offscreen plays attack.mp3 with priority
3. Change sound mode → verify filtering works
4. Drag volume slider → hear volume change in real-time
5. Close all Travian tabs → alarm still plays (offscreen is tab-independent)
6. Kill service worker via chrome://serviceworker-internals → verify recovery on next tick
7. Check chrome://extensions for no errors
