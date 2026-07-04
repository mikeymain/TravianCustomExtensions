# Travian sprites (local copies)

Resource and troop icons pulled from the Travian Legends CDN
(`https://cdn.legends.travian.com/gpack/507.2/img_ltr/global/`), captured 2026-07-04
from ts3.x1.international.travian.com. Note these are Travian Games assets — fine for
our own extensions running on the game, but not freely licensed for redistribution.

## Contents

- `resources/` — `lumber`, `clay`, `iron`, `crop`, `freeCrop` in `_tiny` (16×12/16),
  `_small`, and `_medium` sizes. (`freeCrop_medium` does not exist on the CDN.)
- `units/` — one vertical strip per tribe, 16×16 per unit, unit *n* of the tribe at
  `background-position: 0 -(n-1)*16px`. Plus `hero_small.png` (single icon).
- `sprites.css` — drop-in replacement for the game's native classes (`r1`–`r5`,
  `unit uN`, `unit uhero`) pointing at the local files.

## Unit class → tribe sheet

| Classes | Tribe sheet |
|---|---|
| u1–u10 | roman |
| u11–u20 | teuton |
| u21–u30 | gaul |
| u31–u40 | nature |
| u41–u50 | natar |
| u51–u60 | egyptian |
| u61–u70 | hun |
| u71–u80 | spartan |
| u81–u90 | viking |

## Usage in an extension

On game pages the native classes already work (travAlarm's `makeNativeIcon()` and
automerchant's `NPC.RESOURCE_ICONS` / `Utils.unitIcon()` rely on the game CSS).
These local copies are for contexts where the game stylesheet is NOT loaded —
extension popups, offscreen documents, or dev.html previews:

1. Reference the folder from your manifest (`web_accessible_resources`) or copy the
   needed files into the extension.
2. Include `sprites.css` (fix the `url()` prefix for your layout).
3. Use the same markup as in-game: `<i class="r1"></i>`, `<i class="unit u11"></i>`.
