/**
 * farmlist.js — Shows each oasis's observed animals and resource bonus on the rally point farm list.
 *
 * Reads the bonuses analyzeTiles() records while the map is browsed with the
 * finder loaded (ob_<host>); makes no requests of its own. An oasis the
 * finder hasn't seen yet gets a "?" badge until it is viewed on the map.
 */
(() => {
  if (!/\btt=99\b/.test(location.search)) return;

  const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
  const BONUS_KEY = "ob_" + location.hostname;
  const DB_KEY = "db_" + location.hostname;
  const REPORT_TYPES_KEY = "rt_" + location.hostname; // report-types.js
  const BIDI = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

  let bonuses = null; // { "x|y": "4:50" }
  let knownOases = new Set();
  let scans = new Map();
  let reportTypes = {}; // { reportId: iReport number }
  let timer = 0;
  let defenceSort = false;
  let direction = 1;
  // Cavalry unit numbers (t1..t10) per tribe id in `unit_small tribeN tM`.
  const CAVALRY = { 1: [4, 5, 6], 2: [4, 5, 6], 3: [3, 4, 5, 6], 6: [4, 5, 6], 7: [3, 4, 5, 6], 8: [5, 6] };

  // Defence the list's raids meet: cavalry when most of its troops are cavalry.
  function listDefence(table) {
    let infantry = 0, cavalry = 0;
    for (const icon of table.querySelectorAll("tr.slot td.troops i.unit_small")) {
      const tribe = icon.className.match(/\btribe(\d+)\b/)?.[1];
      const unit = Number(icon.className.match(/\bt(\d+)\b/)?.[1]);
      if (!tribe || !unit) continue;
      const count = parseNum(icon.parentElement?.querySelector(".value")?.textContent) || 0;
      if (CAVALRY[tribe]?.includes(unit)) cavalry += count;
      else infantry += count;
    }
    return cavalry > infantry ? "cavalry" : "infantry";
  }

  function parseNum(text) {
    const n = parseInt(String(text ?? "").replace(BIDI, "").replace(/[−–]/g, "-").replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(n) ? n : null;
  }

  function readKey(cell) {
    const link = cell.querySelector('a[href*="karte.php"], a[href*="/map"]');
    if (link) {
      const params = new URL(link.getAttribute("href"), location.origin).searchParams;
      const x = parseNum(params.get("x"));
      const y = parseNum(params.get("y"));
      if (x !== null && y !== null) return `${x}|${y}`;
    }
    const x = parseNum(cell.querySelector(".coordinateX")?.textContent);
    const y = parseNum(cell.querySelector(".coordinateY")?.textContent);
    return x !== null && y !== null ? `${x}|${y}` : null;
  }

  function renderBadge(bonus) {
    const badge = document.createElement("span");
    badge.className = "_vpfl-bonus";
    if (!bonus) {
      badge.classList.add("_vpfl-unknown");
      badge.textContent = "?";
      return badge;
    }
    const res = new Set();
    for (const part of bonus.split(",")) {
      const [r, pct] = part.split(":");
      const icon = document.createElement("i");
      icon.className = `r${r}`;
      const value = document.createElement("span");
      value.textContent = `${pct}%`;
      badge.append(icon, value);
      res.add(r);
    }
    // Any clay or iron (incl. 25+25 with crop) → green, lumber → yellow, crop only → red.
    badge.dataset.tier = res.has("2") || res.has("3") ? "best" : res.has("1") ? "wood" : "crop";
    return badge;
  }

  // Badge and animals live in one nowrap flex row so they never split across lines.
  function rowOf(cell) {
    let row = cell.querySelector("._vpfl-row");
    if (!row) {
      row = document.createElement("div");
      row.className = "_vpfl-row";
      cell.appendChild(row);
    }
    return row;
  }

  // The game turns title attributes into its own tooltips and strips them, so
  // the title is only written when the wanted text changes.
  function setTip(el, text) {
    if (el.dataset.tip === text) return;
    el.dataset.tip = text;
    el.title = text;
  }

  function showAnimals(cell, scan, isOasis, defenceMode, listMode) {
    let label = cell.querySelector("._vpfl-animals");
    if (!isOasis) { label?.remove(); cell.querySelector("._vpfl-row")?.remove(); return; }
    const animals = scan?.animals;
    const valid = Array.isArray(animals) && animals.length && animals.every(a =>
      a && Number.isInteger(a.id) && ANIMAL_STATS[a.id] && Number.isSafeInteger(a.count) && a.count > 0);
    const cavalry = listMode === "cavalry";
    const def = valid ? oasisDefense(animals, cavalry ? 1 : 0) : OASIS_BASE_DEF;
    // Game tooltips read "Heading||Body" and render the body as HTML.
    const heading = `${cavalry ? "Cav" : "Inf"} def ${def}`;
    const body = valid ? animals.map(({ id, count }) => `${ANIMAL_STATS[id].name} ×${count}`).join("<br>") : "";
    setTip(rowOf(cell), body ? `${heading}||${body}` : heading);
    if (!label) {
      label = document.createElement("small");
      label.className = "_vpfl-animals";
      rowOf(cell).appendChild(label);
    }
    const minutes = valid && Number.isFinite(scan.scannedAt) ? Math.max(0, Math.floor((Date.now() - scan.scannedAt) / 60000)) : null;
    // Short "· 16h" form keeps badge + animals + age inside the target column on one line.
    const age = minutes === null || minutes < 1 ? "" : minutes < 60 ? `${minutes}m` :
      minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
    const state = JSON.stringify([animals, !!scan?.observationIncomplete, defenceMode, age]);
    if (label.dataset.state !== state) {
      label.dataset.state = state;
      label.replaceChildren();
      if (valid) {
        delete label.dataset.noData;
        for (const { id, count } of animals) {
          const item = document.createElement("span");
          const icon = document.createElement("i");
          const name = ANIMAL_STATS[id].name;
          icon.className = "unit u" + id;
          icon.setAttribute("role", "img");
          icon.setAttribute("aria-label", name);
          item.append(icon, "×" + count);
          label.appendChild(item);
        }
        label.dataset.infantry = oasisDefense(animals, 0);
        label.dataset.cavalry = oasisDefense(animals, 1);
        const parts = [];
        if (defenceMode) parts.push("Def " + label.dataset[defenceMode]);
        if (age) parts.push(age);
        if (scan.observationIncomplete) parts.push("last known");
        if (parts.length) label.append(" · " + parts.join(" · "));
      } else {
        label.dataset.noData = "1";
        label.dataset.infantry = OASIS_BASE_DEF;
        label.dataset.cavalry = OASIS_BASE_DEF;
        label.textContent = "None";
        if (defenceMode) label.append(" · Def " + OASIS_BASE_DEF);
      }
    }
  }

  // Idempotent: a row whose badge already matches is left untouched, so the
  // mutations this causes settle instead of re-triggering the observer.
  // The game has no Last raid icon for detected (iReport16) or failed
  // (iReport17) spies; report-types.js learns them from the report list.
  const SPY_CLASSES = { 16: "spy_detected_small", 17: "spy_failed_small" };

  function markSpies() {
    for (const icon of document.querySelectorAll("td.lastRaid a.lastRaidReport > i.lastRaidState")) {
      const id = icon.parentElement.getAttribute("href")?.match(/[?&]id=(\d+)/)?.[1];
      const want = SPY_CLASSES[id && reportTypes[id]] || "";
      for (const cls of Object.values(SPY_CLASSES)) {
        if (icon.classList.contains(cls) !== (cls === want)) icon.classList.toggle(cls, cls === want);
      }
    }
  }

  // The game's target link holds the name as a bare text node, which cannot
  // be truncated next to the coordinates. farmlist.css hides it and shows
  // this copy, which shrinks with an ellipsis.
  function markName(cell, isOasis) {
    const link = cell.querySelector(":scope > a");
    if (!link) return;
    const name = isOasis ? [...link.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent).join("").trim() : "";
    if (!name) { delete link.dataset.vpflName; return; }
    if (link.dataset.vpflName !== name) link.dataset.vpflName = name;
  }

  function decorate() {
    if (!bonuses) return;
    markSpies();
    const modes = new Map();
    for (const row of document.querySelectorAll("table.slots tr.slot")) {
      const table = row.closest("table.slots");
      if (!modes.has(table)) modes.set(table, listDefence(table));
      const cell = row.querySelector("td.target");
      const key = cell && readKey(cell);
      if (!key) continue;
      const bonus = bonuses[key] || "";
      // Population 0 marks an oasis in any game language; villages never have 0.
      const isOasis = !!bonus || scans.has(key) || knownOases.has(key) ||
        parseNum(row.querySelector("td.population")?.textContent) === 0;
      row.classList.toggle("_vpfl-oasis", isOasis);
      markName(cell, isOasis);
      const pop = row.querySelector("td.population");
      if (pop && cell.nextElementSibling === pop) {
        cell.colSpan = isOasis ? 2 : 1;
        pop.hidden = isOasis;
      }
      const state = isOasis ? `${key}=${bonus}` : "";
      const existing = cell.querySelector("._vpfl-bonus");
      const listMode = modes.get(table);
      showAnimals(cell, scans.get(key), isOasis, defenceSort ? listMode : "", listMode);
      if ((existing?.dataset.state || "") === state) continue;
      existing?.remove();
      if (!isOasis) continue;
      const badge = renderBadge(bonus);
      badge.dataset.state = state;
      rowOf(cell).prepend(badge);
    }
    groupOases();
  }

  function targetName(cell) {
    const copy = cell.cloneNode(true);
    copy.querySelectorAll(".coordinates, ._vpfl-bonus, ._vpfl-animals").forEach((el) => el.remove());
    return copy.textContent.replace(BIDI, "").trim();
  }

  function rowDistance(row) {
    const text = row.querySelector("td.distance")?.textContent?.replace(BIDI, "").trim();
    const value = Number.parseFloat(text?.replace(",", "."));
    return Number.isFinite(value) ? value : Infinity;
  }

  // Name sort leaves every "Unoccupied oasis" in one block in arbitrary order.
  // Within each run of same-named oases, group by bonus (lumber → clay → iron
  // → crop, unknown last), then by distance within each group.
  function groupOases() {
    for (const table of document.querySelectorAll("table.slots")) {
      const header = table.querySelector("thead th.target");
      const mode = listDefence(table);
      if (header) defenceControls(header, mode);
      if (defenceSort) {
        sortByDefence(table, mode);
        continue;
      }
      // The game marks the active sort column with an arrow lacking .inactive.
      if (!table.querySelector("th.target .sortingArrow:not(.inactive)")) continue;
      const tbody = table.querySelector("tbody");
      if (!tbody) continue;
      let run = [];
      let runName = null;
      const flush = () => {
        if (run.length > 1) reorderRun(tbody, run);
        run = [];
        runName = null;
      };
      for (const row of tbody.querySelectorAll(":scope > tr.slot")) {
        const cell = row.querySelector("td.target");
        if (!cell?.querySelector("._vpfl-bonus")) { flush(); continue; }
        const name = targetName(cell);
        if (name !== runName) flush();
        runName = name;
        run.push({ row, bonus: bonuses[readKey(cell)] || "", distance: rowDistance(row) });
      }
      flush();
    }
  }

  function defenceControls(header, mode) {
    let btn = header.querySelector("button[data-vpfl-def]");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.vpflDef = "";
      btn.addEventListener("click", event => {
        event.stopPropagation();
        direction = defenceSort ? -direction : 1;
        defenceSort = true;
        decorate();
      });
      header.appendChild(btn);
    }
    const title = "Sort by defence against " + mode;
    if (btn.dataset.tip !== title) {
      setTip(btn, title);
      btn.setAttribute("aria-label", title);
    }
    const captionText = "Def" + (defenceSort ? (direction === 1 ? " ↑" : " ↓") : "");
    if (btn.textContent !== captionText) btn.textContent = captionText;
    btn.setAttribute("aria-pressed", String(defenceSort));
  }

  function sortByDefence(table, defenceMode) {
    const tbody = table.tBodies[0];
    if (!tbody) return;
    const rows = [...tbody.querySelectorAll(":scope > tr.slot")];
    const strength = row => Number(row.querySelector("._vpfl-animals")?.dataset[defenceMode]);
    const enabledFirst = table.querySelector("th.state .sortingArrow:not(.inactive)");
    const sorted = rows.map(row => ({row, value: strength(row)})).sort((a, b) => {
      if (enabledFirst) {
        const disabled = Number(a.row.classList.contains("disabled")) - Number(b.row.classList.contains("disabled"));
        if (disabled) return disabled;
      }
      return Number.isNaN(a.value) - Number.isNaN(b.value) ||
        direction * (a.value - b.value) || 0;
    });
    if (sorted.every((item, i) => item.row === rows[i])) return;
    const after = rows[rows.length - 1].nextSibling;
    for (const {row} of sorted) tbody.insertBefore(row, after);
  }

  document.addEventListener("click", event => {
    if (defenceSort && !event.target.closest("[data-vpfl-def]") &&
        event.target.closest("th.sortable, .contextMenu.sorting a")) {
      defenceSort = false;
      scheduleDecorate();
    }
  }, true);

  function reorderRun(tbody, run) {
    const sorted = run
      .map((r, i) => ({ ...r, i }))
      .sort((a, b) => {
        if (!a.bonus !== !b.bonus) return a.bonus ? -1 : 1;
        if (a.bonus !== b.bonus) return a.bonus < b.bonus ? -1 : 1;
        return a.distance - b.distance || a.i - b.i;
      });
    if (sorted.every((r, i) => r.i === i)) return;
    const after = run[run.length - 1].row.nextSibling;
    for (const { row } of sorted) tbody.insertBefore(row, after);
  }

  function scheduleDecorate() {
    clearTimeout(timer);
    timer = setTimeout(decorate, 150);
  }

  function load() {
    browser.storage.local.get([BONUS_KEY, DB_KEY, SCAN_DATA_KEY, REPORT_TYPES_KEY]).then((data) => {
      const entries = data?.[SCAN_DATA_KEY];
      scans = new Map(Array.isArray(entries) ? entries.filter(e => Array.isArray(e) && e[0] === `${e[1]?.x}|${e[1]?.y}`) : []);
      bonuses = data?.[BONUS_KEY] || {};
      const types = data?.[REPORT_TYPES_KEY];
      reportTypes = types && typeof types === "object" ? types : {};
      knownOases = new Set(Array.isArray(data?.[DB_KEY]) ? data[DB_KEY] : []);
      decorate();
    });
  }

  load();
  // Pick up bonuses recorded in a map tab while this farm list is open.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes[BONUS_KEY] || changes[DB_KEY] || changes[SCAN_DATA_KEY] || changes[REPORT_TYPES_KEY])) load();
  });
  // React re-renders rows on list refresh, expand and village switch.
  const root = document.querySelector(".buildRallyPointFarmList") || document.getElementById("content") || document.body;
  new MutationObserver(scheduleDecorate).observe(root, { childList: true, subtree: true });
})();
