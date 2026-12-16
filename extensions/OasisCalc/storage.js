/**
 * storage.js — browser.storage.local persistence and DB/settings UI modals
 */

// INVARIANT: saveDatabase() must never run before loadDatabase() resolves.
// bridge.js intercepts tiles immediately at page load — if a tile batch arrives
// before the async load completes, saveDatabase() would persist a near-empty
// knownOases, wiping all stored oases. Set true only inside loadDatabase().then().
let _dbLoaded = false;

// INVARIANT: saveScanData() must never run before loadScanData() resolves.
// Same race: early tile batches would persist an empty resultsMap over history.
let _scanLoaded = false;

let _scanSaveTimer = 0;
let _scanSavePending = false;
// Another map tab may have saved fresher scans; merge by newest scannedAt
// instead of overwriting storage with this tab's whole list. Oases resolved
// here as occupied/empty are dropped. merge=false is the unload fallback,
// where an async read-then-write may not finish.
function writeScanData(merge = true) {
  clearTimeout(_scanSaveTimer);
  _scanSavePending = false;
  const snapshot = Array.from(resultsMap.entries());
  const resolved = new Set(resolvedOases);
  const save = (entries) => browser.storage.local.set({ [SCAN_DATA_KEY]: entries });
  if (!merge) return save(snapshot);
  return browser.storage.local.get(SCAN_DATA_KEY).then((data) => {
    const merged = new Map();
    for (const entry of Array.isArray(data?.[SCAN_DATA_KEY]) ? data[SCAN_DATA_KEY] : []) {
      if (Array.isArray(entry) && entry[1]) merged.set(entry[0], entry[1]);
    }
    for (const key of resolved) if (!resultsMap.has(key)) merged.delete(key);
    for (const [key, scan] of snapshot) {
      if (!(merged.get(key)?.scannedAt > scan.scannedAt)) merged.set(key, scan);
    }
    return save(Array.from(merged.entries()));
  }).catch(() => save(snapshot));
}
function saveScanData() {
  // INVARIANT: never remove this guard — see learnings.md storage-corruption entries
  if (!_scanLoaded) return;
  clearTimeout(_scanSaveTimer);
  _scanSavePending = true;
  _scanSaveTimer = setTimeout(() => writeScanData(), 2000);
}
// Leaving the map within the debounce window must not drop the latest scan.
function flushScanData(merge = true) {
  if (_scanLoaded && _scanSavePending) writeScanData(merge);
}
window.addEventListener?.("pagehide", () => flushScanData(false));
document.addEventListener?.("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushScanData();
});

function loadScanData() {
  _scanLoaded = false;
  return browser.storage.local.get(SCAN_DATA_KEY).then((data) => {
    if (data && data[SCAN_DATA_KEY]) {
      // Merge into resultsMap — do not replace. Live tile data may have already
      // arrived; replacing would discard it.
      for (const entry of Array.isArray(data[SCAN_DATA_KEY]) ? data[SCAN_DATA_KEY] : []) {
        if (!Array.isArray(entry)) continue;
        const [k, v] = entry;
        if (!v || !Number.isSafeInteger(v.x) || !Number.isSafeInteger(v.y) ||
            k !== `${v.x}|${v.y}` || !Array.isArray(v.animals) || !v.animals.length ||
            !v.animals.every(a => a && Number.isInteger(a.id) && ANIMAL_STATS[a.id] && Number.isSafeInteger(a.count) && a.count > 0)) continue;
        if (!resultsMap.has(k) && !resolvedOases.has(k)) resultsMap.set(k, v);
      }
      if (resultsMap.size > 0) {
        log(`Restored ${resultsMap.size} results.`);
        renderResults();
      }
    }
    _scanLoaded = true;
    saveScanData();
  });
}

function loadDatabase() {
  _dbLoaded = false;
  return browser.storage.local.get(STORAGE_KEY).then((data) => {
    if (data && data[STORAGE_KEY]) {
      // Merge — do not replace. Live tile batches may have already populated
      // knownOases before this resolves; replacing would wipe them.
      for (const k of Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : []) {
        if (typeof k === "string" && /^-?\d+\|-?\d+$/.test(k)) knownOases.add(k);
      }
      updateDBCount();
    }
    _dbLoaded = true;
    saveDatabase();
  });
}

