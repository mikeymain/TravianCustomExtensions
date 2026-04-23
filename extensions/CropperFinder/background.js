/**
 * background.js — Service worker.
 * Opens tile detail pages in background tabs.
 */
chrome.runtime.onMessage.addListener(function (msg, sender) {
  if (msg.type === "openTab" && msg.url) {
    chrome.tabs.create({
      url: msg.url,
      active: false,
      index: sender.tab ? sender.tab.index + 1 : undefined,
    });
  }
});
