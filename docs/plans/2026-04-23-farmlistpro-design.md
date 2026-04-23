# FarmListPro — Design Document

**Date:** 2026-04-23
**Status:** Design approved, ready for implementation planning

## Purpose

A standalone Chrome extension that acts as a replacement/enhancement for Travian's gold-locked in-game Farm List. Because the in-game farm list requires Gold Club, this extension owns the farm-list concept itself: target lists, raid scheduling, history, analytics, and send orchestration — all outside the game's UI.

Primary use case: early-server intelligence gathering and farming efficiency. Used to evaluate whether a server is worth playing long-term without paying gold to unlock the built-in tool.

## Approach

**Approach 2 — Standalone dashboard** (not a content-script overlay, since we have no access to the in-game farm list page).

The extension is opened via its action icon as a full browser tab with a rich dashboard UI. It stores its own lists of targets, records raid history, schedules report fetches, and orchestrates raid sending via stagger-opened rally-point tabs.

## Architecture

```
extensions/FarmListPro/
├── manifest.json                  MV3 (service worker + popup + options + content scripts)
├── background.js                  Service worker:
│                                    - chrome.alarms scheduler for report fetches
│                                    - BP auto-release daily check
│                                    - storage-quota monitor + archival
│                                    - cross-extension message bridge
├── dashboard/
│   ├── dashboard.html             Full-tab dashboard shell
│   ├── dashboard.js               Entry; wires views
│   ├── sidebar.js                 Village → lists tree
│   ├── lists-view.js              Targets table + totals
│   ├── add-target.js              Paste coords/URL modal
│   ├── wall-calc.js               Attack-power calculator modal
│   ├── send-list.js               Stagger-open rally-point tabs
│   ├── rampage.js                 Mass-send orchestrator
│   └── charts.js                  Sparklines (canvas-based, no deps)
├── options/
│   └── options.html/.js           Extension ID bridge config, cadences, thresholds
├── content/
│   ├── content-rallyfill.js       Prefills troop counts on rally-point send form
│   └── content-senddetect.js      Detects BP error / insufficient-troops on send
├── lib/
│   ├── storage.js                 chrome.storage.local wrapper, schema, archival
│   ├── parsers.js                 URL→coords, report HTML→structured
│   ├── classifier.js              Raid outcome decision tree
│   ├── distance.js                Coord math, bucket routing
│   ├── troop-data.js              Unit speeds/stats/costs; wall bonus formulas
│   ├── report-scraper.js          Fetch /report list + /report?id=N
│   └── bridge.js                  Cross-extension sendMessage API
└── icons/
```

## Data Model

All data in `chrome.storage.local` under namespaced keys.

```js
{
  villages:     Record<villageId, Village>,
  targets:      Record<targetId, Target>,       // targetId = "x|y"
  lists:        Record<listId, List>,
  raids:        Record<raidId, Raid>,
  pendingRaids: Record<raidId, PendingRaid>,
  settings:     Settings,
}
```

### Village (sender)
```js
Village {
  id: string,                    // Travian kid
  name: string,
  x, y: number,
  isScouter: boolean,            // ignores distance buckets
  distanceBuckets: [{ id, min, max }],  // default: 0-5, 5-10, 10-15, 15-20, 20+
  troopTemplates: {              // per bucket
    [bucketId]: { unitType, count } | { units: [{unitType,count},...] }
  },
}
```

### Target
```js
Target {
  id: string,                    // "x|y"
  x, y: number,
  type: "village" | "oasis" | "inactive",
  name: string | null,
  tribe: "roman"|"teuton"|"gaul"|"egyptian"|"hun"|"natar" | null,
  population: number | null,
  populationHistory: [{ at: timestamp, pop: number }],
  tags: Set<string>,             // wall | defended | cranny | failedScout | bigHit | scoutPending | bp
  wallLevel: number | null,
  bpEndsAt: timestamp | null,    // non-null = currently BP'd
  sourceUrl: string | null,
  addedAt: timestamp,
  notes: string,
}
```

