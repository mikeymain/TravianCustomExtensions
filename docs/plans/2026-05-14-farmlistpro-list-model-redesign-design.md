# FarmListPro — List Model Redesign

**Date:** 2026-05-14
**Status:** Approved

## Goal

Two changes to FarmListPro's list model:

1. **Split inf/cav into separate lists.** Replace the "split list" model (one
   distance/oasis list holding both an infantry and a cavalry troop-template
   branch) with separate single-branch lists — one Inf, one Cav. Auto-migrate
   existing split lists into two lists each, keeping the same targets.
2. **On-demand, hidden range buckets.** Distance buckets become `0-7`, `7-15`,
   then `+5` increments with no ceiling — generated as needed. A range/oasis
   list is hidden in the sidebar until a target falls inside it.

## Decisions (forks resolved)

- **A1** — `list.branch` field + template stored on the list (`list.template`).
  Deletes the split-template layer (`isSplitList`, `readBranch`, `writeBranch`,
  the `{infantry,cavalry}` slot shape, threaded `branch` params). Unifies with
  global lists, which already store templates on the list object.
- **B1** — drop `village.distanceBuckets`; bucket boundaries become a pure
  formula. Lists created lazily when a target first routes into a bucket.
- **C1** — render-time visibility filter in the sidebar; lists with zero
  targets are not rendered. No list create/delete churn.

## Section 1 — Data model

**List object**
- `branch: 'infantry' | 'cavalry' | null` — set for distance/oasis lists;
  `null` for all other kinds.
- `template` — the list's single troop template (`{unitType,count}` or
  `{units:[...]}`) or `null`. Replaces the per-village
  `troopTemplates[bucketId|kind]` slot. Global lists keep their existing
  per-village `troopTemplates` map unchanged.
- `troopOverrides[targetId]` — a flat template or `SKIP_TEMPLATE` (no longer a
  `{infantry,cavalry}` slot).
- `id` scheme: `list-<villageId>-distance-<bucketId>-<branch>`,
  `list-<villageId>-oasis-<branch>`.

**Village object**
- `distanceBuckets` removed (now a formula).
- `troopTemplates` removed (templates live on lists after migration).

**Deleted machinery**
- `lib/troop-template.js`: `isSplitList`, `readBranch`, `writeBranch`,
  `SPLIT_LIST_KINDS`. `BRANCHES`, `branchLabel`, `SKIP_TEMPLATE`,
  `isSkipTemplate` survive — moved into a small `lib/branch.js` (or `storage.js`).

**Raids / pendingRaids / reports**
- `branch` field stays on raids/pendingRaids (report-matching fix relies on it).
- `listId` now points at a single-branch list.

## Section 2 — Migration

`migrateSplitListsToBranches(state)`, run once on dashboard load alongside the
existing `migrate*` calls. Guarded by `state.meta.schemaVersion` (`1` → `3`).

Per existing distance/oasis list `L`:
1. Create `L-inf` and `L-cav` (same `villageId`, `kind`, `bucketId`, cadence /
   rampage settings; `branch` set; `name` unchanged).
2. Copy `targetIds` and `disabledTargetIds` to **both** new lists.
3. Old template slot `village.troopTemplates[bucketId|kind]` (`{infantry,
   cavalry}`): `infantry` → `L-inf.template`, `cavalry` → `L-cav.template`.
4. Split `L.troopOverrides`: each `{infantry,cavalry}` per-target slot →
   `L-inf.troopOverrides[tid]` / `L-cav.troopOverrides[tid]`, preserving
   `SKIP_TEMPLATE`.
5. Delete `L`.

Re-point history: every `raid` / `pendingRaid` / `report` with `listId === L.id`
→ `L-inf.id` or `L-cav.id` by its `branch`; branchless records → `L-inf.id`.

Re-bucketing: old buckets (`0-5,5-10,…`) differ from new (`0-7,7-15,…`).
After the split, re-route every target through the new bucket formula, moving
`targetIds` into the correct (lazily-created) branch lists and dropping them
from wrong-bucket lists.

Cleanup: delete `village.distanceBuckets` and `village.troopTemplates` from
every village. Idempotent — second run is a no-op.

## Section 3 — Range bucketing & lazy list creation

