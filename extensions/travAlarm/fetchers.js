/**
 * TRAVIAN WATCHMAN PRO - REMOTE FETCHERS
 */

let _noAttackCheckCount = 0;
const ATTACK_CLEANUP_SCANS = 15; // consecutive scan cycles with no attacks before auto-clearing

/**
 * Returns true if the named fetcher is allowed to run (not already running and past cooldown).
 * Sets isFetching=true and records lastTime when it returns true.
 * @param {string} key - key in fetchState ("prod"|"training"|"warehouse"|"celebrations")
 * @param {number} cooldownMs
 */
function canFetch(key, cooldownMs) {
  const f = fetchState[key];
  if (f.isFetching || Date.now() - f.lastTime < cooldownMs) return false;
  f.isFetching = true;
  f.lastTime = Date.now();
  return true;
}

/**
 * Reads a fill-time delay (ms) from a table cell.
 * Checks for a .timer span with a `value` attribute first, then parses text.
 * Returns 0 if no valid time found.
 * @param {Element} cell
 * @returns {number}
 */
function parseCellDelay(cell) {
  if (!cell) return 0;
  const timerSpan = cell.querySelector(".timer");
  if (timerSpan) {
    const val = (timerSpan.getAttribute("value") | 0) * 1000;
    if (val > 0) return val;
    // value=0 means server didn't populate it — fall through to text parse
    const timerTxt = timerSpan.textContent.trim();
    if (/\d+:\d+:\d+/.test(timerTxt)) return parseSmartDuration(timerTxt);
  }
  const txt = cell.textContent.trim();
  if (/\d+:\d+:\d+/.test(txt)) return parseSmartDuration(txt);
  return 0;
}

// ==========================================
// BACKGROUND PRODUCTION FETCHER
// ==========================================
async function fetchProductionData() {
  if (!canFetch("prod", 10000)) return;

  try {
    const res = await fetch("/village/statistics/resources/production");
    const text = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, "text/html");

    const rows = doc.querySelectorAll("tbody tr");
    rows.forEach((row) => {
      if (row.classList.contains("sum") || row.querySelector(".empty")) return;
      const vilNode = row.querySelector(".vil a");
      if (!vilNode) return;

      const vName = cleanText(vilNode.innerText);

      const getVal = (selector) => {
        const el = row.querySelector(selector);
        if (!el) return 0;
        return parseInt(el.innerText.replace(/[^\d-]/g, ""), 10) || 0;
      };

      const pW = getVal(".lum");
      const pC = getVal(".clay");
      const pI = getVal(".iron");
      const pCr = getVal(".crop");
      const total = pW + pC + pI + pCr;

      const prodMap = { w: pW, c: pC, i: pI, cr: pCr };
      localStorage.setItem(`_wpt_${serverTag}_${vName}`, total);
      localStorage.setItem(
        `_wpm_${serverTag}_${vName}`,
        JSON.stringify(prodMap),
      );
    });

    scan(); // Re-trigger scan to update NPC text
  } catch {
    // Fetch errors are non-critical, silently ignore
  } finally {
    fetchState.prod.isFetching = false;
  }
}

// ==========================================
// TRAINING QUEUE FETCHER
// ==========================================
async function fetchTrainingData() {
  if (!canFetch("training", 30000)) return;

  const GID_NAMES = {
    19: "Barracks",
    20: "Stable",
    21: "Workshop",
    22: "Academy",
    29: "Great Barracks",
    30: "Great Stable",
    36: "Trapper",
    45: "Hospital",
    46: "Hospital",
  };

  try {
    const res = await fetch(
      window.location.origin + "/village/statistics/troops/training",
    );
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, "text/html");

    const table = doc.querySelector("table.under_progress");
    if (!table) return;

    // Parse header columns to get building GIDs
    const headerCells = table.querySelectorAll("thead th");
    const columns = [];
    headerCells.forEach((th, i) => {
      const icon = th.querySelector('i[class*="type"]');
      if (icon) {
        const match = icon.className.match(/type(\d+)/);
        if (match) columns.push({ colIdx: i, gid: match[1] });
      }
    });

    // Parse each village row
    const queueMap = {};
    table.querySelectorAll("tbody tr").forEach((row) => {
      const vilNode = row.querySelector(".villageName a");
      if (!vilNode) return;
      const vName = cleanText(vilNode.textContent);
      if (!vName) return;

      const cells = row.querySelectorAll("td");
      columns.forEach(({ colIdx, gid }) => {
        const cell = cells[colIdx];
        if (!cell) return;
        const durationSpan = cell.querySelector(".duration");
        if (!durationSpan) return;
        const seconds =
          (parseSmartDuration(durationSpan.textContent.trim()) ?? 0) / 1000;
        if (seconds <= 0) return;

        const buildingName = GID_NAMES[gid] || `Building ${gid}`;
        const key = `${buildingName}__${vName}`;
        if (!queueMap[key] || seconds > queueMap[key].seconds) {
          queueMap[key] = { buildingName, vName, seconds };
        }
      });
    });

    const newAlarms = [];
    const activeNames = [];

    Object.values(queueMap).forEach(({ buildingName, vName, seconds }) => {
      const alarmName = `🎓 ${buildingName} (${vName}) ${serverTag}`;
      activeNames.push(alarmName);
      newAlarms.push({
        name: alarmName,
        delay: seconds * 1000,
        customType: "training",
      });
    });

    if (newAlarms.length > 0) {
      await api.runtime.sendMessage({
        type: "REFRESH_ALARMS",
        buildings: newAlarms,
      });

      // Only clean up stale training alarms when we have a valid non-empty
      // snapshot — sending an empty activeNames would wipe all training alarms.
      api.runtime.sendMessage({
        type: "CLEAR_STALE_TRAINING",
        activeNames,
        serverTag,
      });
    }
  } catch {
    // Fetch errors are non-critical, silently ignore
  } finally {
    fetchState.training.isFetching = false;
  }
}

