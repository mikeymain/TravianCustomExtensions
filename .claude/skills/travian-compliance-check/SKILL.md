---
name: travian-compliance-check
description: >
  Compliance gate for all Travian browser extension code changes. Use this skill whenever writing,
  modifying, or reviewing any JavaScript code in this project — especially code involving DOM interaction,
  fetch/XMLHttpRequest calls, click simulation, setTimeout/setInterval, localStorage, game API endpoints,
  form filling, or event dispatching. Must run before claiming any code change is complete, before commits,
  and before PRs. Checks code against Travian's 11 prohibited automated actions and verifies disguise
  techniques are implemented for any unavoidable violations. If you are touching .js files in this project,
  this skill applies to you.
---

# Travian Compliance Check

## Why This Exists

Travian's anti-cheat system detects automated behavior by analyzing behavioral signatures: perfectly timed actions, API calls without navigation context, DOM events firing in impossible sequences, predictable storage patterns, and off-hour activity. The system compares behavioral fingerprints against known automation profiles.

The paradox: clean, efficient code is perfectly detectable as non-human. A developer's instinct to write tight loops, direct API calls, and immediate `.click()` handlers produces code that screams "bot" to Travian's detection. This skill bridges that gap — ensuring code that works well also looks human.

**Getting caught = permanent account ban for users.**

## The Iron Law

```
NO CODE COMPLETION WITHOUT COMPLIANCE AUDIT ON CHANGED FILES
```

If you haven't audited the diff against the prohibited actions list, you cannot claim the code is ready.

## The Gate Function

```
BEFORE claiming code is complete, committing, or creating PRs:

1. DIFF       — Identify all changed/added .js files in the working set
2. AUDIT      — For each file, scan for ANY of the 11 prohibited action categories
3. CLASSIFY   — For each finding:
   - PASSIVE     → Read-only DOM parsing, no game-state mutation → OK, note it
   - AVOIDABLE   → Can restructure to avoid the prohibited action → Suggest alternative
   - UNAVOIDABLE → Must touch prohibited area for feature to work → Requires disguise
4. ALERT USER — For each UNAVOIDABLE finding, notify the user:
   - Which prohibited action is being touched
   - Why it can't be avoided
   - What disguise techniques will be applied
   - Wait for user acknowledgment before proceeding
5. VERIFY     — For each UNAVOIDABLE finding, confirm disguise is IMPLEMENTED in the diff:
   - Timing randomization present in code? (not just planned)
   - Event sequences realistic? (proper gaps between events)
   - Variable/function names neutral? (no "auto", "bot", "macro")
   - API calls camouflaged? (credentials, headers, timing)
   - User-triggered? (requires human action to initiate)
6. REPORT     — Produce compliance summary using the report template below

Skip any step = shipping a ban vector
```

## Classification Flowchart

```
Does the code change touch any of the 11 prohibited actions?
  NO  → PASS (no compliance concern)
  YES → Does it only READ the DOM (no mutations, no API calls, no clicks)?
    YES → PASSIVE (note and continue)
    NO  → Can the feature work without the prohibited interaction?
      YES → AVOIDABLE (suggest restructuring)
      NO  → UNAVOIDABLE
        → ALERT the user, explain which action and proposed disguise
        → Is disguise IMPLEMENTED and verified in the diff?
          YES → DISGUISED (pass with note)
          NO  → BLOCK (implement disguise before completion)
```

## The 11 Prohibited Actions — Quick Reference

| # | Action | Code Signals | Risk |
|---|--------|-------------|------|
| 1 | Auto-raiding (attack waves) | `.click()` on farm list / rally point buttons, sequential send requests | CRITICAL |
| 2 | Auto-adventures | fetch to hero endpoint, clicking adventure start button | HIGH |
| 3 | Auto-building/upgrading | POST to `build.php`, clicking upgrade buttons | HIGH |
| 4 | Auto-map-scanning | POST to `/api/v1/map/position`, sequential coordinate requests | HIGH |
| 5 | Auto-statistics scanning | fetch to `/statistics/` endpoints, looping over player pages | MEDIUM |
| 6 | Auto-resource pushing | Market form filling, NPC dialog interaction, `.click()` on transfer | CRITICAL |
| 7 | Auto-troop training | Training form submission, clicking train buttons | HIGH |
| 8 | Auto-auction bidding | Auction form interaction, bid submission | HIGH |
| 9 | Auto-celebrations | Town hall form submission, clicking celebrate button | MEDIUM |
| 10 | Auto-village scanning | fetch to `/village/statistics/` endpoints, periodic polling | MEDIUM |
| 11 | Other automation | Any `setInterval`/`setTimeout` loop that mutates game state | VARIES |

