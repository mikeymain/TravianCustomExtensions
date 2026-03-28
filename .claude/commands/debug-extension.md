---
description: Debug a Travian extension by investigating root cause with self-learning, then fix after approval
---

## Phase 1: Load Knowledge

Read `.claude/debug-knowledge/learnings.md` and `.claude/debug-knowledge/common-patterns.md`.

Check if the reported symptom matches any known pattern tags from past sessions. If a match is found, note it — but do not skip investigation.

## Phase 2: Investigation

Spawn the **extension-debugger** agent scoped to the extension at `extensions/$ARGUMENTS`.

Provide the agent with:
- The extension name and symptom from `$ARGUMENTS`
- Any matching patterns found in Phase 1
- Instruction to follow the `systematic-debugging` skill methodology

The agent must:
1. Read the knowledge base files (learnings + common patterns)
2. Classify the bug from the symptom description
3. Read `manifest.json` and all JS files in the extension directory
4. Check recent git changes to the extension
5. Trace the data flow from symptom back to source
6. Find a working sibling extension for comparison
7. Produce its full Debug Report (knowledge base match, classification, evidence, root cause, proposed fix, verification plan)

Wait for the report to complete before proceeding.

## Phase 3: Findings

Present the root cause analysis to me. For each proposed change, ask whether I want to:
1. **Fix** — apply the change
2. **Investigate further** — gather more evidence before deciding
3. **Skip** — move on without fixing

Do NOT proceed to fixes until I've reviewed every finding.

## Phase 4: Fix

For each finding I marked **Fix**, apply the change one at a time, showing me the diff for each modification.

After each change, confirm:
- The fix addresses the root cause (not a symptom)
- No other functionality in the extension is broken
- The change follows existing code patterns in the extension

## Phase 5: Verify

After all fixes are applied:
1. Run the `travian-compliance-check` skill on all modified files to ensure no bot-detection vectors were introduced
2. If the extension has a sibling that was used as reference, confirm the fix aligns with the sibling's working pattern
3. Summarize what was fixed and why, for the git commit message

## Phase 6: Learn

**MANDATORY** — Append a new entry to `.claude/debug-knowledge/learnings.md` with:

```markdown
## [Today's date] — [Extension name] — [One-line summary of root cause]
- **Symptom**: What was reported
- **Misleading signals**: What looked like the cause but wasn't (or "None")
- **Actual root cause**: What it really was
- **Fix**: File + description of change
- **Prevention**: How to avoid this class of bug
- **Pattern tag**: [category from bug classification]
```

If this session's root cause contradicts a previous learning with the same pattern tag, update the old entry with a cross-reference note.

Confirm the learning was saved by reading back the last entry in `learnings.md`.