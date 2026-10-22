# Single-Player Travian-Style Clone — Agent Build Guide

Goal: a single-player, browser-based strategy game whose **mechanics, screen layout, navigation, and interaction flow** match Travian Legends 1:1, played against an AI world with accelerated time. Multiplayer is out of scope; nothing here should block it later, but do not design for it.

---

## 0. Ground rules (every agent reads this first)

The "Pokémon-style" fan remakes that go viral survive by copying *behavior*, not *files*. Follow the same line:

| Allowed (copy 1:1) | Not allowed |
|---|---|
| Game rules, formulas, numbers, timers, unit/building stats (facts) | Downloading, extracting, or tracing Travian images, sprites, icons, fonts, sounds |
| Screen layout, element positions, sizes, navigation structure, which info appears where | Copying Travian's HTML, CSS, JS bundles, or API payloads into the repo |
| Interaction flow (click building → dialog → upgrade → queue) | Copying in-game text verbatim (quest text, descriptions, tooltips) |
| Generic names (Barracks, Granary, Clay Pit, Legionnaire-type roles) | "Travian" name/logo anywhere in the product, repo name, or UI |

Practical consequences:
- **Art is redrawn originally** (WS11) in a similar medieval/Roman style, matching dimensions so it drops into the same slots. Until then, use labeled placeholders.
- **Reference material** (screenshots of the live game) stays in a private, git-ignored `reference/` folder. Never commit or publish it.
- **No automated scraping** of the live game. Reference capture is manual observation from the user's own account. Numeric data comes from public community calculators/wikis and in-game observation, cited in each data file.
- Product working name: `Legion Realms` (placeholder; change freely, just not "Travian").

### 0.1 Local reference repos (already downloaded)

| Source | Path | What it is | How agents use it |
|---|---|---|---|
| **TravianZ** | `G:/coding/reference/TravianZ` | Open-source PHP Travian clone (Shadowss/TravianZ), **GPL-3.0** | Primary mechanics reference. Logic may be **ported** to TS because this project is licensed GPL-3.0 (see below). |
| **TravianBotSharp** | `G:/coding/reference/TravianBotSharp` | C# bot for the official game (vinaghost), **no license file = all rights reserved** | Read-only. Its `MainCore/Parsers` and `Tasks` show which pages exist, what each page displays, and the navigation flow → input for WS0's UI inventory. Do not copy code. |
| Official client bundle | `G:/coding/rea-travian-map/bundle` (+ `analysis.json`) | Travian's own minified JS (`main.js`, `vendor.js`, `crypt.js`) | **Excluded.** Proprietary code; agents do not read, port, or reuse it. |
| MITM capture script | `G:/coding/reference/travian-mitm.ps1` | Proxy setup for inspecting live traffic | **Excluded** as a data source. No captured payloads in the repo. |

**Licensing decision:** release `legion-realms` under **GPL-3.0** and keep TravianZ's copyright notice in `docs/THIRD_PARTY.md`. This makes porting TravianZ logic legitimate. Still excluded from TravianZ: `img/`, `gpack/`, `*.css`, and `GameEngine/Lang/*` texts — these are largely original Travian graphics/text, not GPL-clean.

**TravianZ → workstream map**

| TravianZ file(s) | Feeds | Notes |
|---|---|---|
| `GameEngine/Data/buidata.php`, `resdata.php`, `cp.php` | WS2 buildings, WS1 production, WS7 culture points | Convert to `data/*.json` with a script; record `source: "TravianZ <commit>"`. |
| `GameEngine/Data/unitdata.php`, `Technology.php`, `Units.php` | WS3 units, research, smithy | Only Romans/Teutons/Gauls/Natars/Nature. Egyptians, Huns, Spartans, Vikings must come from other sources. |
| `GameEngine/Battle.php`, `warsim.php` | WS4 combat + simulator | Port the resolver, then verify against Legends parity vectors; T3.6 and Legends differ. |
| `GameEngine/Automation.php`, `cron.php`, `GameEngine/Automation/` | WS1 event processing | Reference for what events exist and their order; our design uses an event queue, not cron polling. |
| `GameEngine/Village.php`, `Building.php` | WS1, WS2 | Build queue rules, demolition, storage caps. |
| `GameEngine/Market.php` | WS8 | Merchant capacity/speed, offers, routes. |
| `GameEngine/HeroAdventure.php`, `HeroItems.php`, `HeroAuction.php`, `HeroBattleBonus.php`, `Data/hero_*.php` | WS6 | Older hero model; adapt to Legends attributes. |
| `GameEngine/Artifacts.php`, `Data/ww_tribe.php` | WS9 endgame | Artifacts, Natars, Wonder of the World. |
| `GameEngine/Generator.php` | WS5 | World and tile generation. |
| `GameEngine/QuestConfig.php` | WS12 | Quest *structure* only; write original quest text. |
| `GameEngine/Ranking.php`, `Message.php` | WS12 | Statistics and reports logic. |
| `dorf1.php`, `dorf2.php`, `karte.php`, `build.php`, `berichte.php`, `nachrichten.php`, `statistiken.php`, `a2b.php`, `Templates/` | WS0, WS10 | Page list and per-page data needs (T3.6 layout; Legends layout comes from WS0 screenshots). |

