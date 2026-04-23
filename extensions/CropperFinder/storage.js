/**
 * storage.js — Persist cropper data per server using chrome.storage.local.
 */
const CropStorage = (function () {
  const browser = globalThis.browser ?? chrome;
  const _prefix = "cf_";

  function _key() {
    return _prefix + location.hostname;
  }

  /**
   * Save cropper and oasis data to storage.
   * @param {Array} croppers
   * @param {Array} [oases]
   */
  function save(croppers, oases) {
    const data = {};
    data[_key()] = {
      croppers: croppers,
      oases: oases || [],
      timestamp: Date.now(),
    };
    browser.storage.local.set(data);
  }

  /**
   * Load cropper list from storage.
   * @returns {Promise<{croppers: Array, timestamp: number}|null>}
   */
  function load() {
    const k = _key();
    return browser.storage.local.get(k).then(function (result) {
      if (result && result[k]) return result[k];
      return null;
    });
  }

  /**
   * Clear stored croppers for current server.
   */
  function clear() {
    browser.storage.local.remove(_key());
  }

  function _settingsKey() {
    return _prefix + "settings_" + location.hostname;
  }

  /**
   * Save UI settings (filter, sort, freeOnly, greyZone, minBonus).
   */
  function saveSettings(settings) {
    const data = {};
    data[_settingsKey()] = settings;
    browser.storage.local.set(data);
  }

  /**
   * Load UI settings.
   * @returns {Promise<{filter: string, sortBy: string, freeOnly: boolean, greyZone: string}|null>}
   */
  function loadSettings() {
    const k = _settingsKey();
    return browser.storage.local.get(k).then(function (result) {
      if (result && result[k]) return result[k];
      return null;
    });
  }

  function _seenKey() {
    return _prefix + "seen_" + location.hostname;
  }

  /**
   * Save seen block coordinates [[bx,by], ...] to storage.
   * @param {Array} blocks
   */
  function saveSeenBlocks(blocks) {
    const data = {};
    data[_seenKey()] = blocks;
    browser.storage.local.set(data);
  }

  /**
   * Load seen blocks from storage.
   * @returns {Promise<Array|null>}
   */
  function loadSeenBlocks() {
    const k = _seenKey();
    return browser.storage.local.get(k).then(function (result) {
      if (result && result[k] && result[k].length > 0) return result[k];
      return null;
    });
  }

  return {
    save: save,
    load: load,
    clear: clear,
    saveSettings: saveSettings,
    loadSettings: loadSettings,
    saveSeenBlocks: saveSeenBlocks,
    loadSeenBlocks: loadSeenBlocks,
  };
})();
