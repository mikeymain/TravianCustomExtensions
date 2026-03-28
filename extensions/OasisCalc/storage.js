/**
 * storage.js — browser.storage.local persistence and DB/settings UI modals
 */

// ==========================================
// 4. DATABASE & SETTINGS
// ==========================================

function saveScanData() {
  const obj = {};
  obj[SCAN_DATA_KEY] = Array.from(resultsMap.entries());
  browser.storage.local.set(obj);
}

function loadScanData() {
  browser.storage.local.get(SCAN_DATA_KEY).then((data) => {
    if (data && data[SCAN_DATA_KEY]) {
      resultsMap = new Map(data[SCAN_DATA_KEY]);
      if (resultsMap.size > 0) {
        log(`Restored ${resultsMap.size} results.`);
        renderResults();
      }
    }
  });
}

function loadDatabase() {
  browser.storage.local.get(STORAGE_KEY).then((data) => {
    if (data && data[STORAGE_KEY]) {
      knownOases = new Set(data[STORAGE_KEY]);
      updateDBCount();
      debug("DB", `Loaded ${knownOases.size} oases.`);
    }
  });
}

function saveDatabase() {
  const obj = {};
  obj[STORAGE_KEY] = Array.from(knownOases);
  browser.storage.local.set(obj);
  updateDBCount();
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
  if (el) el.innerText = `${knownOases.size}`;
}

function showErrors() {
  const modal = document.getElementById("_vpdb-modal");
  const list = document.getElementById("_vpdb-list");
  document.getElementById("_vpmodal-title").innerText = "SKIPPED & ERRORS";

  list.innerHTML = "";
  let html = "";

  if (skippedOases.length > 0) {
    html += `<div style="padding:5px; background:#422006; color:#fdba74; font-weight:bold; margin-top:5px;">⚠️ FILTERED OUT (${skippedOases.length})</div>`;
    skippedOases.forEach((o) => {
      html += `
                <div class="_vpmodal-item">
                    <a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" target="_blank" class="_vpmodal-coords">(${escapeHTML(o.x)}|${escapeHTML(o.y)})</a>
                    <span style="color:#fdba74; font-size:10px;">${escapeHTML(o.reason)}</span>
                </div>
            `;
    });
  }

  if (html === "") {
    html =
      '<div style="padding:20px; text-align:center; color:#666;">No errors or skipped items yet.</div>';
  }

  list.innerHTML = html;
  modal.style.display = "flex";
}

function viewDatabase() {
  const modal = document.getElementById("_vpdb-modal");
  const list = document.getElementById("_vpdb-list");
  document.getElementById("_vpmodal-title").innerText = "DATABASE";

  const centerVal = document
    .getElementById("_vpcoords")
    .value.split("|")
    .map(Number);
  const cX = centerVal[0] || 0;
  const cY = centerVal[1] || 0;
  list.innerHTML = "";
  let arr = Array.from(knownOases).map((key) => {
    const [ox, oy] = key.split("|").map(Number);
    let dx = Math.abs(ox - cX);
    let dy = Math.abs(oy - cY);
    if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
    if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
    const dist = Math.sqrt(dx * dx + dy * dy).toFixed(1);
    return { x: ox, y: oy, dist: parseFloat(dist) };
  });
  arr.sort((a, b) => a.dist - b.dist);
  if (arr.length === 0) {
    list.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Empty</div>';
  } else {
    arr.forEach((o) => {
      const row = document.createElement("div");
      row.className = "_vpmodal-item";
      row.innerHTML = `<a href="/position_details.php?x=${escapeHTML(o.x)}&y=${escapeHTML(o.y)}" target="_blank" class="_vpmodal-coords">(${escapeHTML(o.x)}|${escapeHTML(o.y)})</a><span class="_vpmodal-dist">${escapeHTML(o.dist)}</span>`;
      list.appendChild(row);
    });
  }
  modal.style.display = "flex";
}

function closeDatabaseView() {
  document.getElementById("_vpdb-modal").style.display = "none";
}

async function fetchVillageTroops(did) {
  const dorfUrl = did ? `/dorf1.php?newdid=${did}` : "/dorf1.php";
  // Navigate to village overview first — creates a real referrer chain
  await sleep(400 + Math.random() * 800);
  await fetch(dorfUrl, {
    credentials: "include",
    referrer: location.href,
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": navigator.language || "en-US,en;q=0.9",
    },
  });

  await sleep(800 + Math.random() * 2000);
  const base = "/build.php?gid=16&tt=1&filter=3";
  const url = did ? `${base}&newdid=${did}` : base;
  const res = await fetch(url, {
    credentials: "include",
    referrer: location.origin + dorfUrl,
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": navigator.language || "en-US,en;q=0.9",
    },
  });
  const text = await res.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, "text/html");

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
      const storageKey = `${Math.ceil(uX / 10)}-${((uX - 1) % 10) + 1}`;
      troops[storageKey] = num;
    }
  });

  return troops;
}