**Data precedence** when sources disagree: (1) in-game observation on Legends, (2) public Legends calculators/wikis, (3) TravianZ. Mark lower-precedence values `verified: false`.

---

## 1. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Shared types between engine, data, UI |
| UI | React 18 + Vite | Fast iteration, component-per-UI-element |
| Styling | CSS Modules + design tokens | Pixel-matching layout without global leaks |
| Engine | Pure TS, no DOM, no React | Unit-testable, deterministic |
| Storage | IndexedDB (via `idb`) | Large save files, autosave |
| Tests | Vitest (engine), Playwright (UI) | Formula parity + screen regression |
| RNG | Seeded PRNG (e.g. mulberry32) | Reproducible worlds and battles |

No backend. Everything runs in the browser.

---

## 2. Architecture

```
            ┌──────────── UI (React) ────────────┐
            │ pages / dialogs / widgets          │
            └───────▲─────────────────┬──────────┘
                    │ selectors       │ commands
            ┌───────┴─────────────────▼──────────┐
            │ Engine                             │
            │  clock → event queue → handlers    │
            │  state (plain JSON) + RNG          │
            └───────▲─────────────────┬──────────┘
                    │ static tables   │ snapshots
            ┌───────┴───────┐   ┌─────▼──────────┐
            │ data/*.json   │   │ save (IndexedDB)│
            └───────────────┘   └────────────────┘
                    ▲
            ┌───────┴────────┐
            │ AI players     │  issue the same commands as the human
            └────────────────┘
```

Key decisions:
1. **Event-driven simulation, not per-second ticks.** Every timed thing (build done, troops arrive, training batch done, merchant returns) is an event with a timestamp in a priority queue. Resources are computed lazily: `amount(t) = min(cap, amount(t0) + rate * (t - t0))`, re-anchored whenever rate or cap changes.
2. **Game time ≠ real time.** `gameNow = gameStart + (realNow - realStart) * speed`. Speed is a world setting (1x, 3x, 10x, plus a dev "skip to next event"). Offline progress is processed on load by draining the queue up to `gameNow`.
3. **Commands are the only way to mutate state.** `build`, `demolish`, `train`, `research`, `sendTroops`, `sendMerchants`, `heroAction`, etc. Each validates, deducts costs, and schedules events. The AI uses the same commands.
4. **State is plain serializable JSON.** Save = `JSON.stringify(state)`. Include a `schemaVersion` and migrations.
5. **Data tables are separate from code.** All stats live in `data/`. Formulas live in `engine/formulas/`. No magic numbers in UI.

---

## 3. Repository layout

```
legion-realms/
  AGENTS.md                 ← points to this guide
  docs/
    GUIDE.md                ← this file
    ui-inventory.md         ← WS0 output
    formulas.md             ← WS1–WS7 sources + formulas
  reference/                ← git-ignored screenshots (private)
  data/
    buildings.json  units/<tribe>.json  fields.json  oases.json
    hero-items.json  adventures.json  quests.json  world-presets.json
  src/
    engine/
      clock.ts  queue.ts  state.ts  commands/  handlers/  formulas/
      ai/  worldgen/  save/
    ui/
      shell/      ← header, resource bar, sidebars, footer
      pages/      ← one folder per screen
      dialogs/    ← building, troop send, report detail…
      widgets/    ← timers, progress bars, cost rows, tooltips
      tokens.css
    assets/       ← original art only
  tests/
    engine/  parity/  e2e/  visual/
```

---

## 4. Workstreams (assign one agent per workstream)

Each workstream lists **inputs → outputs → done when**. Respect dependencies; parallelize everything else.

