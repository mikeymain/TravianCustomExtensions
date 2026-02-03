const toggle = document.getElementById('toggleNight');

// Load current state
browser.storage.local.get('nightMode').then((res) => {
  toggle.checked = res.nightMode || false;
});

// Save state and notify tabs
toggle.addEventListener('change', () => {
  const isNight = toggle.checked;
  browser.storage.local.set({ nightMode: isNight });
  
  // Tell the content script to update immediately
  browser.tabs.query({url: "*://*.travian.com/*"}).then((tabs) => {
    for (let tab of tabs) {
      browser.tabs.sendMessage(tab.id, { nightMode: isNight });
    }
  });
});