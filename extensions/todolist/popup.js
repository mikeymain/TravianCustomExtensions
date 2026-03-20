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
