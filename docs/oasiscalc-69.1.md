# OasisCalc 69.1 — detection reliability

Original files were copied before changes to:

`G:\coding\TravianCustomExtensions\_backups\2026-09-08-oasiscalc-before-detection-193406\OasisCalc`

All 17 original files were hash-checked against that copy at backup time. It includes existing local changes and untracked files. This is a code backup, not a backup of browser storage, login sessions or credentials.

## Changes

- More conservative oasis/ownership detection, including the current Europe 6 `{k.fo}` and `{k.bt}` translation markers. Percent signs and village names containing “oasis” no longer suffice.
- Supports nested map-response containers and formatted animal counts. Ambiguous, missing or partial animal rows preserve the last known garrison; explicit zero counts or confirmed ownership remove it from results.
- Results show observation age. Targets with unknown age are hidden from Hero and Troops lists and target counts, but remain stored so a valid scan can bring them back. Known-age incomplete reads and observations at least ten minutes old are highlighted. Ten minutes is a caution threshold, not a claim about animal respawn timing. Old dated results remain available and should be checked before sending troops.
- Clear DB, Errors and View DB use smaller footer-only button sizing.
- Buffers observations until saved settings and data are restored; prevents startup clearing, resurrection of resolved garrisons and live-data overwrites during restoration.
- Stable bridge channel and exact-coordinate coverage replace time/cookie-dependent channel names and assumed viewport-block coverage. Old coverage storage remains untouched; the new coordinate coverage starts separately.
- More robust village/tribe parsing and consistent five-tribe troop-table selection.

No active scanning was enabled, no new game requests were added, and existing attack/send behavior was not changed. Existing extension behavior is not a guarantee of compliance with Travian rules.

## Verification and limits

- 28 automated regression tests pass, covering parser, ownership, startup/storage races, coverage, village/tribe detection, age filtering and bridge callback forwarding.
- A real-browser local fixture passes seven startup/parsing/history/render checks. Hero and Troops results were inspected visually, including age filtering and smaller footer buttons.
- The authenticated Europe 6 map's DOM and translation markers were inspected. This is not an end-to-end test of the updated extension running in Brave; the connected in-app browser does not load that Brave extension.

To activate: reload OasisCalc on Brave's extensions page, then refresh the Travian map and pan it normally. Confirm the results and coverage update. Do not uninstall the extension or clear its data to update it.

## Repeating local checks

From the repository root, using Node.js and PowerShell:

```powershell
npm install --prefix .scratch/oasiscalc-tests --no-save --package-lock=false linkedom
$env:NODE_PATH = (Resolve-Path .scratch/oasiscalc-tests/node_modules).Path
node --test tests/oasiscalc-detection.test.cjs
```

For the browser fixture, serve the repository locally and open `/tests/oasiscalc-preview.html`. The fixture uses the real extension files with simulated storage and responses. It blocks link navigation and makes no game requests.