function saveDatabase() {
  // INVARIANT: never remove this guard — see learnings.md storage-corruption entries
  if (!_dbLoaded) return;
  const obj = {};
  obj[STORAGE_KEY] = Array.from(knownOases);
  browser.storage.local.set(obj);
  updateDBCount();
}

// Oasis bonuses never change, so unlike the DB and scan data they are merged
// into storage on write instead of loaded first: there is no load race to
// guard. Saved once per map response rather than debounced — continuous
// panning kept resetting a debounce, so leaving the map right after a pan
// lost everything. Writes are chained so back-to-back responses can't each
// merge into the same stale copy and drop the other's finds.
let _bonusWrite = Promise.resolve();
function saveOasisBonuses(batch) {
  _bonusWrite = _bonusWrite
    .then(() => browser.storage.local.get(BONUS_KEY))
    .then((data) => {
      const stored = data?.[BONUS_KEY] || {};
      if (Object.keys(batch).every(k => stored[k] === batch[k])) return;
      return browser.storage.local.set({ [BONUS_KEY]: { ...stored, ...batch } });
    })
    .catch(() => {});
  return _bonusWrite;
}

// Same merge-on-write as bonuses. A null value removes an oasis that is free
// again, so the occupied filter only lists oases last seen owned.
let _occupiedWrite = Promise.resolve();
function saveOccupiedOases(changes) {
  _occupiedWrite = _occupiedWrite
    .then(() => browser.storage.local.get(OCCUPIED_KEY))
    .then((data) => {
      const next = { ...(data?.[OCCUPIED_KEY] || {}) };
      for (const [k, v] of Object.entries(changes)) {
        if (v) next[k] = v;
        else delete next[k];
      }
      return browser.storage.local.set({ [OCCUPIED_KEY]: next });
    })
    .catch(() => {});
  return _occupiedWrite;
}

function clearDatabase() {
  if (confirm("Delete entire database?")) {
    knownOases.clear();
    saveDatabase();
    log("Database wiped.");
  }
}

function updateDBCount() {
  const el = document.getElementById("_vpdb-count");
  if (el) el.innerText = `${knownOases.size} stored`;
  const modalCount = document.getElementById("_vpmodal-count");
  if (modalCount) modalCount.innerText = `${knownOases.size} stored`;
}

// Routes Travian serves the rally point on (legacy and current).
const RALLY_PATHS = ["/build.php", "/building"];

// Stored per-village records (troops, smithy) are keyed by village id, because
// two villages can share a name. Records saved before that were keyed by name.
function villageRecordKey(village) {
  return village.did ? String(village.did) : village.name;
}

function readVillageRecord(map, village) {
  if (!map) return undefined;
  if (village.did && map[village.did] !== undefined) return map[village.did];
  // A name only identifies the village while no other village shares it.
  const sameName = getVillages().filter((v) => v.name === village.name).length;
  return sameName <= 1 ? map[village.name] : undefined;
}

// Id of the village the fetched page was rendered for, from its sidebar list.
// Null when the page has no list or marks no village as active.
function renderedVillageDid(doc) {
  const entries = doc.querySelectorAll(
    "#sidebarBoxVillagelist .listEntry, #sidebarBoxVillageList .listEntry, .villageList .listEntry",
  );
  for (const entry of entries) {
    if (!entry.classList.contains("active") && !entry.querySelector(".active")) continue;
    const href = entry.querySelector("a[href]")?.getAttribute("href") || "";
    const m = href.match(/newdid=(\d+)|\/village\/(\d+)/);
    if (m) return m[1] || m[2];
  }
  return null;
}

// A redirect can drop newdid and serve the village that was already active,
// whose troops would then be stored under the requested one.
function isOtherVillage(doc, did) {
  const rendered = renderedVillageDid(doc);
  return !!did && !!rendered && rendered !== String(did);
}

