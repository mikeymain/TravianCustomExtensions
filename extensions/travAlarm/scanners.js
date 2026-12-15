/**
 * TRAVIAN WATCHMAN PRO - SCANNERS
 */

// ==========================================
// SCAN UTILITIES
// ==========================================

/** Extracts a village name from a table row, checking .vil then td:first-child. */
function getVillageNameFromRow(row) {
  const vilCell =
    row.querySelector(".vil") || row.querySelector("td:first-child");
  if (!vilCell) return "Village";
  const a = vilCell.querySelector("a");
  return cleanText((a ?? vilCell).innerText);
}

// Building pages: build.php was renamed to /building (resource fields: /slot).
function isBuildingPage() {
  return /^\/(build\.php|building|slot)$/.test(window.location.pathname);
}

function isResourcesPage() {
  const href = window.location.href;
  const search = window.location.search;
  return (
    href.includes("/village/statistics/resources") ||
    (href.includes("dorf3.php") &&
      (search.includes("s=0") || !search.includes("s=")))
  );
}

/** Calls fn(...args) swallowing any thrown error — scan errors are non-critical. */
function tryScan(fn, ...args) {
  try {
    return fn(...args);
  } catch {
    return null;
  }
}

// ==========================================
// CORE LOGIC: MAIN SCAN LOOP
// ==========================================

function scan() {
  if (typeof timerWidget !== "undefined" && timerWidget) {
    const isMap = /^\/(karte\.php|map)$/.test(window.location.pathname);
    const isFull =
      new URLSearchParams(window.location.search).get("fullscreen") === "1";
    timerWidget.style.display = isMap && isFull ? "none" : "";
  }

  try {
    const villageMap = scanVillages();
    const activeVillage = getActiveVillageName();
    const found = [];
    let matchedBuildingIds = null;

    scanProduction(activeVillage);

    const scanResult = tryScan(scanBuildings, activeVillage);
    if (scanResult) {
      found.push(...scanResult.newBuildings);
      matchedBuildingIds = scanResult.matchedIds;
    }

    const resStatus = tryScan(scanResources);
    if (resStatus && resStatus.length > 0) found.push(...resStatus);

    // Deep Attack Scanner
    tryScan(scanForSidebarAttacksAndFetch);

    // Training queue on-page trigger
    const isTrainingStatsPage = window.location.pathname.includes(
      "/village/statistics/troops/training",
    );
    const isTrainingBuildingPage =
      isBuildingPage() &&
      !!document.querySelector(".trainBuilding");
    if (isTrainingStatsPage || isTrainingBuildingPage) {
      tryScan(fetchTrainingData);
    }

    // Settler/Chieftain training on-page trigger (Residence/Palace only —
    // expansion units never appear on the troops training statistics page)
    if (isBuildingPage()) {
      tryScan(scanTrainingBuilding, activeVillage);
      tryScan(scanSettlerTraining, activeVillage);
      tryScan(scanResearch, activeVillage);
      tryScan(scanTownHall, activeVillage);
    }

    // Celebrations on-page trigger
    const isCpPage =
      window.location.href.includes("/village/statistics/culturepoints") ||
      (window.location.href.includes("dorf3.php") &&
        window.location.search.includes("s=2"));
    if (isCpPage) tryScan(fetchCelebrationsData);

    // Storage on-page trigger
    if (isResourcesPage()) tryScan(fetchWarehouseData);

    if (matchedBuildingIds) handleQueueCleanup(matchedBuildingIds, activeVillage);
    if (found.length > 0)
      api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: found });
  } catch {}
}

// ==========================================
// SCANNERS
// ==========================================

