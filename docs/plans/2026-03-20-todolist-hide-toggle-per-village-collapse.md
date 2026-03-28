# TodoList: Hide Toggle + Per-Village Collapse Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a popup toggle to completely hide/show the todo widget (persists, affects all open Travian tabs), and make the collapse (minimized) state per-village instead of global.

**Architecture:** The popup writes `hidden` to `travianTodoUI` storage then messages all matching Travian tabs via `chrome.tabs.query`. The content script listens for those messages and toggles `host.style.display`. Per-village collapse migrates `uiState.collapsed` → `uiState.collapsedByVillage[villageId]`.

**Tech Stack:** Chrome MV3, vanilla JS, `browser.storage.local`, `chrome.tabs`, Shadow DOM

---

### Task 1: Manifest — add action popup + tabs permission

**Files:**
- Modify: `extensions/todolist/manifest.json`

**Step 1: Apply changes**

Replace the manifest with:

```json
{
  "manifest_version": 3,
  "name": "In-Game To-Do List",
  "version": "1.1.0",
  "description": "An isolated, injected to-do list for managing tasks in-game.",
  "host_permissions": ["*://*.travian.com/*"],
  "permissions": ["storage", "tabs"],
  "action": {
    "default_popup": "popup.html"
  },
  "content_scripts": [
    {
      "matches": ["*://*.travian.com/dorf*"],
      "js": ["content.js"]
    }
  ]
}
```

**Step 2: Verify**

Open `extensions/todolist/manifest.json` and confirm `"tabs"` is in permissions, `"action"` block exists, version is `1.1.0`.

**Step 3: Commit**

```bash
git add extensions/todolist/manifest.json
git commit -m "feat(todolist): add action popup + tabs permission to manifest"
```

---

### Task 2: Create popup.html

**Files:**
- Create: `extensions/todolist/popup.html`

**Step 1: Write the file**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>To-Do List</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #1a1a1e;
      color: #e8e8ec;
      width: 200px;
      padding: 16px;
    }
    h1 {
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 12px;
      color: #a0a0a8;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    #toggle-btn {
      width: 100%;
      padding: 8px 12px;
      font-size: 13px;
      font-weight: 500;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    #toggle-btn.visible {
      background: #ef4444;
      color: white;
    }
    #toggle-btn.visible:hover { background: #f55555; }
    #toggle-btn.hidden {
      background: #22c55e;
      color: white;
    }
    #toggle-btn.hidden:hover { background: #16a34a; }
  </style>
</head>
<body>
  <h1>To-Do Widget</h1>
  <button id="toggle-btn">Loading…</button>
  <script src="popup.js"></script>
