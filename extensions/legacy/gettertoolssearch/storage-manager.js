// storage-manager.js - Centralized storage access

const browser = globalThis.browser ?? chrome;

/**
 * Generic storage getter
 */
export async function getStorageValues(keys) {
  try {
    return await browser.storage.local.get(keys);
  } catch (error) {
    console.error("Storage get error:", error);
    return {};
  }
}

/**
 * Generic storage setter
 */
export async function setStorageValues(items) {
  try {
    await browser.storage.local.set(items);
  } catch (error) {
    console.error("Storage set error:", error);
  }
}

/**
 * Removes storage values
 */
export async function removeStorageValues(keys) {
  try {
    await browser.storage.local.remove(keys);
  } catch (error) {
    console.error("Storage remove error:", error);
  }
}

/**
 * Saves filter configuration
 */
export function saveFilterConfig({ allianceMode, alliance, maxPop1d, minRange }) {
  return setStorageValues({
    gtExtAllianceMode: allianceMode,
    gtExtAlliance: alliance,
    gtExtMaxPop1d: maxPop1d,
    gtExtMinRange: minRange,
  });
}

/**
 * Loads filter configuration
 */
export async function loadFilterConfig() {
  const data = await getStorageValues([
    "gtExtAllianceMode",
    "gtExtAlliance",
    "gtExtMaxPop1d",
    "gtExtMinRange",
  ]);

  return {
    allianceMode: data.gtExtAllianceMode || "exclude",
    alliance: data.gtExtAlliance || "",
    maxPop1d: data.gtExtMaxPop1d ?? "",
    minRange: data.gtExtMinRange ?? "",
  };
}

/**
 * Saves user settings
 */
export function saveUserSettings({ background, concurrency }) {
  return setStorageValues({
    settingBackground: background,
    settingConcurrency: concurrency,
  });
}

/**
 * Loads user settings
 */
export async function loadUserSettings() {
  const data = await getStorageValues(["settingBackground", "settingConcurrency"]);

  return {
    background: data.settingBackground ?? false,
    concurrency: data.settingConcurrency ?? 3,
  };
}