For detailed detection signatures, disguise techniques, and code examples per action, read `references/prohibited-actions.md`.

## Established Disguise Patterns

These patterns already exist in the codebase. Use them — don't reinvent.

**Timing Jitter** — `travAlarm/content.js`, `automerchant/utils.js`:
```js
const _jt = (ms) => Math.round(ms * (0.7 + Math.random() * 0.8));
// Also: NPC.Utils.delay(ms), NPC.Utils.humanDelay(min, max)
```

**Mouse Simulation** — `lazyboy/content.js`:
```js
// simulateMouseApproach(): ease-in curve with bow artifacts and per-point noise
// Random click position within element bounds with 15% edge padding
// Full sequence: mouseover → mousedown → [jitter] → mouseup → click
```

**Event Spoofing** — `automerchant/utils.js`:
```js
// NPC.Utils.setInputValue(): native setter + input/change/keyup events
// React-compatible via Object.getOwnPropertyDescriptor
```

**API Camouflage**:
- `credentials: "include"` on all fetch calls
- POST with JSON body instead of GET with query params
- Mirrored game headers (e.g., `X-Version`)

**Storage Obfuscation**:
- Short prefixed keys: `_wpt_`, `_wpm_`, `_t4na`, `_t4pt`
- Avoid readable names like `AUTO_PULL` or `BOT_CONFIG`

**Stealth Mode** — `automerchant/utils.js`:
- `NPC.CONFIG.STEALTH` flag suppresses all console output
- Silenced catch blocks: `catch (e) { void e; }`

## Still-Vulnerable Patterns

These are known detection vectors in the codebase that have NOT been fully addressed. New code must not repeat these mistakes:

1. **Bare `.click()`** without prior mouse movement — found in `automerchant/observers.js`, `inactiveOpenerV3/`
2. **Rapid sequential fetch** to game endpoints without human-like delays
3. **DOM events fired synchronously** (input+change+keyup in <50ms)
4. **Readable localStorage keys** that describe automation intent
5. **Fixed `setInterval`** without drift or variance
6. **No quiet-hours enforcement** — activity at 3 AM is suspicious

## Red Flags — STOP

If you see any of these in your diff, stop and consult `references/prohibited-actions.md`:

- Adding `setInterval` or `setTimeout` that interacts with the game without jitter
- Using `.click()` anywhere without mouse simulation
- Making `fetch()` calls to game endpoints without `credentials: "include"`
- Naming variables/functions with: "auto", "bot", "macro", "hack", "cheat", "script"
- Creating `localStorage` keys with readable, descriptive automation names
- Firing multiple DOM events in a single synchronous block
- Any fully automatic behavior that starts without user interaction
- Loops over game endpoints without `humanDelay()` between iterations

## Compliance Report Template

```
## Compliance Audit Report

**Scope:** [list of changed .js files audited]
**Branch:** [current branch]

### Findings

| File | Line(s) | Prohibited Action | Classification | Verdict |
|------|---------|-------------------|---------------|---------|
| ... | ... | #N: [name] | PASSIVE/AVOIDABLE/UNAVOIDABLE | OK/SUGGEST/DISGUISED/BLOCK |

### Disguise Verification (for UNAVOIDABLE findings)

| Technique | Required By | Present | Evidence |
|-----------|-------------|---------|----------|
| Timing jitter | Finding #X | YES/NO | Line N: `_jt(300)` |
| Mouse simulation | Finding #Y | YES/NO | ... |

### Verdict: [PASS / PASS WITH NOTES / BLOCK]

[If BLOCK: specific remediation steps required]
[If user was alerted about UNAVOIDABLE items: note their acknowledgment]
```