// ==========================================
// WAREHOUSE / GRANARY FETCHER (Storage Alarms)
// ==========================================
const STORAGE_THRESHOLD = 3600000; // 1h in ms

async function fetchWarehouseData() {
  if (!canFetch("warehouse", 60000)) return;

  try {
    const res = await fetch(
      window.location.origin + "/village/statistics/resources/warehouse",
    );
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, "text/html");

    const warehouseTable = doc.getElementById("warehouse");
    const newAlarms = [];
    const activeNames = [];

    if (warehouseTable) {
      const rows = warehouseTable.querySelectorAll("tbody tr");
      rows.forEach((row) => {
        const cells = row.querySelectorAll("td");
        if (cells.length < 7) return;

        let vName = "Village";
        const vilCell = row.querySelector(".vil") || cells[0];
        if (vilCell) {
          const aNode = vilCell.querySelector("a");
          vName = cleanText(aNode ? aNode.textContent : vilCell.textContent);
        }

        // Warehouse timer (column 5, index 4)
        const whCell = cells[4];
        if (whCell) {
          const whTxt = whCell.textContent.trim();
          const whAlreadyFull = whTxt === "-" || whTxt === "–";
          const delay = whAlreadyFull ? 0 : parseCellDelay(whCell);
          if ((whAlreadyFull || delay > 0) && delay < STORAGE_THRESHOLD) {
            const alarmName = `📦 Warehouse Full | ${vName} ${serverTag}`;
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay, customType: "storage" });
          }
        }

        // Granary timer (column 7, index 6)
        const grCell = cells[6];
        if (grCell) {
          const grTxt = grCell.textContent.trim();
          const grAlreadyFull = grTxt === "-" || grTxt === "–";
          const delay = grAlreadyFull ? 0 : parseCellDelay(grCell);
          if ((grAlreadyFull || delay > 0) && delay < STORAGE_THRESHOLD) {
            const alarmName = `📦 Granary Full | ${vName} ${serverTag}`;
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay, customType: "storage" });
          }
        }
      });
    } else {
      // Fallback: older layout
      const table =
        doc.getElementById("overview") ||
        doc.getElementById("resources") ||
        doc.querySelector("#content table");
      if (!table) {
        fetchState.warehouse.isFetching = false;
        return;
      }

      const rows = table.querySelectorAll("tbody tr");
      rows.forEach((row) => {
        const cells = row.querySelectorAll("td");
        const vilCell = row.querySelector(".vil") || cells[0];
        if (!vilCell) return;
        const aNode = vilCell.querySelector("a");
        const vName = cleanText(
          aNode ? aNode.textContent : vilCell.textContent,
        );

        cells.forEach((cell, idx) => {
          if (idx === 0) return;
          const txt = cell.textContent.trim();
          const alreadyFull = txt === "-" || txt === "–";
          const delay = alreadyFull ? 0 : parseCellDelay(cell);
          if ((!alreadyFull && delay <= 0) || delay >= STORAGE_THRESHOLD)
            return;
          const alarmName = `📦 Warehouse Full | ${vName} ${serverTag}`;
          if (!activeNames.includes(alarmName)) {
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay, customType: "storage" });
          }
        });
      });
    }

    if (newAlarms.length > 0) {
      await api.runtime.sendMessage({
        type: "REFRESH_ALARMS",
        buildings: newAlarms,
      });
    }

    // Always send cleanup after a successful fetch — empty activeNames is
    // authoritative: it means no storage is near-full, so all storage alarms
    // for this server should be cleared (including fired/silenced ones).
    api.runtime.sendMessage({
      type: "CLEAR_STALE_STORAGE",
      activeNames,
      serverTag,
    });
  } catch {
    // Fetch errors are non-critical, silently ignore
  } finally {
    fetchState.warehouse.isFetching = false;
  }
}