### List
```js
List {
  id: string,
  scope: "village" | "global",          // BP list is global
  villageId: string | null,             // null when scope=global
  kind: "distance" | "oasis" | "scout" | "wall" | "defended" |
        "failedScout" | "cranny" | "bigHit" | "beginnersProtection",
  name: string,
  bucketId: string | null,              // for kind=distance
  targetIds: string[],
  troopOverrides: { [targetId]: TroopTemplate | null },
  lastSentAt: timestamp | null,
  rampageEnabled: boolean,              // true for distance/oasis default, false otherwise
  minIntervalMinutes: number,           // 10 distance, 5 oasis, N/A for special
  maxIntervalMinutes: number,           // 20 distance, 10 oasis
  nextEligibleAt: timestamp,            // lastSentAt + rand(min,max)*60s
}
```

### Raid (history)
```js
Raid {
  id: string,
  targetId, villageId, listId: string,
  sentAt: timestamp,
  hitAt: timestamp | null,              // sentAt + distance/speed*3600
  reportId: string | null,
  outcome: "hit" | "defended" | "cranny" | "failedScout" | "wall" |
           "successfulScout" | "animalsKilled" | "pending" | "unknown",
  troopsSent: { unitType, count } | { units: [...] },
  troopsLost: same shape,
  loot: { wood, clay, iron, crop },
  lootTotal: number,
  profit: number,                       // lootTotal - losses*unitCost
}
```

### PendingRaid
```js
PendingRaid {
  raidId, targetId: string,
  sentAt, expectedHitAt, fetchAt: timestamp,
  attempts: number,
}
```

### Settings
```js
Settings {
  staggerDelayMs: 1000,
  reportFetchJitterMs: [2000, 8000],
  reportFetchMaxRetries: 3,
  bigHitThreshold: 5000,
  crannyRatioThreshold: 0.9,
  cadences: {
    distance: { min: 10, max: 20 },
    oasis:    { min: 5, max: 10 },
  },
  bridge: {
    inactiveOpenerV3Id: string | null,
    oasisCalcId: string | null,
  },
  unitCosts: { [unitType]: { wood, clay, iron, crop } },
}
```

## List Kinds

### Distance buckets (per-village)
Default ranges: `0-5`, `5-10`, `10-15`, `15-20`, `20+`. User can add/edit custom ranges per village. When a target is added, it's placed in the matching bucket for every village (one target can live in multiple per-village lists). Scouter villages ignore bucket ranges — all reachable targets go to their scout list.

### Oasis lists (per-village)
For rainbow farming: troop template holds multiple unit types (e.g. 2 legio + 2 praetorian + 2 imperian). Only oasis-type targets. Shorter default cadence (5–10 min) because animals spawn quickly.

### Special lists (per-village unless noted)

| Kind | Population source | Purpose |
|---|---|---|
| **Scout** | Auto: cross-extension import from inactiveOpenerV3 | Unscouted villages in our range |
| **Wall** | Auto: classifier infers from 1-unit-probe death | Confirmed or suspected walls |
| **Defended** | Auto: classifier from defender presence | Don't raid without prep |
| **FailedScout** | Auto: classifier from scout losses | Avoid re-scouting blindly |
| **Cranny** | Auto: classifier from 0-loot outcomes | Unraidable, low priority |
| **BigHit** | Auto: lootTotal ≥ threshold; + manual flag | High-value targets |
| **BeginnersProtection** (global) | Auto: send-error detection + manual | Parked until BP expires; auto-released by daily alarm |

Special lists are excluded from Rampage by default. All auto-tagging happens via the classifier after report parsing.

## Target Acquisition

### Path A — Manual paste
Textarea accepting one-per-line:
- `(12|-34)` / `12|-34` / `12,-34`
- `/karte.php?x=12&y=-34`
- `/position_details.php?x=12&y=-34`
- `/karte.php?d=<tileId>&...` (decode `d` param → coords)

`parsers.js` extracts `(x, y)` from any format. For each coord, compute distance from each village and add to all matching bucket lists.

### Path B — Cross-extension bridge
FarmListPro declares `externally_connectable` in `manifest.json` pinned to `inactiveOpenerV3` and `OasisCalc` extension IDs (configured in settings on first run). Those extensions add a "Send to FarmListPro" button that calls:
```js
chrome.runtime.sendMessage(farmListProId, { action: 'import', kind: 'inactive'|'oasis', coords: [...] })
```
FarmListPro receives → dedupes → routes into buckets. Inactives also auto-added to Scout list.