function scanProduction(activeVillage) {
  if (!/^\/(dorf1\.php|resources)$/.test(window.location.pathname)) return;
  const table = document.getElementById("production");
  if (!table) return;
  const rows = table.querySelectorAll("tbody tr");
  let total = 0;
  const prodMap = { w: 0, c: 0, i: 0, cr: 0 };
  rows.forEach((row) => {
    const numCell = row.querySelector(".num");
    if (numCell) {
      const val = parseInt(
        numCell.innerText.replace("−", "-").replace(/[^0-9-]/g, ""),
        10,
      );
      if (!isNaN(val)) {
        total += val;
        if (row.querySelector(".r1") || row.querySelector(".wood"))
          prodMap.w = val;
        else if (row.querySelector(".r2") || row.querySelector(".clay"))
          prodMap.c = val;
        else if (row.querySelector(".r3") || row.querySelector(".iron"))
          prodMap.i = val;
        else if (row.querySelector(".r4") || row.querySelector(".crop"))
          prodMap.cr = val;
      }
    }
  });
  if (activeVillage) {
    writeProdCache(`${serverTag}_${activeVillage}`, total, prodMap);
  }
}

function scanResources() {
  if (!isResourcesPage()) return [];

  let newAlarms = [];
  const scannedVillages = new Set();
  const processResourceRow = (vName, cell, icon, name, type, emptyIcon, emptyName) => {
    if (!cell) return;
    let delay = 0;
    const timerSpan = cell.querySelector(".timer");
    if (timerSpan) {
      delay = (timerSpan.getAttribute("value") | 0) * 1000;
    } else {
      const text = cell.innerText.trim();
      if (/\d+:\d+:\d+/.test(text)) delay = parseSmartDuration(text);
    }
    // Travian prefixes depleting crop timers with U+2212 "−"; swap to the empty alarm
    const isDepleting = /^[−-]/.test(cell.innerText.trim());
    if (isDepleting && emptyName) {
      icon = emptyIcon || icon;
      name = emptyName;
    }
    const threshold = type === "storage" ? STORAGE_THRESHOLD : 7200000;
    if (delay > 0 && delay < threshold) {
      const alarmName = `${icon} ${name} | ${vName} ${serverTag}`;
      const newScheduledTime = Date.now() + delay;
      currentAlarms.forEach((a) => {
        if (
          a.name === alarmName &&
          Math.abs(a.scheduledTime - newScheduledTime) > 10000
        ) {
          api.runtime.sendMessage({
            type: "DELETE_ALARM",
            id: a.id,
            name: a.name,
          });
        }
      });
      newAlarms.push({ name: alarmName, delay: delay, customType: type });
    }
  };
  const warehouseTable = document.getElementById("warehouse");
  if (warehouseTable) {
    const rows = warehouseTable.querySelectorAll("tbody tr");
    rows.forEach((row) => {
      const cells = row.querySelectorAll("td");
      if (cells.length < 7) return;
      const vName = getVillageNameFromRow(row);
      scannedVillages.add(vName);
      processResourceRow(vName, cells[4], "📦", "Warehouse Full", "storage");
      processResourceRow(vName, cells[6], "📦", "Granary Full", "storage", "🌾", "Granary Empty");
    });
    performResourceCleanup(scannedVillages, newAlarms);
    return newAlarms;
  }
  const table =
    document.getElementById("overview") ||
    document.getElementById("resources") ||
    document.querySelector("#content table");
  if (!table) return [];
  const rows = table.querySelectorAll("tbody tr");
  rows.forEach((row) => {
    const vName = getVillageNameFromRow(row);
    scannedVillages.add(vName);
    const resTypes = [
      {
        icon: "🪵",
        name: "Wood",
        selectors: [".lum", ".r1", "td:nth-child(2)"],
      },
      {
        icon: "🧱",
        name: "Clay",
        selectors: [".clay", ".r2", "td:nth-child(3)"],
      },
      {
        icon: "🔩",
        name: "Iron",
        selectors: [".iron", ".r3", "td:nth-child(4)"],
      },
      {
        icon: "🌾",
        name: "Crop",
        selectors: [".crop", ".r4", "td:nth-child(5)"],
      },
    ];
    resTypes.forEach((type) => {
      let cell = row.querySelector(type.selectors[0]);
      if (!cell) cell = row.querySelector(type.selectors[1]);
      if (!cell && !row.querySelector(".lum"))
        cell = row.querySelector(type.selectors[2]);
      if (cell) {
        processResourceRow(vName, cell, type.icon, type.name, "resource");
      }
    });
  });
  performResourceCleanup(scannedVillages, newAlarms);
  return newAlarms;
}

