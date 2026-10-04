# Open Selected Farm List Targets Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let users right-click a selected native farm-list row and open the checked target map links in background tabs.

**Architecture:** Extend the existing `farmlist-multi-select` feature with a small page context menu shown only when the pointer is on a checked row and the current list has checked target links. Reuse TravianQoL's existing `qol_open_tabs` background message; do not invoke game actions or alter checkbox state.

**Tech Stack:** Chrome content script, DOM events, `chrome.runtime.sendMessage`, Node.js test runner, jsdom.

---

### Task 1: Cover right-click open action

**Files:**
- Modify: `tests/travianqol-smoke.test.cjs`

1. Add a farm-list fixture with several checked and unchecked target rows.
2. Right-click a checked row and assert a menu shows the checked target count.
3. Click the menu action and assert one message contains only checked rows' `/karte.php` links.
4. Run `node --test tests/travianqol-smoke.test.cjs` and confirm the new test fails because the action is not implemented.

### Task 2: Implement and verify

**Files:**
- Modify: `extensions/TravianQoL/features/farmlist-multi-select/index.js`

1. Add a context menu for right-clicks on checked target rows; dismiss it on outside click, Escape, or page scroll.
2. Recollect checked links at action time and send them to the existing background tab opener.
3. Run `node --test tests/travianqol-smoke.test.cjs` and `git diff --check`.
4. Audit the JavaScript diff for Travian compliance; the action only reads existing links and opens tabs from a user click.