### Tribe / population / wall learning
When a target is first added, fetch map tile-details (`/api/v1/map/tile-details`) to capture tribe, population, and (if public) coords validity. Subsequent reports update `populationHistory` and `wallLevel`.

## Send Flow

### Per-list send
User clicks `Send list ▶` on a list:

1. Fetch sender village's current troop count (from `/dorf1.php` DOM).
2. Divide by list's troop template → determine **max sendable targets**.
3. Open that many Chrome tabs (or fewer if list is smaller) via `chrome.tabs.create({ url, active: false })`, spaced **1000ms apart**.
4. Send URL: `/build.php?gid=16&tt=2&eventType=4&x=X&y=Y` (rally point, raid type, prefilled coords).
5. `content-rallyfill.js` fills troop-count inputs from template; user clicks Send.
6. `content-senddetect.js` watches for:
   - Successful send → records `Raid` (pending) + `PendingRaid` for report scheduling
   - "Not enough troops" → marks raid cancelled, row flagged
   - "Beginner's protection until <date>" → extracts date, moves target to BP list, auto-releases on expiry
7. Targets that didn't fit troop budget stay in list — shown as "queued — insufficient troops" badge on next render.

### Rampage (mass-send)
Big button in top bar. One click:

1. Iterate all lists where `rampageEnabled === true` (distance + oasis by default).
2. For each list: skip if `now < list.nextEligibleAt` (cadence enforcement — **never violated**).
3. For each eligible list, run the per-list send flow (troop budget + stagger-open).
4. Global 1s stagger across all opened tabs regardless of which list they're from.
5. On each send, roll the next eligible time: `nextEligibleAt = now + rand(min, max) × 60s` using the list's cadence.
6. Status toast: `Rampage fired | Sent N lists, skipped M (cooldown), opened K tabs`.

Skipped lists show `next: Xm Ys` in sidebar.

## Wall Calculator

Modal in dashboard toolbar.

**Inputs:**
- Target (auto-filled if opened from a target row; or manual coords)
- Wall level (0–20)
- Target tribe (auto from `Target.tribe` or manual) → determines wall type
- Optional defender troops (free-form counts)
- Attacker unit type

**Computation** (in `lib/troop-data.js`):
- Wall defense multiplier: tribe-specific base × `1.03^level`
- Simplified combat formula (attacker power vs defender × wall bonus) → attacker loss ratio
- Output: minimum attacker count for full clear, expected losses

**Caveat shown in UI:** best-estimate, not exact — real combat includes morale, hero items, research bonuses.

## Report Scraping

### Scheduling
- On each successful send: `PendingRaid.fetchAt = now + distance / unitSpeed × 3600s + rand(2000, 8000)ms`.
- `chrome.alarms.create(raidId, { when: fetchAt })`.
- Speed from `lib/troop-data.js` keyed on unit type + tribe.

### Fetch
1. Alarm fires → fetch `/report` (reports list page).
2. Parse list for new reports since last seen (track `lastSeenReportId` in settings).
3. Match new reports to pending raids by `(sender village name, target coords, approximate timestamp)`.
4. For each match: fetch `/report?id=<N>`, parse, classify.
5. If no match, retry at 30s / 2min / 5min. After 3 failed retries → `outcome: "unknown"`.

### Parser (`lib/parsers.js`)
DOMParser on fetched HTML extracts:
- Report type from title ("scouts", "raids", "attacks")
- Attacker troop rows (sent, lost)
- Defender troop rows (present, lost)
- Looted resources (4 numbers)
- Carry capacity (for cranny detection)
- Target coords, name, population, tribe
- Wall level if scout report exposes buildings

### Classifier (`lib/classifier.js`)
```
Scout report:
  attacker.lost > 0   → failedScout
  attacker.lost = 0   → successfulScout (record wall, defenders, pop; clear scoutPending)

Raid report:
  attacker.lost > 0 AND defender.alive > 0   → defended
  attacker.lost > 0 AND defender.alive = 0 AND troopsSent.count === 1 AND priorScoutShowedNoUnits
                                             → wall (1-unit probe died)
  attacker.lost = 0 AND loot = 0             → cranny
  attacker.lost = 0 AND loot > 0             → hit
    if lootTotal ≥ bigHitThreshold           → +bigHit tag
  oasis list + small losses + loot           → animalsKilled (normal rainbow)
  else                                       → unknown
```