async function fetchVillageTroops(did) {
  const base = "/build.php?gid=16&tt=1&filter=3";
  const url = did ? `${base}&newdid=${did}` : base;
  const res = await fetch(url, { credentials: "include" });
  // An error page or a redirect away from the rally point (e.g. to the login
  // page) must not be read as "no troops" and overwrite the stored counts.
  // Travian now redirects /build.php?gid=16 to /building?id=16, so both
  // routes are accepted; the page content decides whether it is the rally point.
  const finalPath = res.url ? new URL(res.url).pathname : "";
  if (!res.ok || (finalPath && !RALLY_PATHS.includes(finalPath))) {
    throw new Error(
      `Troops page unavailable (status ${res.status}, landed on ${finalPath || "?"})`,
    );
  }
  const text = await res.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, "text/html");

  if (!doc.querySelector("#build.gid16")) {
    throw new Error("Troops page unavailable (no rally point on the returned page)");
  }
  if (isOtherVillage(doc, did)) {
    throw new Error("Troops page unavailable (the game served another village)");
  }

  const troops = {};

  // Find the "Own troops" section: thead with link to /profile/, followed by tbody.units rows
  // Row #unitRowAtTown has unit icons (img.unit.u1 .. u10), next tbody.units.last has counts
  const iconRow = doc.getElementById("unitRowAtTown");
  if (!iconRow) return troops;

  // Map column index → unit id from the icon row
  const colMap = [];
  iconRow.querySelectorAll("td.uniticon").forEach((td, idx) => {
    const img = td.querySelector("img.unit");
    if (!img) return;
    const m = img.className.match(/\bu(\d+)\b/);
    if (m) colMap[idx] = parseInt(m[1], 10);
  });

  // The count row is in the next tbody.units.last
  const countRow = iconRow
    .closest("tbody")
    ?.nextElementSibling?.querySelector("tr");
  if (!countRow) return troops;

  countRow.querySelectorAll("td.unit").forEach((td, idx) => {
    const uX = colMap[idx];
    if (!uX || uX > 80) return;
    const num = parseInt(td.textContent.replace(/\D/g, ""), 10);
    if (!isNaN(num) && num > 0) {
      troops[troopStorageKey(uX)] = num;
    }
  });

  return troops;
}

/**
 * Reads the per-unit upgrade levels off the village smithy page (gid=13).
 * Returns null when the levels can't be read — no smithy in this village, or
 * the page didn't parse — so callers leave any stored levels alone rather than
 * zeroing them out.
 * @param {string|number} did - village id, or falsy for the active village
 * @returns {Promise<Object<string, number>|null>} unit id ("u1") → level
 */
async function fetchVillageSmithy(did) {
  const base = "/build.php?gid=13";
  const url = did ? `${base}&newdid=${did}` : base;
  const res = await fetch(url, { credentials: "include" });
  const text = await res.text();
  const doc = new DOMParser().parseFromString(text, "text/html");
  // Another village's levels must not be stored under this one.
  if (isOtherVillage(doc, did)) return null;

  const container = doc.getElementById("build") || doc;
  const levels = {};

  container.querySelectorAll("img.unit").forEach((img) => {
    const m = img.className.match(/\bu(\d+)\b/);
    if (!m) return;
    const uX = parseInt(m[1], 10);
    if (!uX || uX > 80) return;

    // Walk up from the icon to the unit's card and take the level shown there.
    // Units still at level 0 render no level marker, so they stay absent and
    // fall back to 0 on prefill.
    let node = img.parentElement;
    for (let depth = 0; depth < 4 && node; depth++) {
      const lvlEl = node.querySelector(".level, .unitLevel");
      if (lvlEl) {
        const num = parseInt(lvlEl.textContent.replace(/\D/g, ""), 10);
        if (!isNaN(num)) {
          levels[`u${uX}`] = Math.max(0, Math.min(20, num));
          return;
        }
      }
      node = node.parentElement;
    }
  });

  // Nothing parsed means no smithy here, or markup we don't recognise. Either
  // way, report failure so hand-entered levels survive rather than being
  // silently reset to 0.
  return Object.keys(levels).length ? levels : null;
}