function performResourceCleanup(scannedVillages, newAlarms) {
  const newAlarmNames = new Set(newAlarms.map((a) => a.name));
  const resourceIcons = ["📦", "🌾", "🪵", "🧱", "🔩"];
  currentAlarms.forEach((a) => {
    const isResourceAlarm =
      resourceIcons.some((icon) => a.name.includes(icon)) ||
      a.customType === "storage" ||
      a.name.includes("Full in") ||
      a.name.includes("Empty in");
    if (!isResourceAlarm) return;
    let belongsToScanned = false;
    for (const v of scannedVillages) {
      const marker = `| ${v} ${serverTag}`;
      if (a.name.includes(marker)) {
        belongsToScanned = true;
        break;
      }
    }
    if (belongsToScanned && !newAlarmNames.has(a.name)) {
      api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
    }
  });
}

function scanVillages() {
  const map = {};
  const items = document.querySelectorAll(
    ".villageList li, .villageList .listEntry",
  );
  items.forEach((item) => {
    const nameNode = item.querySelector(".name");
    const coordNode =
      item.querySelector(".coordinates.coordinatesWrapper") ||
      item.querySelector(".coordinatesGrid .coordinatesWrapper");

    // Populate Global Map
    const link = item.querySelector("a");
    let vid = null;
    if (link && link.href) {
      const match = link.href.match(/newdid=(\d+)/);
      if (match) vid = match[1];
    }
    // Fallback: Travian sidebar now exposes vid via `data-did` on the <li>
    // rather than `newdid=` in the href.
    if (!vid) vid = item.getAttribute("data-did") || null;
    if (nameNode && vid) {
      const vName = cleanText(nameNode.innerText);
      globalVillageMap[vid] = vName;
    }

    if (nameNode && coordNode) {
      const vName = cleanText(nameNode.innerText);
      const key = cleanCoords(coordNode.innerText.trim());
      map[key] = vName;
    }
  });
  return map;
}

function getActiveVillageName() {
  const activeNode =
    document.querySelector(".villageList .active .name") ||
    document.querySelector("#sidebarBoxVillagelist .active .name");
  return activeNode ? cleanText(activeNode.innerText) : "Village";
}

// Village views (dorf1/dorf2) render `.buildingList` only while something is
// being built. Once a fully loaded village view has no list, the queue is
// empty: every build finished early (gold "finish now"), was cancelled, or
// completed while the alarm was silenced.
function isVillageViewWithEmptyQueue() {
  const path = window.location.pathname;
  const isVillageView =
    (/^\/(dorf1\.php|resources)$/.test(path) && document.getElementById("resourceFieldContainer")) ||
    (/^\/(dorf2\.php|village)$/.test(path) && document.getElementById("villageContent"));
  return !!isVillageView && !document.querySelector(".buildingList");
}