`bucketForDistance(d)` in `lib/distance.js`:
```
d < 7   → { id: 'b-0-7',   min: 0,  max: 7  }
d < 15  → { id: 'b-7-15',  min: 7,  max: 15 }
else    → lo = 15 + floor((d-15)/5)*5
          { id: `b-${lo}-${lo+5}`, min: lo, max: lo+5 }
```
No ceiling. `routeTarget` uses this instead of `bucketFor(d, distanceBuckets)`.
Scouter villages keep `bucketId: '__scouter__'`.

`ensureBranchList(state, { villageId, kind, bucketId, branch })` — computes the
deterministic id, returns the existing list or builds one via `makeList`
(branch, derived `name`, cadence/rampage defaults) and inserts it.

Routing path (`addTargetsFlow` in `dashboard.js`): for each target + sender
village, compute `bucketId` from the formula, `ensureBranchList` for both
branches, push the target into both. Oasis targets: same with `kind:'oasis'`,
no `bucketId`. This is the only place distance/oasis lists are created.

`seedVillageLists` no longer pre-creates distance/oasis lists — a new village
starts with none. `ensureGlobalLists` unchanged.

## Section 4 — Sidebar & visibility

Two branch sub-groups under each village header:
```
▾ Village (x|y)
   ▾ Infantry
       0-7        (3)
       7-15       (12)
       Oasis      (5)
   ▾ Cavalry
       7-15       (12)
       20-25      (4)
```
- `renderSidebar` groups a village's lists by `branch`; renders an Infantry
  sub-group then a Cavalry sub-group, lists sorted by `listOrder`.
- Visibility: a list row renders only if `targetIds.length > 0`; a branch
  sub-group renders only if it has ≥1 visible list.
- Branch sub-groups collapsible, reusing `loadCollapsed`/`saveCollapsed`,
  keyed `${villageId}:infantry` etc.
- Global lists section and Reports pseudo-entry unchanged.
- `listOrder`: distance bucket sort parses `min` from `bucketId`.

## Section 5 — Send pipeline & UI cleanup

**`send-list.js`** — drop the `branch` param and `isSplitList` recursion from
`sendList` / `sendTarget`; send `list.template`. `resolveTemplate` uses flat
overrides. `recordRaid` still stamps `branch: list.branch`. `defaultTemplateFor`
reads `list.template` (village) / `list.troopTemplates[villageId]` (global).

**`lists-view.js`** — remove the `split`/`branches` loop (one Troops button,
one `openEditTemplateModal` saving to `list.template`). Revert the per-branch
columns built earlier this session: `renderLastSentCell` / `renderLootCell` /
`renderProfitCell` collapse to single-value. `aggregateRaidsFor` drops the
`*Inf`/`*Cav` accumulators; keeps the `lastHitRid` recency fix and
`formatProfitWindowsValues`. Drop `lastHitInf`/`lastHitCav` sort options. One
"Send list" button; one ▶ per row.

**`edit-template.js`** — drop `branch` param, `isSplitList`, `readBranch`, title
suffix. `readExisting` returns `list.template` / global map; save writes
`list.template`.

**`bulk-actions.js` / `background.js`** — replace `list.bucketId || list.kind`
template-key lookups with `list.template`.

Untouched from this session: extra send tab (`maxByTroops + 1`),
`backfillPendingRaid` troop-count matching.

## Section 6 — Testing

Unit tests (`test/`, pure functions):
- `bucketForDistance` — boundaries `0, 6.9, 7, 14.9, 15, 19.9, 20, 47, 200`.
- `migrateSplitListsToBranches` — fixture with split distance + oasis lists,
  templates, per-target overrides (incl. `SKIP_TEMPLATE`), raids/reports with
  branches. Assert two branch lists created, old deleted, templates/overrides
  routed by branch, `targetIds`/`disabledTargetIds` copied to both, history
  re-pointed, branchless raid → inf, village fields stripped, `schemaVersion`
  bumped, idempotent on second run.
- Re-bucketing: target from old `5-10` lands in new `7-15`.
- `ensureBranchList` — creates once, returns existing, deterministic id.

Manual / live (Playwright, `travian-playwright-debug` skill):
- Pre-migration storage → migration runs once, Inf/Cav groups shown, empty
  buckets hidden.
- Add target → correct bucket list appears under both branch groups.
- Edit template + send → rally tabs open with branch's troops; raid recorded
  against the single-branch list.
- Reports view + profit columns render single-value per list.

Regression watch: global lists unaffected; report-matching fix and
extra-send-tab behavior intact.