// Own troops of every village wherever they are (home, raiding, returning,
// reinforcing), from the villages overview. Null when the page is unavailable,
// for example without Travian Plus.
async function fetchOwnTroopTotals() {
  const res = await fetch("/village/statistics/troops/own", { credentials: "include" });
  if (!res.ok) return null;
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  const table = doc.getElementById("troops");
  if (!table) return null;
  const units = [...(table.querySelector("thead tr")?.children || [])].slice(1)
    .map((cell) => parseInt(cell.querySelector(".unit")?.className.match(/\bu(\d+)\b/)?.[1], 10));
  const totals = {};
  table.querySelectorAll("tbody tr").forEach((row) => {
    const link = row.querySelector("td.villageName a[href]");
    const did = link?.getAttribute("href").match(/newdid=(\d+)/)?.[1];
    if (!did) return;
    const counts = {};
    [...row.children].slice(1).forEach((cell, i) => {
      const uX = units[i];
      const num = parseInt(cell.textContent.replace(/\D/g, ""), 10);
      if (uX > 0 && uX <= 80 && num > 0) counts[troopStorageKey(uX)] = num;
    });
    totals[did] = counts;
  });
  return Object.keys(totals).length ? totals : null;
}

async function fetchAndStoreTroops() {
  const btn = document.getElementById("_vpfetch-troops");
  try {
    const village = getActiveVillage();
    if (!village) return;
    // Without an id the request returns whichever village the game has
    // active, which is only this one when the sidebar marks it active.
    if (!village.did && !village.active) {
      throw new Error("Village id not found; switch to this village first");
    }

    // Loading feedback while the village-overview fetch is in flight
    if (btn) {
      btn.textContent = "Fetching…";
      btn.disabled = true;
    }

    const troops = await fetchVillageTroops(village.did);
    const smithy = await fetchVillageSmithy(village.did);
    const totals = await fetchOwnTroopTotals().catch((err) => {
      log(`Troop totals unavailable: ${err?.message || err}`);
      return null;
    });

    // Merge into existing map so other villages' stored data is preserved
    const key = villageRecordKey(village);
    const data = await browser.storage.local.get([TROOPS_KEY, SMITHY_KEY]);
    const troopsMap = data[TROOPS_KEY] || {};
    troopsMap[key] = troops;
    const obj = {};
    obj[TROOPS_KEY] = troopsMap;

    if (smithy) {
      const smithyMap = data[SMITHY_KEY] || {};
      smithyMap[key] = smithy;
      obj[SMITHY_KEY] = smithyMap;
    }
    if (totals) obj[TOTALS_KEY] = totals;
    await browser.storage.local.set(obj);

    await prefillTroopsFromStorage(village);
    if (btn) btn.textContent = "Fetched ✓";
  } catch (err) {
    const reason = err?.message || String(err);
    log(`Fetch Troops failed: ${reason}`);
    if (btn) {
      btn.textContent = "Failed";
      btn.title = reason;
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      setTimeout(() => {
        if (btn) btn.textContent = "Fetch Troops";
      }, 1800);
    }
  }
}

// Persisted text/number inputs and selects. _vpcoords is saved but not
// restored on load — village auto-detection repopulates it.
const SETTING_FIELDS = [
  "_vpradius",
  "_vpdb-radius",
  "_vpdb-min",
  "_vphero-off",
  "_vpdmg-red",
  "_vphero-mounted",
  "_vpmax-hp",
  "_vpmax-troops",
  "_vpts-lvl",
  "_vpspeed",
  "_vpcoords",
  "_vpmode",
  "_vpsort-order",
  "_vphero-map",
  "_vprisk",
];