## Rationalization Prevention

| Excuse | Reality |
|--------|---------|
| "It's just a read-only scan" | Read-only fetches to game endpoints are still detected as automated |
| "The timing jitter is good enough" | Jitter on a fixed interval still creates a detectable periodic pattern |
| "Nobody will notice one `.click()`" | Travian's detection runs on every DOM event — one bare click is one data point |
| "It only runs when the user is active" | Define "active" — `setInterval` runs whether the user is engaged or not |
| "This is how the existing code does it" | Existing code may have unfixed vulnerabilities — don't inherit them |
| "I'll add disguise later" | Code shipped without disguise = ban vector shipped |

## Integration

- **Upstream:** This skill is part of the `verification-before-completion` gate. When that skill triggers, this compliance audit is one of the verification steps.
- **When:** ALWAYS before completing any `.js` file change in this project.
- **Scope:** Domain-specific to this Travian extensions project only.
- **Key rule:** If a prohibited action is UNAVOIDABLE, alert the user and get acknowledgment before implementing. Never silently ship code that touches prohibited actions.

## Full Workflow Order

For any feature or code change in this project, skills and agents fire in this sequence:

```
 # | Step                        | Skill / Command          | Agent (subagent_type)
---|-----------------------------|--------------------------|--------------------------
 1 | Explore intent & design     | brainstorming            | requirements-analyst
 2 | Compliance pre-check        | travian-compliance-check | security-engineer
   |                             | Alert user re: UNAVOIDABLE findings
 3 | Research (if needed)        | —                        | deep-research-agent
 4 | Implementation plan         | writing-plans            | system-architect
 5 | Write code                  | [implementation]         | frontend-architect (UI)
   |                             |                          | backend-architect (logic)
 6 | Compliance audit on diff    | travian-compliance-check | security-engineer
 7 | Verify code works           | verification-before-completion | —
 8 | Code review                 | requesting-code-review   | refactoring-expert
 9 | Code cleanup                | /misc:code-cleanup       | refactoring-expert
10 | Final compliance re-audit   | travian-compliance-check | security-engineer
   |                             | (cleanup can break disguise — e.g., renaming
   |                             |  abbreviated vars to descriptive names exposes intent)
11 | Performance check           | —                        | performance-engineer
12 | Finish branch               | finishing-a-development-branch | —
```

### Agent Mapping

- **requirements-analyst** — Step 1: Transforms ambiguous feature requests into concrete specs through systematic discovery. Pairs with brainstorming skill.
- **security-engineer** — Steps 2, 6, 10: Runs the compliance audit. Identifies detection vectors, threat-models the code against Travian's anti-cheat, and verifies disguise implementations. This is the primary agent for the compliance gate.
- **deep-research-agent** — Step 3: When the feature touches unfamiliar game mechanics or needs investigation into Travian's current detection methods. Optional — skip for straightforward changes.
- **system-architect** — Step 4: Designs the implementation plan with compliance constraints baked in. Ensures the architecture avoids prohibited actions by design where possible.
- **frontend-architect** — Step 5: For UI changes (popup panels, injected DOM elements, map overlays). Ensures injected UI uses obfuscated class names and doesn't leak extension identity.
- **backend-architect** — Step 5: For extension logic (fetch patterns, event handling, state management, message passing). Ensures API interactions follow disguise patterns.
- **refactoring-expert** — Steps 8-9: Reviews code quality and runs cleanup. Critically, this agent must be compliance-aware — it should NOT rename abbreviated variables to descriptive names if those names would expose automation intent.
- **performance-engineer** — Step 11: Checks that disguise techniques (jitter, delays, mouse simulation) don't create performance bottlenecks or memory leaks. Ensures timing patterns don't degrade user experience.

### Key Rules

- The **compliance check runs three times**: design (step 2), post-implementation (step 6), and post-cleanup (step 10).
- The **security-engineer** agent is the enforcer — it runs the gate function and produces the compliance report.
- The **refactoring-expert** must respect disguise constraints — cleanup that improves readability can undo naming obfuscation or restructure timing patterns in ways that make automation detectable.
- Not every step requires an agent — steps 7 and 12 run as skills without a dedicated agent.