// ==========================================
// CELEBRATIONS FETCHER
// ==========================================
async function fetchCelebrationsData() {
  if (!canFetch("celebrations", 60000)) return;

  try {
    const res = await fetch(
      window.location.origin + "/village/statistics/culturepoints",
    );
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, "text/html");

    const table = doc.getElementById("culture_points");
    if (!table) return;

    const newAlarms = [];
    const activeNames = [];

    table.querySelectorAll("tbody tr").forEach((row) => {
      const vilNode = row.querySelector(".vil");
      const celNode = row.querySelector(".cel");
      if (!vilNode || !celNode) return;

      const aNode = vilNode.querySelector("a");
      const vName = cleanText(aNode ? aNode.textContent : vilNode.textContent);
      const delay = parseCellDelay(celNode);

      if (delay > 0) {
        const alarmName = `🎉 Celebrations Ends In | ${vName} ${serverTag}`;
        activeNames.push(alarmName);
        newAlarms.push({ name: alarmName, delay, customType: "culture" });
      }
    });

    if (newAlarms.length > 0) {
      await api.runtime.sendMessage({
        type: "REFRESH_ALARMS",
        buildings: newAlarms,
      });
    }

    // Always clean up stale/duplicate celebration alarms after a
    // successful fetch — even when no active celebrations remain.
    // keepExpired in the handler preserves fired alarms for user dismissal.
    api.runtime.sendMessage({
      type: "CLEAR_STALE_CELEBRATIONS",
      activeNames,
      serverTag,
    });
  } catch {
    // Fetch errors are non-critical, silently ignore
  } finally {
    fetchState.celebrations.isFetching = false;
  }
}

// ==========================================
// PERIODIC RALLY POINT CHECK FOR VILLAGES UNDER ATTACK
// ==========================================
async function checkResourceVillageAttacks() {
  if (!canFetch("attackCheck", 600000)) return; // 10 minutes

  // Find villages with active resource/storage alarms
  const resourceVillages = new Set();
  currentAlarms.forEach((a) => {
    if (
      (a.customType === "resource" || a.customType === "storage") &&
      a.name.includes(serverTag)
    ) {
      const match = a.name.match(/\|\s*(.+?)\s*\[/);
      if (match) resourceVillages.add(match[1].trim());
    }
  });
  if (resourceVillages.size === 0) return;

  // Find villages under attack (from sidebar)
  const attackedVillages = new Set();
  const listEntries = document.querySelectorAll(
    ".villageList .listEntry.attack",
  );
  listEntries.forEach((entry) => {
    const nameNode = entry.querySelector(".name");
    if (nameNode) attackedVillages.add(cleanText(nameNode.innerText));
  });
  // Also check existing attack alarms
  currentAlarms.forEach((a) => {
    if (a.customType === "attack" && a.name.includes(serverTag)) {
      const match = a.name.match(/Attack on (.+?)[\s(]/);
      if (match) attackedVillages.add(match[1].trim());
    }
  });

  // Find villages that are under attack
  const villagesToCheck = [];
  resourceVillages.forEach((vName) => {
    if (attackedVillages.has(vName)) {
      // Reverse lookup VID from globalVillageMap
      const entry = Object.entries(globalVillageMap).find(
        ([, name]) => name === vName,
      );
      if (entry) villagesToCheck.push(entry[0]);
    }
  });
  if (villagesToCheck.length === 0) return;

  // Fetch rally point for each attacked village
  try {
    for (const vid of villagesToCheck) {
      if (isFetchingRally) break;
      const attacks = await fetchAndParseRallyPoint(vid);
      if (attacks && attacks.length > 0) {
        api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: attacks });
      }
    }
  } catch {
    // Fetch errors are non-critical, silently ignore
  } finally {
    fetchState.attackCheck.isFetching = false;
  }
}

// ==========================================
// DUAL-ALARM ATTACK SYSTEM (REMOTE FETCH)
// ==========================================

