# Travian Custom Extensions

A set of unpacked Chrome extensions for [Travian: Legends](https://www.travian.com/).
Each one lives in its own directory under [`extensions/`](extensions/) and is
loaded independently — there is no shared build step.

## Extensions

| Extension | What it does |
| --- | --- |
| [`AdventureSorter`](extensions/AdventureSorter/) | Sorts hero adventures by distance, closest first. |
| [`automerchant`](extensions/automerchant/) | NPC resource helper: troop calculator, ratio distribution, auto tribe detection. |
| [`CropperFinder`](extensions/CropperFinder/) | Finds 9-crop and 15-crop villages on the map. |
| [`FarmListPro`](extensions/FarmListPro/) | Farm-list manager with history, classifier and mass-send orchestration. |
| [`FarmListRequirements`](extensions/FarmListRequirements/) | Plans troop convoys and timing intervals from the rally point. |
| [`gettertoolssearch`](extensions/gettertoolssearch/) | Filters GetterTools.com results and opens villages on the map. |
| [`inactiveOpenerV3`](extensions/inactiveOpenerV3/) | Collects InactiveSearch.it results and opens villages on the map. |
| [`lazyboy`](extensions/lazyboy/) | Records, verifies and loops browser macros. |
| [`LootCalc`](extensions/LootCalc/) | Right-click resources to calculate the troops needed to raid them. |
| [`NextSettlementCalc`](extensions/NextSettlementCalc/) | Predicts settlement time with a Kalman filter over scraped culture-point data. |
| [`OasisCalc`](extensions/OasisCalc/) | Oasis scanner and defence calculator. |
| [`travAlarm`](extensions/travAlarm/) | Alarms for attacks, building completion, troop training and granary state. |
| [`TravianQoL`](extensions/TravianQoL/) | Small quality-of-life tweaks; each feature toggles independently. |
| [`TravianRankTracker`](extensions/TravianRankTracker/) | Tracks Top 10 ranks, General stats and village strength. |
| [`travianSkipAds`](extensions/travianSkipAds/) | Skips builder-bonus ads. |
| [`travian_night_mode`](extensions/travian_night_mode/) | Dark theme overlay with a persistent toggle. |

[`extensions/shared-assets/`](extensions/shared-assets/) holds resource and troop
sprites used by several of the above.

## Installing

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked**, then pick the directory of the extension you want.

Repeat per extension. They are independent and can be loaded in any combination.

## Repository layout

| Path | Contents |
| --- | --- |
| `extensions/` | The extensions themselves, one directory each. |
| `docs/plans/` | Design and implementation plans, dated, one file per change. |
| `tests/` | Test suites. |
| `.vscode/` | Shared launch and editor settings. |

Local-only paths (`node_modules/`, `.chrome_*_profile/`, `.screenshots/`,
`.scratch/`, `_backups/`) are gitignored and not part of the project.
