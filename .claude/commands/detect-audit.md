---
description: Audit a Travian extension for bot detectability, then fix findings using evasion patterns
---

## Phase 1: Audit

Spawn the **bot-detection-auditor** agent to analyze the extension at `$ARGUMENTS` for detectability. The agent should read every JS file in the extension directory and produce its full Detectability Report (score, red/yellow/green findings, signal correlations, presence fingerprints, what's done well).

Wait for the report to complete before proceeding.

## Phase 2: Triage

Present the audit findings to me. For each RED and YELLOW finding, ask whether I want to:
1. **Fix** — apply evasion patterns to eliminate the signal
2. **Accept** — acknowledge the risk and move on
3. **Defer** — skip for now

Do NOT proceed to fixes until I've triaged every finding.

## Phase 3: Fix

For each finding I marked **Fix**, use the `bot-detection-evasion` skill to apply the appropriate evasion pattern. Work through them one at a time, showing me the diff for each change.

After all fixes are applied, re-run the bot-detection-auditor agent on the modified code to produce a **follow-up score** and confirm findings were resolved.