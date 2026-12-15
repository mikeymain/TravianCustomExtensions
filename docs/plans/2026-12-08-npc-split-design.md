# TravianQoL: NPC split (design)

Date: 2026-12-08. Feature id: `npc-split`. Group: Resources.

## Goal

When the NPC merchant dialog is open, pick a target (unit, building level,
custom cost, or a mix of units) and fill the four "desired" boxes so the
warehouse sum buys as many whole targets as possible. The player still clicks
the game's own exchange button. Nothing is submitted by the extension.

## Dialog facts (from the live page)

- Root: `#npc`. Current stock cells: `#npc td.all` (sum = pool).
- Desired inputs: `input[name="desired0".."desired3"]` (wood, clay, iron, crop).
- Game shows "Sum" and "Rest"; Rest is recomputed on `input` events.
- The automerchant extension adds lock buttons next to each input. The panel
  must not move or remove them.

## Targets

1. Units of every tribe (Romans, Teutons, Gauls, Egyptians, Huns, Spartans),
   10 per tribe incl. settler and chief. Own tribe preselected when detectable
   from unit images on the page (`img.unit.uN`), else last used.
2. Buildings: every building gid with a level picker. Cost per level =
   round5(base * k^(L-1)) (kirilloid T4 data).
3. Custom: four number boxes (ratio or absolute cost).
4. Mix: a list of unit rows with counts; combined cost = sum of count * cost.

## Leftover modes (picked per fill)

- `ratio`: leftover spread in the target's cost ratio (default).
- `keep`: leftover spread in the current stock ratio.
- `wood|clay|iron|crop`: leftover goes entirely to that resource.

## Math (core.js, pure)

```
count    = floor(pool / sum(cost))           // whole targets
base[i]  = count * cost[i]
leftover = pool - sum(base)
fill     = base + distribute(leftover, mode)  // integers, sum(fill) == pool
```

Integer rounding: floor each share, give the remainder units to the largest
fractional parts so `sum(fill) == pool` exactly. If `count == 0`, fill still
follows the mode (ratio mode = target ratio over the whole pool).

## Files

- `features/npc-split/data.js`: `TravianQoLNpcData` = `{ UNITS, BUILDINGS, TRIBES }`.
- `features/npc-split/core.js`: `TravianQoLNpcSplit` =
  `{ split(pool, cost, mode, current), mixCost(items), buildingCost(gid, level), unitCost(tribe, index) }`.
- `features/npc-split/index.js`: panel injection, Fill button, registration.
- Wiring: `manifest.json` js list, `options/options.html` scripts,
  `options/options.js` Resources group, README section, version bump.
- Tests: `tests/travianqol-npc-split.test.cjs` (core + data spot checks),
  DOM test with linkedom/jsdom for the panel fill.

## UI

One compact row block under the dialog table: target type select, target
select (or level / custom boxes / mix rows), leftover select, readout
`N × <name>` and leftover amount, and a Fill button. Labels only, no
explanatory copy.

## Compliance

- Writes input values with the native setter and dispatches a plain `input`
  event so the game's own Sum/Rest update. No clicks on game controls, no
  network calls, no auto-submit.
- No extension class/id on page elements beyond the panel root; panel removed
  on destroy. Must pass the anti-detection audit before shipping.

## Out of scope

Hero resources, gold cost display, saving presets.