function scanBuildings(activeVillage) {
  const buildingList = document.querySelector(".buildingList");
  if (!buildingList) {
    return isVillageViewWithEmptyQueue()
      ? { newBuildings: [], matchedIds: new Set() }
      : null;
  }
  const rows = buildingList.querySelectorAll("li, tr");
  const now = Date.now();
  const rawBuildings = [];
  let unreadableTimer = false;
  rows.forEach((row) => {
    const t = row.querySelector(".timer");
    // Master builder rows count down to "Start of construction" (waiting for
    // resources) inside .buildStart; they are not builds in progress.
    if (!t || row.classList.contains("masterBuilder") || t.closest(".buildStart")) return;
    // A timer without a numeric value used to become a 1.7 s "finished"
    // alarm. Skip the row, and skip cleanup below so its alarm survives.
    const seconds = parseInt(t.getAttribute("value"), 10);
    if (!Number.isFinite(seconds)) {
      unreadableTimer = true;
      return;
    }
    const txt = row.innerText;
    const match = txt.match(/(.*?)\s+Level\s+(\d+)/i);
    const bName = match
      ? cleanText(match[1])
      : cleanText(txt.split("Level")[0]);
    const bLevel = match ? match[2].trim() : "";
    const delayValue = seconds * 1000 + 1700;
    rawBuildings.push({
      bName,
      bLevel,
      baseName: `${bName} lvl ${bLevel} (${activeVillage}) ${serverTag}`,
      delay: delayValue,
      scheduledTime: now + delayValue,
    });
  });
  rawBuildings.sort((a, b) => a.scheduledTime - b.scheduledTime);
  const nameCounts = {};
  const processedBuildings = rawBuildings.map((b) => {
    if (!nameCounts[b.baseName]) nameCounts[b.baseName] = 0;
    nameCounts[b.baseName]++;
    let finalName = b.baseName;
    if (nameCounts[b.baseName] > 1)
      finalName = `${b.baseName} #${nameCounts[b.baseName]}`;
    return { ...b, name: finalName };
  });
  const newAlarms = [];
  const matchedIds = new Set();
  const usedAlarmIds = new Set();
  processedBuildings.forEach((pb) => {
    // Same-named builds finishing seconds apart (e.g. two Cranny lvl 1) all
    // fall inside the window; take the closest finish time, not the first
    // listed, so one build cannot claim the other's alarm and get it deleted.
    let bestMatch = null;
    let bestDiff = Infinity;
    currentAlarms.forEach((a) => {
      if (usedAlarmIds.has(a.id || a.name)) return;
      const timeDiff = Math.abs(a.scheduledTime - pb.scheduledTime);
      if (timeDiff > 20000 || timeDiff >= bestDiff) return;
      const looseStart = `${pb.bName} lvl `;
      const looseEnd = `(${activeVillage}) ${serverTag}`;
      if (
        a.name.startsWith(pb.baseName) ||
        (a.name.startsWith(looseStart) && a.name.includes(looseEnd))
      ) {
        bestMatch = a;
        bestDiff = timeDiff;
      }
    });
    if (bestMatch) {
      const uid = bestMatch.id || bestMatch.name;
      matchedIds.add(uid);
      usedAlarmIds.add(uid);
      if (bestMatch.name !== pb.name) {
        bestMatch.name = pb.name;
        api.runtime.sendMessage({
          type: "EDIT_ALARM",
          id: bestMatch.id,
          newName: pb.name,
        });
      }
    } else {
      newAlarms.push({ name: pb.name, delay: pb.delay });
    }
  });
  return { newBuildings: newAlarms, matchedIds: unreadableTimer ? null : matchedIds };
}

// Emojis used in non-building alarm types — skip these during building queue cleanup
const NON_BUILDING_EMOJIS = [
  "⚠️",
  "⚔️",
  "⭐",
  "🌾",
  "📦",
  "🪵",
  "🧱",
  "🔩",
  "🎓",
];

function trainingTimerMs(timer) {
  if (!timer) return 0;
  const text = cleanText(timer.textContent);
  if (text.includes(":")) return parseSmartDuration(text) ?? 0;
  return (Number(timer.getAttribute("value")) || 0) * 1000;
}

