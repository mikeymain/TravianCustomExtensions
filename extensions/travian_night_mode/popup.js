const toggle = document.getElementById("toggleNight");

// Load current state
chrome.storage.local.get({ nightMode: true }).then((res) => {
  toggle.checked = res.nightMode;
});

// Save state and notify tabs
toggle.addEventListener("change", () => {
  const isNight = toggle.checked;
  chrome.storage.local.set({ nightMode: isNight });

  // Tell the content script to update immediately
  chrome.tabs.query({ url: "*://*.travian.com/*" }).then((tabs) => {
    for (let tab of tabs) {
      chrome.tabs.sendMessage(tab.id, { nightMode: isNight });
    }
  });
});