Classifier updates `Target.tags` and routes target in/out of special lists accordingly.

## Dashboard UI

Opens as full tab via `chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') })`.

```
┌──────────────────────────────────────────────────────────────────────┐
│ FarmList Pro  [RAMPAGE ⚡]  [Add target] [Wall calc] [Import]  ⚙    │
├──────────────┬────────────────────────────────────────────────────────┤
│ Global       │ VON — Distance 0-5  (12 targets)                       │
│ · BP 2       │ Last sent: 14m ago    next eligible: now   [Send ▶]    │
│              │ ────────────────────────────────────────────────────── │
│ ▼ von        │ Totals  24h +4,320/3,100  72h +12,400/8,900            │
│   · 0-5 12   │         7d  +45,210/32,100  All +128,500/94,200        │
│   · 5-10 8   │                                                        │
│   · Oasis 20 │ ┌────────────────────────────────────────────────────┐ │
│   · Scout 7  │ │Tgt     Dist Trp  LastRd Loot Prof Last5  Sparkline │ │
│   · Wall 2   │ │(22|18) 2.2  5pal 14m    206  180  ●●○●● ▃▅▂▇▃     │ │
│   · Def 4    │ │...                                                 │ │
│ ▼ donna ...  │ └────────────────────────────────────────────────────┘ │
└──────────────┴────────────────────────────────────────────────────────┘
```

- Coords are clickable → `/karte.php?x=X&y=Y` new tab
- Row checkboxes for partial sends
- Context menu per list (rename, edit template, toggle Rampage, delete)
- Context menu per target (edit override, flag bigHit, notes, remove, open map)
- Tags rendered as small pills next to target name

## Storage Archival

Two triggers compact oldest raids into per-target aggregates:

1. **Age-based:** raids older than 30 days collapsed daily by background alarm.
2. **Capacity-based:** monitor `chrome.storage.local.getBytesInUse()`; when usage crosses ~80% of quota, compact oldest raids until below ~60%.

**Compaction:** raw `Raid` entries → merged into `Target.aggregate` (totals only; individual history dropped). Sparklines use the last N raw raids; older data appears only in all-time totals.

## Settings Page

- Edit distance buckets per village (CRUD ranges)
- Edit troop templates per bucket (single or rainbow)
- Mark villages as scouter
- Edit per-kind cadences (`distance.min/max`, `oasis.min/max`)
- Thresholds: `bigHitThreshold`, `crannyRatioThreshold`
- Cross-extension bridge IDs (paste extension IDs for inactiveOpenerV3 and OasisCalc)
- Report-fetch jitter range
- Storage usage bar + manual "Compact now" button
- Rampage options: include oasis lists (on/off), confirm-before-fire (on/off)

## Detectability Posture

The user has chosen to run **silent report fetches** as the primary detectability experiment. Guardrails implemented:

- **Jitter only** on fetch timing (2–8s after expected hit).
- No active polling of unrelated pages.
- No silent raid-sending (sends are user-initiated via rally-point tab clicks).
- All other fetches (troop count, tile-details) happen only at user-triggered moments.

This is the lightest detection surface compatible with the user's feature goals. If report-fetch ever correlates with bans, the fallback is to surface a "reports ready" notification instead of fetching silently.

## Scope / Non-goals for v1

**In scope:**
- All list kinds above
- Silent report fetch + classifier
- Dashboard with totals, history, sparklines
- Rampage with cadence enforcement
- Wall calculator
- Cross-extension bridge (basic import)

**Out of scope (v2):**
- Rich charts beyond sparklines
- Multi-server support (one server at a time in v1)
- Auto-send (user always clicks the Send button)
- Hero item / gear effects in wall calc
- Report-based defender-troop memory (beyond last-seen snapshot)

## Open items for implementation

- Verify `/api/v1/map/tile-details` payload shape for BP + tribe fields (live check during build)
- Verify rally-point send URL parameters current for this server version
- Verify report-list DOM selectors (existing extension `reportOpener` may already have these)
- Confirm cross-extension IDs can be pinned via `externally_connectable` without runtime config (fallback: user pastes IDs in settings)