function scanForSidebarAttacksAndFetch() {
  const foundAlarms = [];
  const villagesToFetch = new Set();
  let hasAnyAttack = false;

  const listEntries = document.querySelectorAll(".villageList .listEntry");
  listEntries.forEach((entry) => {
    if (!entry.classList.contains("attack")) return;

    // Hero movements to oases use the same .attack class as incoming enemy
    // attacks. Skip entries that contain a hero icon — they are outbound, not
    // incoming threats.
    if (entry.querySelector(".hero-icon, .unit.hero")) return;

    // Secondary guard: the DOM-based .hero-icon check above can miss during
    // transient re-renders triggered by hover/tooltip events (Tippy appends
    // to document.body → MutationObserver fires scan() → we arrive here while
    // Travian simultaneously removes/reinserts the .hero-icon span in the same
    // event-loop tick). Check the live tooltip DOM instead — if a hero tooltip
    // is open containing movement keywords, any .attack entry is outbound hero.
    const _heroTooltip = document.querySelector(
      ".tippy-content, #travian_tooltip",
    );
    if (_heroTooltip) {
      const _ttText = (_heroTooltip.innerText || "").toLowerCase();
      if (
        _ttText.includes("oasis") ||
        _ttText.includes("adventure") ||
        _ttText.includes("reinforc")
      )
        return;
    }

    hasAnyAttack = true;

    // 1. EXTRACT DATA
    const nameNode = entry.querySelector(".name");
    const villageName = nameNode
      ? cleanText(nameNode.innerText)
      : "Unknown Village";
    const sirenKey = `SIREN_${villageName}`;

    const link = entry.querySelector("a");
    const isActive = entry.classList.contains("active");
    let vid = null;

    if (link && link.href) {
      const match = link.href.match(/newdid=(\d+)/);
      if (match) vid = match[1];
    }

    // 2. QUEUE FETCH (Aggressive)
    if (vid) {
      villagesToFetch.add(vid);
    } else if (isActive) {
      villagesToFetch.add("CURRENT");
    }

    // 3. CREATE SIREN (Immediate Alert)
    if (!acknowledgedSirens.has(sirenKey) && !suppressedAttacks.has(sirenKey)) {
      foundAlarms.push({
        name: `🚨 Attack on ${villageName} (Scanning...) ${serverTag}`,
        delay: 100,
        customType: "attack",
        uniqueKey: sirenKey,
      });
    }
  });

  // 4. EXECUTE FETCHES (For Trackers)
  const now = Date.now();
  if (
    villagesToFetch.size > 0 &&
    !isFetchingRally &&
    now - lastRallyFetchTime > 5000
  ) {
    lastRallyFetchTime = now;

    const fetchPromises = Array.from(villagesToFetch).map((idKey) => {
      const vid = idKey === "CURRENT" ? null : idKey;
      return fetchAndParseRallyPoint(vid);
    });

    Promise.allSettled(fetchPromises).then((results) => {
      const allFetchedAlarms = [];
      results.forEach((res) => {
        if (res.status === "fulfilled" && res.value) {
          allFetchedAlarms.push(...res.value);
        }
      });

      if (allFetchedAlarms.length > 0) {
        api.runtime.sendMessage({
          type: "REFRESH_ALARMS",
          buildings: allFetchedAlarms,
        });
      }
    });
  }

  // 5. CLEANUP
  if (!hasAnyAttack) {
    const hasActiveAttackAlarms = currentAlarms.some(
      (a) => a.customType === "attack" && a.name.includes(serverTag),
    );
    if (hasActiveAttackAlarms) {
      _noAttackCheckCount++;

      if (_noAttackCheckCount > ATTACK_CLEANUP_SCANS) {
        currentAlarms.forEach((a) => {
          if (a.customType === "attack" && a.name.includes(serverTag)) {
            api.runtime.sendMessage({
              type: "DELETE_ALARM",
              id: a.id,
              name: a.name,
              autoClear: true,
            });
          }
        });
        acknowledgedSirens.clear();
        suppressedAttacks.clear();
      }
    }
  } else {
    _noAttackCheckCount = 0;
  }

  if (foundAlarms.length > 0) {
    api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: foundAlarms });
  }
}

