/**
 * report-hp.js — On an oasis battle report where the hero attacked, shows the
 * hero HP loss the map panel expected when its Send link was clicked
 * (stashHeroExpectation in utils.js) next to the hero health the report shows.
 *
 * The "Hero health" row comes from Travian QoL (loot-calc). When that row is
 * missing, an own "Expected hero health" row is added to the statistics table.
 * Read-only: no requests, no clicks.
 */
(() => {
  const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
  const KEY = "_hx" + location.hostname.replace(/\./g, "").slice(0, 4); // heroExpectKey() in utils.js
  // Inserted nodes are tracked here, not by a class, so the page DOM carries
  // no extension-specific identifier.
  let added = null;
  const hasMark = (root) => !!added && root.contains(added);
  // The hero is on one trip at a time, so the latest send before the report
  // is the one it reports on. This only covers clock skew.
  const TIME_TOLERANCE_MS = 2 * 60 * 1000;
  const DAY_S = 24 * 60 * 60;
  const QUARTER_HOUR_S = 15 * 60;
  const OWN_ROW_DELAY_MS = 3000;

  // Strips bidi marks and turns the Unicode minus into "-".
  const clean = (s) => String(s || "").replace(/[‎‏‪-‮]/g, "").replace(/−/g, "-").trim();

  function reportTarget(root) {
    const x = parseInt(clean(root.querySelector(".subject .coordinateX")?.textContent).replace(/[()]/g, ""), 10);
    const y = parseInt(clean(root.querySelector(".subject .coordinateY")?.textContent).replace(/[()]/g, ""), 10);
    return Number.isFinite(x) && Number.isFinite(y) ? `${x}|${y}` : null;
  }

  // Offset in seconds of the account's display time zone from UTC, read from
  // the header clock: its .timer value is epoch seconds and its text the
  // displayed time of day. Null when the clock is missing.
  function displayOffsetS() {
    const clock = document.querySelector("#servertime");
    const epoch = Number(clock?.querySelector(".timer")?.getAttribute("value"));
    const m = clean(clock?.textContent).match(/(\d{1,2}):(\d{2}):(\d{2})/);
    if (!Number.isFinite(epoch) || epoch <= 0 || !m) return null;
    const shown = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    let diff = (shown - (epoch % DAY_S)) % DAY_S;
    if (diff > DAY_S / 2) diff -= DAY_S;
    if (diff <= -DAY_S / 2) diff += DAY_S;
    return Math.round(diff / QUARTER_HOUR_S) * QUARTER_HOUR_S;
  }

  // "16.12.26, 03:19:29" (DD.MM.YY, account time zone) → epoch ms, or null.
  function reportTime(root) {
    const m = clean(root.querySelector(".time .text")?.textContent)
      .match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const parts = [year, Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] || 0)];
    const offset = displayOffsetS();
    const t = offset == null ? new Date(...parts).getTime() : Date.UTC(...parts) - offset * 1000;
    return Number.isFinite(t) ? t : null;
  }

  // The most recent expectation sent before the report, else the most recent.
  function pickExpectation(list, reportMs) {
    const valid = (Array.isArray(list) ? list : []).filter(
      (e) => Number.isFinite(e?.ts) && Number.isFinite(e?.lo) && Number.isFinite(e?.hi),
    );
    if (!valid.length) return null;
    const sorted = [...valid].sort((a, b) => a.ts - b.ts);
    if (reportMs == null) return sorted[sorted.length - 1];
    const before = sorted.filter((e) => e.ts <= reportMs + TIME_TOLERANCE_MS);
    return before.length ? before[before.length - 1] : null;
  }

  const fmtHp = (e) => `−${e.lo === e.hi ? e.lo : `${e.lo} to ${e.hi}`}%`;

  // True when the attacker's unit table has a hero count above zero on an
  // oasis (nature defender) report.
  function heroAttackedOasis(root) {
    if (!root.querySelector("img.unit.u31")) return false;
    const heroTable = [...root.querySelectorAll(".role.attacker table")].find((t) => t.querySelector("tbody.units img.unit.uhero"));
    // The sent-units row carries the troopCount icon; the row after it lists losses.
    const sentRow = heroTable?.querySelector("tbody.units i.troopCount_small")?.closest("tr")
      ?? heroTable?.querySelectorAll("tbody.units")[1]?.querySelector("tr");
    const counts = sentRow?.querySelectorAll("td.unit");
    if (!counts?.length) return false;
    return parseInt(clean(counts[counts.length - 1].textContent), 10) > 0;
  }

  function annotateQolRow(row, exp) {
    const value = row.querySelector(".value");
    if (!value) return false;
    const span = document.createElement("span");
    added = span;
    span.textContent = ` · expected ${fmtHp(exp)}`;
    span.style.opacity = "0.75";
    value.after(span);
    return true;
  }

  function addOwnRow(stats, exp) {
    const row = document.createElement("tr");
    added = row;
    const th = document.createElement("th");
    th.textContent = "Expected hero health";
    const td = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "inlineIcon ";
    const icon = document.createElement("img");
    icon.src = "/img/x.gif";
    icon.className = "injury";
    icon.alt = "Health";
    const value = document.createElement("span");
    value.className = "value ";
    value.textContent = fmtHp(exp);
    wrap.append(icon, value);
    td.append(wrap);
    row.append(th, td, document.createElement("td"));
    stats.appendChild(row);
  }

  async function loadExpectation(root) {
    const xy = reportTarget(root);
    if (!xy) return null;
    let stored;
    try {
      stored = await browser.storage.local.get(KEY);
    } catch {
      return null;
    }
    return pickExpectation(stored?.[KEY]?.[xy], reportTime(root));
  }

  let pending = null;
  let ownRowTimer = null;

  async function apply() {
    const root = document.querySelector("#reportWrapper");
    if (!root || hasMark(root) || !heroAttackedOasis(root)) return;
    pending ??= loadExpectation(root);
    const exp = await pending;
    if (!exp || hasMark(root)) return;
    const qolRow = root.querySelector(".tlw-hp-row");
    if (qolRow) {
      clearTimeout(ownRowTimer);
      annotateQolRow(qolRow, exp);
      return;
    }
    // Give Travian QoL time to add its row before adding an own one.
    ownRowTimer ??= setTimeout(() => {
      const stats = root.querySelector("table.combatStatistic tbody");
      if (stats && !hasMark(root) && !root.querySelector(".tlw-hp-row")) addOwnRow(stats, exp);
      else apply();
    }, OWN_ROW_DELAY_MS);
  }

  // A report opened from the list can replace #reportWrapper without a page
  // load, so a new wrapper starts a fresh lookup.
  let lastRoot = null;
  function onChange() {
    const root = document.querySelector("#reportWrapper");
    if (root !== lastRoot) {
      lastRoot = root;
      pending = null;
      clearTimeout(ownRowTimer);
      ownRowTimer = null;
    }
    apply();
  }

  new MutationObserver(onChange).observe(document.documentElement, { childList: true, subtree: true });
  onChange();
})();