### WS0 — Reference capture & UI inventory *(start first, blocks UI work)*
- **Do:** From the user's own account, screenshot every screen and dialog at 1920×1080 and at mobile width into `reference/`. Produce `docs/ui-inventory.md`: one entry per screen/dialog/widget with region boxes (x, y, w, h), what data it shows, every clickable element and where it goes, hover/tooltip behavior, timers, empty/error states.
- **Screens to cover (minimum):** login/tribe select, resource fields view, village center view, map (normal + zoomed + tile detail), every building's dialog (including tabs like Rally Point overview/send/simulator/farm list), hero (attributes, inventory, adventures, auction), reports (list + each report type), messages, statistics/rankings, village overview tables, task/quest panel, settings, game-over/Wonder screen.
- **Done when:** every page in §5 has an inventory entry, and other agents can build a screen without opening the live game.

### WS1 — Engine core
- Clock, event queue, command dispatcher, state model, seeded RNG, save/load with migrations, offline catch-up.
- Resources: 4 types + crop, per-village production, warehouse/granary caps, overflow, crop consumption by population and troops, starvation (troops die when crop < 0 and granary empty).
- **Done when:** a village with fixed production advances correctly across 30 simulated days in < 1 s; save→load→continue gives identical state.

### WS2 — Buildings
- All buildings: resource fields, storage, military, economy, infrastructure, tribe-specific ones (e.g. tribe walls, Trapper, Brewery, Horse Drinking Trough, Command Center, Water Ditch, etc.), Wonder of the World.
- Per level: cost, build time, population, culture points, effect. Cost/time follow `base × k^(level−1)` rounded per the game's rules; Main Building reduces build time; prerequisites; max levels; capital vs non-capital limits; field layouts (4-4-4-6, 3-3-3-9, 1-1-1-15, etc.).
- Build queue: base slots, tribe bonus (Romans: field + center simultaneously), demolition, "finish now" as a free single-player cheat toggle.
- **Done when:** `data/buildings.json` matches the source calculator for every building at every level (parity test), and all prerequisite gates work.

### WS3 — Tribes & units
- All Legends tribes plus Natars and Nature (animals).
- Per unit: attack, inf def, cav def, speed, carry, upkeep, cost, train time, building, research prerequisites.
- Academy research, Smithy upgrades (attack/defense levels), training queues in Barracks/Stable/Workshop (+ Great versions), trap mechanics.
- **Done when:** unit tables pass parity; training batches complete on schedule with building-level speed-ups.

### WS4 — Combat
- Battle resolver: attack vs. weighted infantry/cavalry defense, wall bonus per tribe, base village defense, morale/population bonus, smithy levels, hero bonuses, artifacts.
- Loss formula with the army-size exponent, raids vs. normal attacks, scouting, rams vs. wall, catapults vs. buildings (targets, random targets), chiefs/loyalty, traps, oasis animal fights.
- Combat simulator page (Rally Point tab) uses the same resolver.
- **Done when:** ≥ 200 test vectors from a public simulator match within ±1 unit lost and identical building damage.

### WS5 — World & map
- World size (e.g. 401×401 with coordinates −200..200, wrap-around), tile types, field-layout distribution, oases (types and bonuses), Natar/WW villages, quadrant layout.
- Travel time: distance, unit speed, Tournament Square bonus beyond 20 fields, hero items.
- Map page: drag/scroll, zoom levels, tile tooltip, tile detail dialog, mini-map, coordinate jump, favorites.
- **Done when:** world generation is deterministic from a seed and the map renders 60 fps while panning.

### WS6 — Hero
- Creation, attributes and point allocation, XP/levels, health/regeneration, death/revive costs, resource-production mode, adventures (generation, difficulty, rewards), inventory/equipment slots, consumables, oasis annexation, hero mansion.
- Auction house becomes an NPC shop in single player (silver economy kept).
- **Done when:** hero flow from adventure → loot → equip → stat change works end-to-end.

### WS7 — Expansion
- Culture points (per-building CP, celebrations in Town Hall), slots from Residence/Palace levels, settlers, founding villages, chiefs and loyalty conquest, capital rules.
- **Done when:** player can grow from 1 to 5 villages purely by game rules.

### WS8 — Economy & trade
- Marketplace (offers to AI players, merchant capacity/speed by tribe, Trade Office), trade routes, NPC exchange.
- Gold and Plus/"premium" features: in single player, make them free toggles in Settings (production bonus, extra queue slot, farm lists, overview). Keep UI positions identical.
- **Done when:** merchants move with correct timing and capacity; trade routes repeat.