// Fetcher Function (Strictly for Trackers ⚠️)
async function fetchAndParseRallyPoint(vid) {
  isFetchingRally = true;

  let url =
    window.location.origin + "/build.php?gid=16&tt=1&filter=1&subfilters=1";
  if (vid) url += `&newdid=${vid}`;

  try {
    const response = await fetch(url);
    const text = await response.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, "text/html");

    const foundAlarms = [];
    const infoBodies = doc.querySelectorAll("tbody.infos");

    infoBodies.forEach((infoBody) => {
      const timer = infoBody.querySelector(".timer");
      if (!timer) return;

      const seconds = parseInt(timer.getAttribute("value"), 10);
      if (isNaN(seconds) || seconds <= 0) return;

      let headlineText = "Unknown Attack";
      let sibling = infoBody.previousElementSibling;
      while (sibling) {
        if (sibling.tagName === "THEAD") {
          const headline = sibling.querySelector(".troopHeadline");
          if (headline) headlineText = cleanText(headline.innerText);
          break;
        }
        sibling = sibling.previousElementSibling;
      }

      const trackerName = `⚠️ ${headlineText} ${serverTag}`;
      const trackerExists = currentAlarms.some((a) => a.name === trackerName);

      if (!trackerExists) {
        foundAlarms.push({
          name: trackerName,
          delay: seconds * 1000,
          customType: "attack",
        });
      }
    });

    return foundAlarms;
  } catch (e) {
    // silenced
    return [];
  } finally {
    isFetchingRally = false;
  }
}

// ==========================================
// HERO AUTO-SCAN (live DOM — runs on interval)
// ==========================================

/**
 * Reads the hero status from the live sidebar DOM and upserts a hero alarm.
 * The hero timer is React-rendered so it's only available in the live page DOM,
 * not in raw server HTML — this runs as a periodic interval in the content script.
 */
function fetchHeroData() {
  if (!canFetch("hero", 30000)) return;

  try {
    // Hero timer lives in the sidebar box or the topBarHero
    const heroBox =
      document.querySelector("#sidebarBoxHero") ||
      document.querySelector(".heroStatus") ||
      document.querySelector("#topBarHero");
    if (!heroBox) return;

    // Timer value: classic .timer[value] or React timerReact text
    let delayMs = 0;
    const timerEl = heroBox.querySelector(".timer");
    if (timerEl) {
      delayMs =
        (parseInt(timerEl.getAttribute("value"), 10) || 0) * 1000 + 2000;
    } else {
      const timerReact = heroBox.querySelector(".timerReact");
      if (timerReact) {
        const parsed = parseSmartDuration(timerReact.textContent.trim());
        if (parsed) delayMs = parsed + 2000;
      }
    }

    // Also check heroState on adventure page (React-rendered, in live DOM)
    if (!delayMs) {
      const heroStateEl = document.querySelector(".heroState");
      if (heroStateEl) {
        const arrivalMatch = heroStateEl.textContent.match(
          /Arrival in (\d+:\d+:\d+)/,
        );
        if (arrivalMatch) {
          const parsed = parseSmartDuration(arrivalMatch[1]);
          if (parsed) delayMs = parsed + 2000;
        }
      }
    }

    if (!delayMs || delayMs <= 0 || delayMs > 360000000) {
      // Hero is home — clear stale hero alarms
      api.runtime.sendMessage({
        type: "CLEAR_STALE_HERO",
        activeNames: [],
        serverTag,
      });
      return;
    }

    // Determine action label and target village from status text
    const statusText =
      document.querySelector(".heroState")?.textContent ||
      heroBox.querySelector(".text")?.textContent ||
      "";
    const statusLower = statusText.toLowerCase();

    // Extract village name: "back to the village VillageName" or active village
    let targetVillage = "";
    const villageMatch = statusText.match(
      /\bto the village\s+(.+?)(?:\s*\.|$|\s+Arrival)/i,
    );
    if (villageMatch) {
      targetVillage = cleanText(villageMatch[1]);
    } else {
      // Fallback: active village from sidebar
      const activeNode = document.querySelector(
        ".villageList .active .name, #sidebarBoxVillagelist .active .name",
      );
      if (activeNode) targetVillage = cleanText(activeNode.innerText);
    }

    let actionLabel;
    if (statusLower.includes("oasis")) {
      actionLabel = "Going to Oasis";
    } else if (statusLower.includes("adventure")) {
      actionLabel = "Going to Adventure";
    } else if (statusLower.includes("reinforce")) {
      actionLabel = "Reinforcing";
    } else if (statusLower.includes("attack")) {
      actionLabel = "Attacking";
    } else {
      actionLabel = "Returning";
    }

    const villagePart = targetVillage ? ` | ${targetVillage}` : "";
    const alarmName = `⚔️ ${actionLabel}${villagePart} ${serverTag}`;

    api.runtime.sendMessage({
      type: "REFRESH_ALARMS",
      buildings: [{ name: alarmName, delay: delayMs, customType: "hero" }],
    });

    api.runtime.sendMessage({
      type: "CLEAR_STALE_HERO",
      activeNames: [alarmName],
      serverTag,
    });
  } catch {
    // Non-critical
  } finally {
    fetchState.hero.isFetching = false;
  }
}