// Settings are stored as one object, so a save before this tab has loaded
// them, or from a tab still showing older values, would overwrite every
// setting. Saves wait for the load, and other tabs' saves are applied here.
let _settingsLoaded = false;
let _lastSettingsJSON = null;
// Last stored settings. A save starts from them, so a field whose control is
// missing or has no valid choice yet keeps its stored value, not a default.
let _lastSettings = {};
// Saves this tab wrote whose storage.onChanged echo has not arrived. Echoes
// can lag behind newer local edits; applying one would revert those edits.
const _pendingOwnSaves = [];
const MAX_PENDING_OWN_SAVES = 50;
// Village (record key) the troop and smithy inputs currently show. Smithy
// levels are saved only for it, so they never land under a village that was
// just selected while the inputs still hold the previous one's levels.
let _troopInputsKey = null;

// A select with no matching option reads "" and must not replace a saved choice.
function hasChoice(el) {
  return !(el.tagName === "SELECT" && !el.value);
}

function saveSettings() {
  if (!_settingsLoaded) return;
  const settings = { ..._lastSettings };
  SETTING_FIELDS.forEach((id) => {
    const el = document.getElementById(id);
    if (el && hasChoice(el)) settings[id] = el.value;
  });

  const heroCheck = document.getElementById("_vptroop-hero");
  if (heroCheck) settings["_vptroop-hero"] = heroCheck.checked;
  const unitsBox = document.getElementById("_vpunits-box");
  if (unitsBox) settings["_vpunits-open"] = unitsBox.open;
  const escortCheck = document.getElementById("_vpescort-enabled");
  if (escortCheck) settings["_vpescort-enabled"] = escortCheck.checked;
  const escortUnit = document.getElementById("_vpescort-unit");
  if (escortUnit && hasChoice(escortUnit)) settings["_vpescort-unit"] = escortUnit.value;

  const activeTab = document.querySelector("._vptab.active")?.dataset.tab;
  if (activeTab) settings["_vpactive-tab"] = activeTab;

  // Density is a panel class, not an input — persist it explicitly.
  settings["_vpdensity"] = getDensity();

  // Persist the dragged panel position (set as inline left/top while dragging).
  const panel = document.getElementById("_vppanel");
  if (panel && panel.style.left) {
    settings["_vppos"] = { left: panel.style.left, top: panel.style.top };
  }

  const previewUnit = document.getElementById("_vppreview-unit");
  if (previewUnit && hasChoice(previewUnit)) settings["_vppreview-unit"] = previewUnit.value;

  settings["_vpdisabled-units"] = Array.from(disabledUnits);

  const tribeId = detectTribe();
  if (tribeId && TROOP_DATA[tribeId]) {
    TROOP_DATA[tribeId].units.forEach((unit) => {
      const el = document.getElementById(`_vptroop-${unit.id}`);
      if (el) settings[`_vptroop-${unit.id}`] = el.value;
    });
  }

  const json = JSON.stringify(settings);
  if (json !== _lastSettingsJSON) {
    _lastSettingsJSON = json;
    _lastSettings = settings;
    _pendingOwnSaves.push(json);
    if (_pendingOwnSaves.length > MAX_PENDING_OWN_SAVES) _pendingOwnSaves.shift();
    browser.storage.local.set({ [SETTINGS_KEY]: settings }).catch((err) => {
      const at = _pendingOwnSaves.indexOf(json);
      if (at >= 0) _pendingOwnSaves.splice(at, 1);
      log(`Settings not saved: ${err?.message || err}`);
    });
  }

  // Save smithy levels per village
  saveSmithyForCurrentVillage();
}

function saveSmithyForCurrentVillage() {
  const tribeId = detectTribe();
  if (!tribeId || !TROOP_DATA[tribeId]) return;

  const matched = getActiveVillage();
  if (!matched) return;
  const key = villageRecordKey(matched);
  if (key !== _troopInputsKey) return;

  const smithyLevels = {};
  TROOP_DATA[tribeId].units.forEach((unit) => {
    const el = document.getElementById(`_vpsmithy-${unit.id}`);
    if (el) smithyLevels[unit.id] = el.value;
  });

  browser.storage.local.get(SMITHY_KEY).then((data) => {
    const allSmithy = data[SMITHY_KEY] || {};
    allSmithy[key] = smithyLevels;
    const obj = {};
    obj[SMITHY_KEY] = allSmithy;
    browser.storage.local.set(obj);
  });
}

