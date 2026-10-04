# Travian Custom Extensions

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black)
![Tests](https://img.shields.io/badge/tests-node%20--test-339933?logo=nodedotjs&logoColor=white)

A collection of Chrome extensions for [Travian: Legends](https://www.travian.com/)
covering alerts, planning, map scanning and interface quality-of-life. Each one
lives in its own directory under [`extensions/`](extensions/) and is loaded
independently — there is no shared build step.

## Extensions

| Extension | What it does |
| --- | --- |
| [`AdventureSorter`](extensions/AdventureSorter/) | Sorts hero adventures by distance, closest first. |
| [`automerchant`](extensions/automerchant/) | NPC resource helper: troop calculator, ratio distribution, auto tribe detection. |
| [`CropperFinder`](extensions/CropperFinder/) | Finds 9-crop and 15-crop villages on the map. |
| [`FarmListPro`](extensions/FarmListPro/) | Farm-list manager with history, classifier and mass-send orchestration. |
| [`FarmListRequirements`](extensions/FarmListRequirements/) | Plans troop convoys and timing intervals from the rally point. |
| [`gettertoolssearch`](extensions/gettertoolssearch/) | Filters GetterTools.com results and opens villages on the map. |
| [`inactiveOpenerV3`](extensions/inactiveOpenerV3/) | Collects every page of InactiveSearch.com results, adds them to your InactiveSearch farmlist and opens the villages on the map. |
| [`lazyboy`](extensions/lazyboy/) | Records, verifies and loops browser macros. |
| [`LootCalc`](extensions/LootCalc/) | Right-click resources to calculate the troops needed to raid them. |
| [`NextSettlementCalc`](extensions/NextSettlementCalc/) | Predicts settlement time with a Kalman filter over scraped culture-point data. |
| [`OasisCalc`](extensions/OasisCalc/) | Oasis scanner and defence calculator; labels farm-list oases with their resource bonus. |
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

## Running the tests

The tests use Node's built-in test runner with [jsdom](https://github.com/jsdom/jsdom)
and [linkedom](https://github.com/WebReflection/linkedom) for DOM fixtures.

```bash
cd tests
npm install
npm test
```

## Repository layout

| Path | Contents |
| --- | --- |
| `extensions/` | The extensions themselves, one directory each. |
| `docs/` | Plans (`docs/plans/`) and how-tos, e.g. Chrome Web Store submission. |
| `scripts/` | Repo tooling. `package-extension.ps1` builds a store upload zip. |
| `tests/` | Node test suites (`npm test` inside `tests/`). |
| `.vscode/` | Shared launch and editor settings. |

Local-only paths (`node_modules/`, `.chrome_*_profile/`, `.screenshots/`,
`.scratch/`, `_backups/`, `dist/`) are gitignored and not part of the project.

## Disclaimer

These are independent fan-made tools and are not affiliated with or endorsed by
Travian Games GmbH. Check the game's rules before using automation features.
