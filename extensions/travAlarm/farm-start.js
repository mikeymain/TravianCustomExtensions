/**
 * Farm list Start buttons drive the Farm List alarm.
 *
 * A real click on "Start" or "Start all" records when each list was sent and
 * restarts this server's Farm List alarm. While a list is not due yet, its
 * Start button shows the time left instead of its label.
 */
const FarmStart = (() => {
  const STARTS_KEY = "_w4fls";
  const MAX_LISTS_PER_SERVER = 200;
  const START_BUTTON = "button.startFarmList";

  /** Farm List alarms of one server, soonest first. */
  function farmAlarms(alarms, tag) {
    return (Array.isArray(alarms) ? alarms : [])
      .filter((a) => a && a.customType === "farmlist" && Number(a.recurring) > 0 &&
        typeof a.name === "string" && a.name.endsWith(tag))
      .sort((a, b) => a.scheduledTime - b.scheduledTime);
  }

  /** Records a start time for each list id, keeping the newest lists. */
  function recordStarts(starts, tag, listIds, now) {
    const server = { ...((starts && starts[tag]) || {}) };
    for (const id of listIds) server[id] = now;
    const kept = Object.entries(server)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_LISTS_PER_SERVER);
    return { ...(starts || {}), [tag]: Object.fromEntries(kept) };
  }

  /**
   * Milliseconds until a list is due. Start all follows the alarm; a single
   * list follows its own last start when one is recorded.
   */
  function remainingMs(alarm, lastStart, now) {
    if (!alarm) return 0;
    if (Number.isFinite(lastStart)) return lastStart + Number(alarm.recurring) - now;
    return alarm.scheduledTime - now;
  }

  function formatLeft(ms) {
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  function listIdOf(button) {
    const wrapper = button.closest(".farmListWrapper");
    const input = wrapper && wrapper.querySelector("input[data-farm-list-id]");
    return input ? String(input.dataset.farmListId) : null;
  }

  const isStartAll = (button) => button.classList.contains("startAllFarmLists");

  function pageListIds(doc) {
    return [...doc.querySelectorAll(`.farmListWrapper ${START_BUTTON}:not(.startAllFarmLists):not(.disabled)`)]
      .map(listIdOf)
      .filter((id) => id !== null);
  }

  function paintButton(doc, button, left) {
    let label = button.querySelector(":scope > .tw-fl-left");
    if (left <= 0) {
      if (label) label.remove();
      button.classList.remove("tw-fl-wait");
      return;
    }
    if (!label) {
      label = doc.createElement("span");
      label.className = "tw-fl-left";
      button.appendChild(label);
    }
    button.classList.add("tw-fl-wait");
    const text = formatLeft(left);
    if (label.textContent !== text) label.textContent = text;
  }

  function init({ api, doc, tag }) {
    let alarms = [];
    let starts = {};

    const paint = () => {
      const alarm = farmAlarms(alarms, tag)[0];
      const now = Date.now();
      const server = starts[tag] || {};
      for (const button of doc.querySelectorAll(START_BUTTON)) {
        const id = isStartAll(button) ? null : listIdOf(button);
        paintButton(doc, button, remainingMs(alarm, id === null ? NaN : server[id], now));
      }
    };

    const onClick = (ev) => {
      if (!ev.isTrusted) return;
      const button = ev.target.closest && ev.target.closest(`${START_BUTTON}:not(.disabled)`);
      if (!button) return;
      const id = isStartAll(button) ? null : listIdOf(button);
      // A collapsed list has no id on the page; it still restarts the alarm.
      const ids = isStartAll(button) ? pageListIds(doc) : id === null ? [] : [id];
      starts = recordStarts(starts, tag, ids, Date.now());
      api.storage.local.set({ [STARTS_KEY]: starts }).catch(() => {});
      api.runtime.sendMessage({ type: "FARM_LISTS_STARTED", serverTag: tag }).catch(() => {});
    };

    api.storage.local.get(["_w4a", STARTS_KEY]).then((res) => {
      alarms = Array.isArray(res._w4a) ? res._w4a : [];
      starts = res[STARTS_KEY] && typeof res[STARTS_KEY] === "object" ? res[STARTS_KEY] : {};
      paint();
    }).catch(() => {});

    api.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes._w4a) alarms = Array.isArray(changes._w4a.newValue) ? changes._w4a.newValue : [];
      if (changes[STARTS_KEY]) starts = changes[STARTS_KEY].newValue || {};
      if (changes._w4a || changes[STARTS_KEY]) paint();
    });

    // Window capture runs before page and other extension handlers can stop the click.
    window.addEventListener("click", onClick, true);
    setInterval(paint, 1000);
  }

  function isFarmListPage(doc, loc) {
    const url = loc.pathname + loc.search;
    return (/^\/(build\.php|building)\b/.test(url) && /\btt=99\b/.test(url)) ||
      doc.querySelector(".farmListWrapper") !== null;
  }

  return { farmAlarms, recordStarts, remainingMs, formatLeft, paintButton, init, isFarmListPage, STARTS_KEY };
})();

if (typeof module !== "undefined" && module.exports) module.exports = FarmStart;