async function fetchAndStoreTroops() {
  try {
    const villages = getVillages();
    if (villages.length === 0) {
      debug("UI", "No villages found, skipping troop fetch");
      return;
    }

    const troopsMap = {};
    let _vc = 0;
    let _nextBreak = 2 + Math.floor(Math.random() * 4); // first break after 2-5

    for (const v of villages) {
      try {
        troopsMap[v.name] = await fetchVillageTroops(v.did);
      } catch (e) {
        debug("UI", `Failed to fetch troops for ${v.name}: ${e.message}`);
        troopsMap[v.name] = {};
      }
      _vc++;
      if (_vc >= _nextBreak && _vc < villages.length) {
        // Longer pause — varies each time to avoid periodic pattern
        await sleep(20000 + Math.random() * 80000);
        _nextBreak = _vc + 2 + Math.floor(Math.random() * 5);
      } else {
        // Variable delay using exponential distribution
        const _d = Math.max(
          1200,
          Math.round(-3000 * Math.log(1 - Math.random())),
        );
        await sleep(_d);
      }
    }

    const obj = {};
    obj[TROOPS_KEY] = troopsMap;
    browser.storage.local.set(obj);

    // Re-prefill with fresh data for the selected village
    const coords = document.getElementById("_vpcoords")?.value || "";
    const [cx, cy] = coords.split("|").map((n) => parseInt(n) || 0);
    const matched = villages.find((v) => v.x === cx && v.y === cy);
    if (matched) prefillTroopsFromStorage(matched.name);
  } catch (e) {
    debug("UI", "Failed to fetch troops: " + e.message);
  }
}

function saveSettings() {
  const settings = {};
  const fieldIds = [
    "_vpradius",
    "_vphero-off",
    "_vpdmg-red",
    "_vpmax-hp",
    "_vpts-lvl",
    "_vpspeed",
    "_vpcoords",
    "_vpmode",
    "_vpsort-order",
    "_vphero-map",
    "_vprisk",
  ];
  fieldIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) settings[id] = el.value;
  });

  const heroCheck = document.getElementById("_vptroop-hero");
  if (heroCheck) settings["_vptroop-hero"] = heroCheck.checked;

  const activeTab =
    document.querySelector("._vptab.active")?.dataset.tab || "hero";
  settings["_vpactive-tab"] = activeTab;

  const previewUnit = document.getElementById("_vppreview-unit");
  if (previewUnit) settings["_vppreview-unit"] = previewUnit.value;

  const tribeId = detectTribe();
  if (tribeId && TROOP_DATA[tribeId]) {
    TROOP_DATA[tribeId].units.forEach((unit) => {
      const el = document.getElementById(`_vptroop-${unit.id}`);
      if (el) settings[`_vptroop-${unit.id}`] = el.value;
    });
  }

  const obj = {};
  obj[SETTINGS_KEY] = settings;
  browser.storage.local.set(obj);

  // Save smithy levels per village
  saveSmithyForCurrentVillage();
}

function saveSmithyForCurrentVillage() {
  const tribeId = detectTribe();
  if (!tribeId || !TROOP_DATA[tribeId]) return;

  const coords = document.getElementById("_vpcoords")?.value || "";
  const [cx, cy] = coords.split("|").map((n) => parseInt(n) || 0);
  const villages = getVillages();
  const matched = villages.find((v) => v.x === cx && v.y === cy);
  if (!matched) return;

  const smithyLevels = {};
  TROOP_DATA[tribeId].units.forEach((unit) => {
    const el = document.getElementById(`_vpsmithy-${unit.id}`);
    if (el) smithyLevels[unit.id] = el.value;
  });

  browser.storage.local.get(SMITHY_KEY).then((data) => {
    const allSmithy = data[SMITHY_KEY] || {};
    allSmithy[matched.name] = smithyLevels;
    const obj = {};
    obj[SMITHY_KEY] = allSmithy;
    browser.storage.local.set(obj);
  });
}

function loadSettings() {
  browser.storage.local.get(SETTINGS_KEY).then((data) => {
    if (!data || !data[SETTINGS_KEY]) return;
    const settings = data[SETTINGS_KEY];

    // Restore settings but skip coords — active village detection handles that
    const fieldIds = [
      "_vpradius",
      "_vphero-off",
      "_vpdmg-red",
      "_vpmax-hp",
      "_vpts-lvl",
      "_vpspeed",
      "_vpmode",
      "_vpsort-order",
      "_vphero-map",
      "_vprisk",
    ];
    fieldIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el && settings[id] !== undefined) el.value = settings[id];
    });

    const heroCheck = document.getElementById("_vptroop-hero");
    if (heroCheck && settings["_vptroop-hero"] !== undefined)
      heroCheck.checked = settings["_vptroop-hero"];

    const savedTab = settings["_vpactive-tab"] || "hero";
    document.querySelectorAll("._vptab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === savedTab);
    });
    document.getElementById("_vptab-hero").style.display =
      savedTab === "hero" ? "" : "none";
    document.getElementById("_vptab-troops").style.display =
      savedTab === "troops" ? "" : "none";

    const previewUnit = document.getElementById("_vppreview-unit");
    if (previewUnit && settings["_vppreview-unit"])
      previewUnit.value = settings["_vppreview-unit"];

    // Prefill troop inputs and smithy levels from stored data for the active village
    const prefillCoords = document.getElementById("_vpcoords")?.value || "";
    const [lx, ly] = prefillCoords.split("|").map((n) => parseInt(n) || 0);
    const villages = getVillages();
    const matched = villages.find((v) => v.x === lx && v.y === ly);
    if (matched) prefillTroopsFromStorage(matched.name);

    // Update risk slider label after restoring value
    const riskLabel = document.getElementById("_vprisk-label");
    const riskSlider = document.getElementById("_vprisk");
    if (riskLabel && riskSlider) {
      riskLabel.textContent = getRiskThresholds(
        parseInt(riskSlider.value),
      ).label;
    }
  });
}
