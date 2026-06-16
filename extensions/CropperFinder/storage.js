const CropStorage = (function () {
  const browser = globalThis.browser ?? chrome;

  function _key(sub) {
    return "cf_" + (sub ? sub + "_" : "") + location.hostname;
  }

  function _load(k) {
    return browser.storage.local.get(k).then(function (result) {
      return (result && result[k]) || null;
    });
  }

  function save(croppers, oases) {
    browser.storage.local.set({
      [_key()]: { croppers, oases: oases || [], timestamp: Date.now() },
    });
  }

  function load() {
    return _load(_key());
  }

  function clear() {
    browser.storage.local.remove(_key());
  }

  function saveSettings(settings) {
    browser.storage.local.set({ [_key("settings")]: settings });
  }

  function loadSettings() {
    return _load(_key("settings"));
  }

  function saveSeenBlocks(blocks) {
    browser.storage.local.set({ [_key("seen")]: blocks });
  }

  function loadSeenBlocks() {
    const k = _key("seen");
    return browser.storage.local.get(k).then(function (result) {
      const val = result && result[k];
      return val && val.length > 0 ? val : null;
    });
  }

  return {
    save,
    load,
    clear,
    saveSettings,
    loadSettings,
    saveSeenBlocks,
    loadSeenBlocks,
  };
})();