### WS9 — AI world
- Bot archetypes: farmer (raids weak targets), turtle (defense), builder, aggressive attacker, alliance-like clusters.
- AI difficulty presets; AI plays via the same commands with action budgets so it does not out-click the player.
- Natars, artifacts release, building plans, Wonder of the World endgame and win/lose conditions.
- **Done when:** a 100-bot world runs 30 game days headless with no exceptions and plausible stats rankings.

### WS10 — UI shell & screens *(depends on WS0)*
- Global shell: top navigation, resource bar with production tooltips and fill timers, village list sidebar, hero portrait/status, build-queue panel, troop movements panel, reports/messages counters, server time.
- Then each page in §5, built against `docs/ui-inventory.md`. One component per inventory entry, named the same.
- Interaction parity: same click targets, same tabs, same hotkeys, same timer formats (`h:mm:ss`), same number formatting.
- **Done when:** visual regression (Playwright screenshots) matches the inventory's region boxes within a few pixels at both breakpoints.

### WS11 — Original art & audio
- Asset list generated from the inventory: field/building sprites per level band, village center slots, map tiles, unit icons per tribe, resource icons, hero portraits and items, UI chrome (frames, buttons, tabs).
- Same dimensions as the slots they replace; original drawings only. Style guide in `docs/art-style.md`.
- **Done when:** zero placeholders remain and no asset is derived from Travian files.

### WS12 — Reports, messages, quests, statistics
- Report types (attack, defense, raid, scouting, trade, adventure, reinforcement), filters, archive, unread counts.
- Messages from AI (alliance-style chatter, threats, trade requests) — templated, original text.
- Tutorial/task system with original wording; statistics/rankings (population, attack, defense, hero) fed by the AI world.
- **Done when:** every engine event that produces a report renders correctly.

### WS13 — Dev tools & QA
- Debug panel: jump time, add resources, finish all, spawn attack, inspect queue.
- CI: lint, type-check, engine unit tests, parity suites, Playwright e2e, visual regression.
- **Done when:** CI is green and blocks merges on parity regressions.

---

## 5. Screen checklist (for WS0/WS10)

- [ ] Tribe & world setup  - [ ] Resource fields  - [ ] Village center
- [ ] Map + tile detail  - [ ] Each building dialog (~40)  - [ ] Rally Point tabs
- [ ] Hero (all tabs)  - [ ] Adventures  - [ ] Shop (auction replacement)
- [ ] Reports list + detail  - [ ] Messages  - [ ] Statistics
- [ ] Village overview tables  - [ ] Tasks/quests  - [ ] Settings  - [ ] Endgame

---

## 6. Milestones

| # | Milestone | Workstreams | Playable result |
|---|---|---|---|
| M0 | Skeleton | WS1, WS13, WS0 started | Clock, save/load, debug panel |
| M1 | One village | WS2, WS10 (fields + center + shell) | Build and grow a village |
| M2 | Army | WS3, WS4, WS5 (basic map) | Train troops, attack AI dummies/oases |
| M3 | Living world | WS9 basic, WS12 | Bots grow, raid you, reports arrive |
| M4 | Hero & expansion | WS6, WS7, WS8 | Full early/mid game |
| M5 | Endgame | WS9 full (Natars, artifacts, WW) | Complete game to victory |
| M6 | Polish | WS11, visual parity pass | Final art, regression-clean UI |

---

## 7. Agent briefing template

Copy this when assigning a workstream:

```
You own WS<n> — <name> in legion-realms.
Read docs/GUIDE.md §0 (ground rules), §0.1 (reference repos) and §2 (architecture) first.
Inputs: <files/inventory sections> + the TravianZ files mapped to WS<n> in §0.1.
Deliver: <outputs from §4>.
Constraints: engine code is pure TS with no DOM; numbers live in data/ with a
`source` field citing where each value came from; no Travian assets, code, or
verbatim text; reference/ is never committed.
Done when: <criteria from §4>, tests added and passing, and docs/formulas.md
updated for any formula you implemented.
Touch only: <folders>. Coordinate on shared types via src/engine/state.ts PRs.
```

---

## 8. Conventions

- Every data row has `source` (URL or "observed in-game <date>") and `verified: true|false`.
- Times are stored in game-milliseconds; UI formats them.
- One PR per sub-feature; parity tests ship with the data they cover.
- Unknown or disputed values: implement, mark `verified: false`, and log in `docs/formulas.md` under "Open questions".