</body>
</html>
```

**Step 2: Verify**

Open the file and confirm it has the toggle button with id `toggle-btn`, dark background styling, and references `popup.js`.

**Step 3: Commit**

```bash
git add extensions/todolist/popup.html
git commit -m "feat(todolist): add popup.html with hide/show toggle UI"
```

---

### Task 3: Create popup.js

**Files:**
- Create: `extensions/todolist/popup.js`

**Step 1: Write the file**

```js
(() => {
  "use strict";

  const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
  const UI_STATE_KEY = "travianTodoUI";
  const btn = document.getElementById("toggle-btn");

  async function loadHidden() {
    try {
      const result = await browser.storage.local.get(UI_STATE_KEY);
      return result[UI_STATE_KEY]?.hidden ?? false;
    } catch {
      return false;
    }
  }

  async function setHidden(hidden) {
    try {
      const result = await browser.storage.local.get(UI_STATE_KEY);
      const state = result[UI_STATE_KEY] ?? {};
      state.hidden = hidden;
      await browser.storage.local.set({ [UI_STATE_KEY]: state });
    } catch {
      /* non-critical */
    }
  }

  async function notifyAllTabs(hidden) {
    const tabs = await browser.tabs.query({ url: "*://*.travian.com/*" });
    for (const tab of tabs) {
      try {
        await browser.tabs.sendMessage(tab.id, {
          type: "todolist-visibility",
          hidden,
        });
      } catch {
        /* tab may not have content script — ignore */
      }
    }
  }

  function applyState(hidden) {
    btn.textContent = hidden ? "Show Widget" : "Hide Widget";
    btn.className = hidden ? "hidden" : "visible";
  }

  btn.addEventListener("click", async () => {
    const currentHidden = btn.className === "visible"; // currently visible → will hide
    await setHidden(currentHidden);
    await notifyAllTabs(currentHidden);
    applyState(currentHidden);
  });

  // Init: read current state and set button label
  loadHidden().then(applyState);
})();
```

**Step 2: Verify logic**

- `loadHidden()` reads `travianTodoUI.hidden`, defaults to `false`
- `setHidden()` merges into existing state (preserves `left`, `top`, `collapsedByVillage`)
- `notifyAllTabs()` uses `tabs.query` with wildcard URL, sends to each tab, silently ignores tabs without content script
- Button class `"visible"` means widget is currently visible (click → hide); class `"hidden"` means widget is hidden (click → show)

**Step 3: Commit**

```bash
git add extensions/todolist/popup.js
git commit -m "feat(todolist): add popup.js — hide/show toggle with all-tab messaging"
```

---

### Task 4: Content script — per-village collapse state

**Files:**
- Modify: `extensions/todolist/content.js`

**Step 1: Update `_persistCollapse` in `TodoWidget`**

Find this method (around line 923):

```js
async _persistCollapse(collapsed) {
    const state = await this._storage.loadUIState();
    state.collapsed = collapsed;
    await this._storage.saveUIState(state);
}
```

Replace with:

```js
async _persistCollapse(collapsed) {
    const state = await this._storage.loadUIState();
    if (!state.collapsedByVillage) state.collapsedByVillage = {};
    state.collapsedByVillage[this._village.id] = collapsed;
    await this._storage.saveUIState(state);
}
```

**Step 2: Update `_init` to restore per-village collapse**

Find this block (around line 908):

```js
const uiState = await this._storage.loadUIState();
if (uiState.collapsed) this._renderer.setCollapsed(true);
dragger.applyPosition(uiState);
```

Replace with:

```js
const uiState = await this._storage.loadUIState();
const villageCollapsed = uiState.collapsedByVillage?.[this._village.id] ?? false;
if (villageCollapsed) this._renderer.setCollapsed(true);
dragger.applyPosition(uiState);
```

**Step 3: Verify**

Confirm old `uiState.collapsed` reference is gone (search the file for `state.collapsed` — should not appear). Confirm `collapsedByVillage` is used in both read and write paths.

**Step 4: Commit**

```bash
git add extensions/todolist/content.js
git commit -m "feat(todolist): per-village collapse state — migrate from global collapsed flag"
```

---

### Task 5: Content script — hidden flag on init + runtime message listener

**Files:**
- Modify: `extensions/todolist/content.js`

**Step 1: Apply hidden state on init**

In `TodoWidget._init()`, find the block updated in Task 4:

```js
const uiState = await this._storage.loadUIState();
const villageCollapsed = uiState.collapsedByVillage?.[this._village.id] ?? false;
if (villageCollapsed) this._renderer.setCollapsed(true);
dragger.applyPosition(uiState);
```

Replace with:

```js
const uiState = await this._storage.loadUIState();
const villageCollapsed = uiState.collapsedByVillage?.[this._village.id] ?? false;
if (villageCollapsed) this._renderer.setCollapsed(true);
if (uiState.hidden) host.style.display = "none";
dragger.applyPosition(uiState);
```

**Step 2: Add runtime message listener**

At the end of `TodoWidget._init()`, after the dragger/uiState block and before `this._render()`, add:

```js
// Listen for hide/show messages from the popup
browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "todolist-visibility") {
        host.style.display = msg.hidden ? "none" : "";
    }
});
```

**Step 3: Verify**

- Search for `uiState.hidden` — should appear exactly once (the `if` check)
- Search for `todolist-visibility` — should appear exactly once (the listener)
- Search for `state.collapsed` — should NOT appear (old code gone)
- The `host` variable is in scope at the point where the listener is added (it's defined earlier in `_init`)

**Step 4: Commit**

```bash
git add extensions/todolist/content.js
git commit -m "feat(todolist): hide widget on init if stored hidden; listen for popup toggle messages"
```

---

### Task 6: Update version comment header in content.js

**Files:**
- Modify: `extensions/todolist/content.js` (line 1–14, the comment block)

**Step 1: Update the features list**

Find:

```js
 * Features:
 *   - Per-village (per-context) task storage via `browser.storage.local`
 *   - Inline task name editing (double-click or pencil button)
 *   - Drag-and-drop reordering of tasks
 *   - Move-up / move-down buttons as a keyboard-friendly alternative
 *   - Collapsible UI with persistent collapse state
 *   - Draggable widget position (hold the header to move)
 *   - Debounced persistence to reduce storage writes
```

Replace with:

```js
 * Features:
 *   - Per-village (per-context) task storage via `browser.storage.local`
 *   - Inline task name editing (double-click or pencil button)
 *   - Drag-and-drop reordering of tasks
 *   - Move-up / move-down buttons as a keyboard-friendly alternative
 *   - Per-village collapsible UI with persistent collapse state
 *   - Hide / show widget via extension popup (persists, affects all open tabs)
 *   - Draggable widget position (hold the header to move)
 *   - Debounced persistence to reduce storage writes
```

Also update the version tag on line 3:
- Change `v2.0.0` → `v2.1.0`

**Step 2: Commit**

```bash
git add extensions/todolist/content.js
git commit -m "chore(todolist): bump version to 2.1.0, update feature list in header"
```

---

### Task 7: Manual smoke test checklist

No automated tests exist for this extension. Verify manually by loading the extension in Chrome:

1. Load `extensions/todolist/` as an unpacked extension in `chrome://extensions`
2. Navigate to a Travian `dorf1.php` page — widget should appear
3. Click the extension icon — popup should show "Hide Widget" button (green or red)
4. Click "Hide Widget" — widget should disappear on the current tab instantly
5. Open a second Travian tab — widget should NOT appear (hidden persists)
6. Click the extension icon again — popup should now show "Show Widget"
7. Click "Show Widget" — widget should reappear on both tabs
8. Navigate between two villages — collapse one village's list, navigate to the other — the second village should be expanded (independent collapse states)
9. Reload the page — the collapsed/hidden states should be restored from storage

**Step: Commit if any fixes were needed, otherwise proceed.**

---

### Task 8: Run compliance check

**Step 1: Invoke the travian-compliance-check skill**

Run: `/travian-compliance-check` against `extensions/todolist/content.js` and `extensions/todolist/popup.js`

Verify no new prohibited automated actions were introduced. The `runtime.onMessage` listener and `tabs.sendMessage` are user-initiated (triggered by popup click) — these are compliant.

**Step 2: If issues found, fix them before proceeding.**

---

### Task 9: Finish the branch

**Step 1: Invoke the finishing-a-development-branch skill**

Run: `/finishing-a-development-branch`
