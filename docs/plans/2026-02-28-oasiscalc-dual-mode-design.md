# Oasis Hunter — Dual Mode & UI Rework Design
**Date:** 2026-02-28
**Status:** Approved

---

## Goal

1. Add a **Troops tab** (dual mode) so players can calculate oasis farming profitability using actual troops instead of the hero.
2. **Improve the oasis scoring system** with a better HP penalty formula and letter grades.
3. **Rework the UI** into a modern dark-themed tabbed panel consistent with the rest of the extensions, using clean CSS classes instead of inline styles.

---

## Scope

- Files changed: `oasiscalc/oasis_finder.js`, `oasiscalc/oasis_finder.css`
- Scan engine (`startScan`, `processBlock`, `analyzeTiles`, `fetchMapData`) — **untouched**
- Dual mode is a rendering concern only: same `resultsMap` data, different math applied per tab

---

## Panel Structure

**Width:** 300px (up from 250px to fit unit grid)

```
┌─────────────────────────────────┐
│  🏹 OASIS HUNTER          [−]  │  ← header with collapse toggle
├─────────────────────────────────┤
│  SCAN CONTROLS (shared)         │  village select, coords, radius, scan mode
├─────────────────────────────────┤
│ [  HERO  ] [  TROOPS  ]         │  dark tabs, green underline on active
├─────────────────────────────────┤
│  TAB CONTENT                    │
├─────────────────────────────────┤
│  [Start] [Stop]  [Clear][View]  │
│  Status: Progress 34/120 (28%)  │
├─────────────────────────────────┤
│  RESULTS LIST (top 20 entries)  │
└─────────────────────────────────┘
```

---

## Tab 1 — Hero (existing functionality, UI cleaned up)

**Inputs:** Offense, Dmg Reduction, Health%, Speed, TS Level, Auto-Fetch button.

**Scoring improvement:**

Old: `score = (res + xp×10) / (minutes × (1 + (hpLoss/40)^1.5))`

New: `score = res / (minutes × (1 + (hpLoss/100)²))`

- Gentler penalty for small HP losses (< 20%), steep cliff above 50%
- XP removed from score (separate display metric only)
- Letter grade per result: S/A/B/C based on score percentile within current result set

**Result row format:**
```
#1  4,200 res  ⚡ 38/min  [S]
    📏 12.3  ⏳ 6.4m  💔 -8%  🎓 14xp     [Go]
```

Default sort: Net RPM.

---

## Tab 2 — Troops (new)

### Tribe Detection

Adapted from automerchant's `TribeDetector` — same 4-strategy cascade:
1. `window.Travian.Game.tribe` global
2. Inline script pattern matching
3. Unit CSS class counting (`u1x` = Romans, `u2x` = Teutons, `u3x` = Gauls)
4. Profile sidebar element text

If tribe cannot be detected, show a warning banner ("Visit your profile page first").

### Unit Grid

2-column grid of offensive units only. Scouts, siege, senators, settlers excluded.
Each cell: unit name + number input (default 0). Cells with count > 0 get green border highlight.

### Troop Data (`TROOP_DATA` constant)

Each unit needs: `atk` (attack), `spd` (squares/hour on plain), `carry` (capacity), `cost` (array [L,C,I,Cr]).

**Romans** (offensive units):
| Unit | atk | spd | carry | cost total |
|---|---|---|---|---|
| Legionnaire | 40 | 6 | 50 | 400 |
| Imperian | 70 | 7 | 50 | 600 |
| Equites Imperatoris | 120 | 14 | 100 | 1,410 |
| Equites Caesaris | 180 | 10 | 70 | 2,170 |

**Teutons** (offensive units):
| Unit | atk | spd | carry | cost total |
|---|---|---|---|---|
| Clubswinger | 40 | 5 | 60 | 250 |
| Axeman | 60 | 6 | 50 | 490 |
| Paladin | 55 | 10 | 110 | 1,005 |
| Teutonic Knight | 150 | 9 | 80 | 1,525 |