function loadSettings() {
  return browser.storage.local
    .get(SETTINGS_KEY)
    .then((data) => {
      // A failed read leaves saves off, so stored settings are never replaced
      // by the panel's defaults.
      _settingsLoaded = true;
      const settings = data?.[SETTINGS_KEY];
      if (settings) {
        _lastSettingsJSON = JSON.stringify(settings);
        _lastSettings = settings;
        applySettings(settings);
      }
      // Prefill troop inputs and smithy levels from stored data for the active village
      const matched = getActiveVillage();
      if (matched) prefillTroopsFromStorage(matched);
    });
}

// A save from another tab updates this tab's panel, so this tab's next save
// does not write its older values back.
browser.storage.onChanged?.addListener((changes, area) => {
  if (area !== "local" || !_settingsLoaded || !changes[SETTINGS_KEY]) return;
  const settings = changes[SETTINGS_KEY].newValue;
  if (!settings) return;
  const json = JSON.stringify(settings);
  const own = _pendingOwnSaves.indexOf(json);
  if (own >= 0) {
    _pendingOwnSaves.splice(own, 1);
    return;
  }
  if (json === _lastSettingsJSON) return;
  _lastSettingsJSON = json;
  _lastSettings = settings;
  applySettings(settings);
  renderResults();
});

function applySettings(settings) {
  // Restore all settings except coords — active village detection handles that
  SETTING_FIELDS.forEach((id) => {
    if (id === "_vpcoords") return;
    const el = document.getElementById(id);
    if (el && settings[id] !== undefined) el.value = settings[id];
  });

  const heroCheck = document.getElementById("_vptroop-hero");
  if (heroCheck && settings["_vptroop-hero"] !== undefined)
    heroCheck.checked = settings["_vptroop-hero"];
  const unitsBox = document.getElementById("_vpunits-box");
  if (unitsBox && settings["_vpunits-open"] !== undefined) unitsBox.open = !!settings["_vpunits-open"];
  const escortCheck = document.getElementById("_vpescort-enabled");
  if (escortCheck) escortCheck.checked = !!settings["_vpescort-enabled"];

  const savedTab = settings["_vpactive-tab"] || "hero";
  document.querySelectorAll("._vptab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === savedTab);
    t.setAttribute("aria-selected", String(t.dataset.tab === savedTab));
  });
  document.getElementById("_vptab-hero").style.display =
    savedTab === "hero" ? "" : "none";
  document.getElementById("_vptab-troops").style.display =
    savedTab === "troops" ? "" : "none";
  setPanelTab(savedTab);

  const previewUnit = document.getElementById("_vppreview-unit");
  if (previewUnit && settings["_vppreview-unit"])
    previewUnit.value = settings["_vppreview-unit"];
  const escortUnit = document.getElementById("_vpescort-unit");
  if (escortUnit && settings["_vpescort-unit"]) escortUnit.value = settings["_vpescort-unit"];

  // Restore disabled units and reflect them on the (already built) unit grid
  if (Array.isArray(settings["_vpdisabled-units"])) {
    disabledUnits = new Set(settings["_vpdisabled-units"]);
    document.querySelectorAll("._vpunit-cell").forEach((cell) => {
      cell.classList.toggle(
        "unit-disabled",
        disabledUnits.has(cell.dataset.unitId),
      );
    });
  }

  // Restore density (panel class) and sync the mode segmented buttons + hero summary
  setDensity(settings["_vpdensity"] || "normal");
  updateModeButtons();
  updateHeroSummary();

  // Restore a previously dragged panel position
  if (settings["_vppos"]) {
    const panel = document.getElementById("_vppanel");
    if (panel) {
      panel.style.left = settings["_vppos"].left;
      panel.style.top = settings["_vppos"].top;
      panel.style.right = "auto";
    }
  }
}
