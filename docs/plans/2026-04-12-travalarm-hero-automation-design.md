# travAlarm: Hero Automation & Building Replace Design

Date: 2026-04-12

## Summary

Two changes to travAlarm:

1. **Hero alarms fully automated** — replace DOM-only `scanHero()` with a periodic `fetchHeroData()` fetcher (same pattern as `fetchTrainingData`). Hero movements on the adventure page are detected even when the user is on any other page.
2. **Building alarms replace silenced/done entries** — when a new building alarm arrives from the DOM, it replaces any silenced (muted) alarm for the same village, not just expired ones.

---

## Change 1: fetchHeroData()

### Source

Fetch `window.location.origin + "/hero/adventures"` — the page always contains a `.heroState` element when the hero is moving.

### Parsing

- Status text: `.heroState` innerText, e.g. `"Your hero is on its way to an adventure. Arrival in 00:08:35 at 13:57"`
- Delay: parse `"Arrival in HH:MM:SS"` with existing `parseSmartDuration()`
- Action label: keyword-match on status text (same logic as current `scanHero`):
  - `"oasis"` → `"Going to Oasis"`
  - `"adventure"` → `"Going to Adventure"`
  - `"reinforce"` → `"Reinforcing"`
  - `"attack"` → `"Attacking from"`
  - default → `"Returning to"`
- If no `.heroState` or no `"Arrival in"` match → hero is home, send `CLEAR_STALE_HERO` with empty activeNames

### Alarm format

```
⚔️ Going to Adventure | [serverTag]
```

Same as current `scanHero` output (minus `<span>` HTML wrapper — plain text name).

### customType

`"hero"` (new type, not `null`)

### Cooldown

60s (same as warehouse/celebrations)

### fetchState entry

```js
hero: { isFetching: false, lastTime: 0 }
```

### Loop wiring (content.js)

- `HERO_SCAN_INITIAL: 3000`
- `HERO_SCAN_REPEAT: 60000` (1 min)
- Remove `heroScanReady` flag and the `setTimeout` that sets it
- Remove `scanHero()` call from `scan()` in scanners.js

### background.js changes

**REFRESH_ALARMS handler** — add `"hero"` to `refreshTypes` array so hero alarms update in-place like training alarms (no duplicate accumulation).

**New message handler** `CLEAR_STALE_HERO`:
```js
case "CLEAR_STALE_HERO":
  filterStaleAlarms("hero", msg.activeNames, msg.serverTag, true); // keepExpired=true
  saveState();
  break;
```

**runAlarmTick** — hero alarms use `customType === "hero"`, which is not in `specialRegex` check, so they play normal sound by default (correct).

### Remove

- `scanHero()` function from `scanners.js`
- `heroScanReady` state variable and its `setTimeout` from `content.js`/`state.js`
- `lastHeroStatusText` variable (only used by `scanHero`)

---

## Change 2: Building replace includes silenced alarms

### Location

`background.js`, `REFRESH_ALARMS` handler, building replace block (the `else if (newB.customType == null)` branch).

### Current logic

```js
const idx = alarms.findIndex(
  (a) =>
    a.customType == null &&
    !a.name.includes("⚔️") &&
    !a.isPinned &&
    !a.silenced &&          // ← only replaces non-silenced expired alarms
    a.name.includes(`(${villagePart})`) &&
    a.name.includes(serverTagPart) &&
    a.scheduledTime <= now,
);
```

### Change

Remove `!a.silenced` condition:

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

This means: when a new building finishes queuing in the DOM and a building alarm for that village has already fired (done) or been muted, it gets replaced rather than accumulating.

---

## Files Changed

- `extensions/travAlarm/fetchers.js` — add `fetchHeroData()`
- `extensions/travAlarm/scanners.js` — remove `scanHero()`, remove hero call from `scan()`
- `extensions/travAlarm/state.js` — add `hero` to `fetchState`, remove `heroScanReady` and `lastHeroStatusText`
- `extensions/travAlarm/content.js` — wire `fetchHeroData()` intervals, remove `heroScanReady` timeout
- `extensions/travAlarm/background.js` — add `"hero"` to refreshTypes, add `CLEAR_STALE_HERO` handler, remove `!a.silenced` from building replace