**Gauls** (offensive units):
| Unit | atk | spd | carry | cost total |
|---|---|---|---|---|
| Swordsman | 65 | 6 | 45 | 535 |
| Theutates Thunder | 100 | 19 | 75 | 1,090 |
| Druidrider | 45 | 16 | 35 | 1,090 |
| Haeduan | 140 | 13 | 65 | 1,965 |

### Combat Math (`calculateTroopMetrics()`)

```
totalAtk       = Σ (unit.atk × count)
oasisDef       = Σ (animal.def × animal.count) + OASIS_BASE_DEF
stronger       = totalAtk > oasisDef
ratio          = stronger ? oasisDef/totalAtk : totalAtk/oasisDef
L              = ratio ^ 1.5
NKP            = stronger ? 1/(1+L) : L/(1+L)        // fraction of animals killed
troopLossFrac  = stronger ? L/(1+L) : 1/(1+L)        // fraction of troops lost

oasisRes       = Σ (animal.count × NKP × animal.res)
troopLossRes   = Σ (unit.count × troopLossFrac × unitTotalCost)
netRes         = oasisRes − troopLossRes

marchSpeed     = min(spd of all units with count > 0)
roundTripMin   = 2 × (dist / marchSpeed) × 60
rpm            = netRes / roundTripMin
```

If `totalAtk === 0`, skip (no troops selected).

**Result row format:**
```
#1  +3,800 net  ⚡ 29/min  [A]
    📏 12.3  ⏳ 8.1m  💀 -420 res         [Go]
```

Net value: green if positive, red if negative. Rows where `netRes < 0` are shown last (sorted to bottom) regardless of sort mode.

---

## Dark Theme Design Language

**Panel:**
- Background: `rgba(16, 16, 16, 0.97)`, border: `1px solid #333`, border-radius: `10px`
- Box shadow: `0 8px 24px rgba(0,0,0,0.8)`, backdrop-filter: `blur(4px)`

**Tabs:**
- Tab bar: `background: #111`, border-bottom: `1px solid #333`
- Tab button: `color: #666`, `font-size: 11px`, uppercase, `letter-spacing: 0.5px`
- Active tab: `color: #4ade80`, `border-bottom: 2px solid #4ade80`

**Inputs / Selects:**
- Background: `#1e1e1e`, border: `1px solid #3a3a3a`, color: `#e0e0e0`
- Focus: `border-color: #4ade80`, `outline: none`

**Section headers:**
- Color: `#4ade80`, uppercase, `letter-spacing: 0.5px`, `font-size: 10px`

**Buttons:**
- Primary (Start): `background: #4ade80`, `color: #000`, `font-weight: bold`
- Danger (Stop): `background: #ef4444`, `color: #fff`
- Neutral: `background: #2a2a2a`, `color: #aaa`

**Result row grades (left border color):**
- S: `#4ade80` (green)
- A: `#a3e635` (lime)
- B: `#facc15` (yellow)
- C: `#fb923c` (orange)

**Debug textarea:** Hidden by default. Toggled by a small `[dbg]` text button in the footer.

---

## Settings Persistence

`saveSettings()` / `loadSettings()` extended to persist:
- Active tab (`oh-active-tab`)
- All troop counts per unit (`oh-troop-<unitId>`)

---

## Code Change Summary

| Function / Area | Change |
|---|---|
| `createUI()` | Full rewrite: tab structure, shared scan controls above tabs |
| `oasis_finder.css` | Full rewrite: all inline styles → named classes |
| `calculateMetrics()` | New HP penalty formula; add letter grade output |
| New `calculateTroopMetrics()` | Troop combat math as described above |
| New `TROOP_DATA` constant | atk/spd/carry/cost for Romans/Teutons/Gauls |
| New `detectTribe()` | Inlined tribe detection (adapted from automerchant) |
| New `renderHeroTab()` | Extracted from existing `renderResults()` |
| New `renderTroopTab()` | Unit grid builder + troop result rows |
| `saveSettings()` / `loadSettings()` | Add tab state + troop counts |
| Scan engine | No changes |