function readTrainingQueue(table) {
  const rows = [...table.querySelectorAll("tbody .dur .timer")]
    .map((timer) => {
      const desc = timer.closest("tr").querySelector(".desc");
      const text = cleanText((desc?.textContent || "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ""));
      const digits = text.match(/^\d+(?:[,.\s’']\d{3})*/)?.[0];
      return { count: Number(digits?.replace(/\D/g, "")), end: trainingTimerMs(timer) };
    })
    .filter(({ end }) => end > 0)
    .sort((a, b) => a.end - b.end);
  const delay = rows.at(-1)?.end ?? 0;
  if (!delay || rows.some(({ count }) => !Number.isSafeInteger(count) || count < 1)) {
    return { delay };
  }

  const next = trainingTimerMs(table.querySelector("tr.next .timer"));
  const unitBatches = rows.map(({ count, end }, i) => {
    // The first unit may already be partly trained. Later batches start
    // when the preceding batch ends.
    const interval = i === 0 && count > 1 && next > 0 && next < end
      ? (end - next) / (count - 1)
      : (end - (rows[i - 1]?.end ?? 0)) / count;
    return { count, endOffset: delay - end, interval: Math.max(1, interval) };
  });
  return { delay, unitBatches };
}

function refreshTrainingQueue(name, customType, queue) {
  const existing = currentAlarms.find((a) => a.name === name && a.customType === customType);
  if (existing && Math.abs(existing.scheduledTime - Date.now() - queue.delay) < 1500 &&
      JSON.stringify(existing.unitBatches) === JSON.stringify(queue.unitBatches)) return;
  api.runtime.sendMessage({
    type: "REFRESH_ALARMS",
    buildings: [{ name, customType, ...queue }],
  });
}

function scanTrainingBuilding(activeVillage) {
  const build = document.querySelector("#build");
  const gid = build?.className.match(/\bgid(\d+)\b/)?.[1];
  const building = TRAINING_BUILDING_NAMES[gid];
  if (!building || gid === "22") return;
  const table = build.querySelector("table.under_progress");
  if (!table) return;
  const queue = readTrainingQueue(table);
  if (queue.unitBatches) {
    refreshTrainingQueue(`🎓 ${building} (${activeVillage}) ${serverTag}`, "training", queue);
  }
}

// Expansion-unit queues are absent from the training overview, so they keep
// their own alarm type and stale-alarm cleanup.
function scanSettlerTraining(activeVillage) {
  const wrapper = document.querySelector(".trainExpansionUnits");
  if (!wrapper) return;

  const alarmName = `🎓 Settlers (${activeVillage}) ${serverTag}`;
  const table = wrapper.querySelector("table.under_progress");
  const queue = table && readTrainingQueue(table);
  if (queue?.unitBatches) {
    refreshTrainingQueue(alarmName, "settler", queue);
    return;
  }

  // Each queued batch row carries a cumulative .timer (seconds until that batch
  // finishes); the largest one is the whole queue's completion time.
  let maxSeconds = 0;
  wrapper.querySelectorAll("table.under_progress .timer").forEach((t) => {
    const s = trainingTimerMs(t) / 1000;
    if (s > maxSeconds) maxSeconds = s;
  });

  if (maxSeconds > 0) {
    api.runtime.sendMessage({
      type: "REFRESH_ALARMS",
      buildings: [
        { name: alarmName, delay: maxSeconds * 1000, customType: "settler" },
      ],
    });
    return;
  }

  // Empty queue on this village's Residence/Palace → drop a stale future alarm
  // for this village only (can't see other villages from here). Leave already-
  // fired alarms for the user to dismiss, matching the training cleanup.
  const now = Date.now();
  const existing = currentAlarms.find((a) => a.name === alarmName);
  if (existing && existing.scheduledTime - now > 10000) {
    api.runtime.sendMessage({
      type: "DELETE_ALARM",
      id: existing.id,
      name: existing.name,
    });
  }
}

// Academy research and Smithy upgrades only show their queue on the building
// page itself (the Smithy statistics page has no timers), so scan on-page.
// customType "research" keeps CLEAR_STALE_TRAINING from wiping these alarms.
const RESEARCH_BUILDINGS = { 13: "Smithy", 22: "Academy" };

// One queued research row → "Legionnaire" (Academy) or "Legionnaire lvl 2"
// (Smithy, the level being upgraded to). Unit name comes from the unit icon's
// alt/title when present, else the row text with the level stripped.
function describeResearchRow(row, withLevel) {
  const desc = row.querySelector(".desc") || row.querySelector("td");
  if (!desc) return "";
  const img = desc.querySelector("img.unit, i.unit, [class*='unit u']");
  const text = cleanText(desc.textContent);
  const iconName = cleanText(img?.getAttribute("alt") || img?.getAttribute("title") || "");
  const name = (iconName || text.replace(/\(?\s*(level|lvl|stufe|niveau)?\s*\d+\s*\)?/gi, ""))
    .replace(/[()]/g, "")
    .trim();
  if (!name) return "";
  if (!withLevel) return name;
  const level = text.replace(iconName, "").match(/\d+/)?.[0];
  return level ? `${name} lvl ${level}` : name;
}

function scanResearch(activeVillage) {
  const build = document.querySelector("#build");
  const gid = build?.className.match(/\bgid(\d+)\b/)?.[1];
  const label = RESEARCH_BUILDINGS[gid];
  if (!label) return;

  let maxSeconds = 0;
  const units = [];
  build
    .querySelectorAll(".under_progress .timer, .underProgress .timer")
    .forEach((t) => {
      const s = parseInt(t.getAttribute("value"), 10) || 0;
      if (s <= 0) return;
      if (s > maxSeconds) maxSeconds = s;
      const row = t.closest("tr");
      const unit = row ? describeResearchRow(row, label === "Smithy") : "";
      if (unit && !units.includes(unit)) units.push(unit);
    });

  const prefix = `🎓 ${label}`;
  const suffix = `(${activeVillage}) ${serverTag}`;
  const alarmName = units.length
    ? `${prefix}: ${units.join(", ")} ${suffix}`
    : `${prefix} ${suffix}`;

  // Drop this village's older alarm for the same building when the queue
  // changed (different units) or emptied early (e.g. finished with gold).
  currentAlarms
    .filter(
      (a) =>
        a.name !== alarmName &&
        a.name.startsWith(prefix) &&
        a.name.endsWith(suffix) &&
        a.customType === "research" &&
        a.scheduledTime - Date.now() > 10000,
    )
    .forEach((a) =>
      api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name }),
    );

  if (maxSeconds > 0) {
    api.runtime.sendMessage({
      type: "REFRESH_ALARMS",
      buildings: [
        { name: alarmName, delay: maxSeconds * 1000, customType: "research" },
      ],
    });
  }
}

// The Town Hall lists the running party and any queued one, each with a
// cumulative timer. The culture points statistics page only shows the total,
// so this is the one place that tells the parties apart. partyEnds lets the
// popup show how many parties remain and when the first one ends.
function scanTownHall(activeVillage) {
  const build = document.querySelector("#build.gid24");
  if (!build) return;

  const now = Date.now();
  const partyEnds = [...build.querySelectorAll(".under_progress .timer")]
    .map((t) => parseInt(t.getAttribute("value"), 10) || 0)
    .filter((s) => s > 0)
    .sort((a, b) => a - b)
    .map((s) => now + s * 1000);

  const alarmName = `🎉 Celebrations Ends In | ${activeVillage} ${serverTag}`;
  if (partyEnds.length > 0) {
    api.runtime.sendMessage({
      type: "REFRESH_ALARMS",
      buildings: [
        {
          name: alarmName,
          delay: partyEnds.at(-1) - now,
          customType: "culture",
          partyEnds,
        },
      ],
    });
    return;
  }

  // No party running here (finished with gold or cancelled): drop this
  // village's future alarm. A fired alarm stays for the user to dismiss.
  const existing = currentAlarms.find((a) => a.name === alarmName);
  if (existing && existing.scheduledTime - now > 10000) {
    api.runtime.sendMessage({ type: "DELETE_ALARM", id: existing.id, name: existing.name });
  }
}

function handleQueueCleanup(matchedIds, activeVillage) {
  const now = Date.now();
  currentAlarms.forEach((a) => {
    if (NON_BUILDING_EMOJIS.some((e) => a.name.includes(e))) return;
    if (a.customType === "training" || a.customType === "storage") return;
    if (!a.name.includes(`(${activeVillage})`) || !a.name.includes(serverTag))
      return;
    if (matchedIds.has(a.id || a.name)) return;
    if (a.scheduledTime - now > 10000) {
      api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
    }
  });
}
