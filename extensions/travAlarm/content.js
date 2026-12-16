/**
 * TRAVIAN WATCHMAN PRO - ENTRY POINT
 * Version: 5.9 (Remote Fetch, Auto-Regen, Auto-Prod Fetch & Server Isolation)
 *
 * Load order (manifest.json):
 *   state.js → helpers.js → fetchers.js → scanners.js → ui.js → content.js
 */

// ==========================================
// MESSAGE LISTENER
// ==========================================
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "OPEN_CONTEXT_ADD" && !serverIgnored) {
    let prefilled = generateSmartBuildingName();

    if (
      prefilled === CROP_OVERVIEW_LABEL ||
      /^\/(dorf1\.php|resources)$/.test(window.location.pathname)
    ) {
      const cropAlarms = scanResources();

      if (cropAlarms && cropAlarms.length > 0) {
        api.runtime
          .sendMessage({
            type: "REFRESH_ALARMS",
            buildings: cropAlarms,
          })
          .then(() => syncState());
        return;
      }
    }

    prefilled = prefilled.replace(/,/g, "").replace(/\s+/g, " ").trim();
    setTimeout(() => {
      const name = prompt("Enter Alarm Name:", prefilled);
      if (!name) return;
      let text = msg.selectionText;
      let sourceNode = null;
      if (!text) {
        sourceNode = document.querySelector(
          ".window .timer, #content .timer, .buildDuration .timer",
        );
        if (sourceNode) text = sourceNode.innerText;
      }
      let d = calculateDelayFromSmartText(text, sourceNode);
      if (d === null) {
        const t = prompt(
          "Could not auto-detect time. Enter duration (e.g. 15, 1:30):",
        );
        if (t) d = parseSmartDuration(t);
      }
      if (d !== null && d > 0) {
        api.runtime
          .sendMessage({
            type: "REFRESH_ALARMS",
            buildings: [
              {
                name: `⭐ ${name} | ${getActiveVillageName()} ${serverTag}`,
                delay: d - 5000,
                customType: "manual",
              },
            ],
          })
          .then(() => syncState());
      }
    }, 50);
  }
});

// ==========================================
// STARTUP
// ==========================================

const TIMING_INTERVALS = {
  STATE_SYNC: 15000, // safety net; changes are pushed via storage.onChanged
  TRAINING_INITIAL: 3000,
  TRAINING_REPEAT: 300000, // 5 min
  WAREHOUSE_INITIAL: 5000,
  WAREHOUSE_REPEAT: 120000, // 2 min
  CELEBRATIONS_INITIAL: 7000,
  CELEBRATIONS_REPEAT: 600000, // 10 min
  STORAGE_REGEN: 90000, // 1.5 min
  HERO_INITIAL: 3000,
  HERO_REPEAT: 60000,
};

const STORAGE_ALARM_ICONS = ["📦", "🌾"];

// Elements the game updates every second on its own.
const GAME_TICK_SELECTOR = ".timer, #servertime, #stockBar";

/** Detects newly-fired storage/resource alarms and triggers an immediate warehouse re-fetch. */
function checkFiredStorageAlarms() {
  const now = Date.now();
  let anyNewlyFired = false;

  currentAlarms.forEach((a) => {
    const isStorageAlarm =
      STORAGE_ALARM_ICONS.some((ic) => a.name.includes(ic)) ||
      a.customType === "storage";
    if (!isStorageAlarm) return;
    const uid = a.id || a.name;
    if (a.scheduledTime <= now && !_firedResourceAlarms.has(uid)) {
      _firedResourceAlarms.add(uid);
      anyNewlyFired = true;
    }
  });

  // Remove entries for alarms that no longer exist
  const activeUids = new Set(currentAlarms.map((a) => a.id || a.name));
  for (const uid of _firedResourceAlarms) {
    if (!activeUids.has(uid)) _firedResourceAlarms.delete(uid);
  }

  if (anyNewlyFired) {
    resetFetchCooldown("warehouse"); // allow an immediate re-fetch
    fetchWarehouseData();
  }
}

/**
 * Runs fn after a jittered initial delay, then again after a fresh jittered
 * delay each time, so requests never settle into a fixed period.
 */
function every(fn, initialMs, repeatMs) {
  const run = () => {
    if (!isContextAlive()) return;
    fn();
    setTimeout(run, jitterMs(repeatMs));
  };
  setTimeout(run, jitterMs(initialMs));
}

function startLoops(firstAlarms) {
  // Alarm state lives in the background, which persists every change to
  // storage — sync on those changes instead of polling. The slow interval is
  // only a safety net (e.g. a silenced alarm passing its finish time).
  let syncTimer = 0;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || syncTimer) return;
    if (!changes._w4a && !changes._w4sc_snd && !changes._w4vol && !changes._w4snd_on) return;
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      syncState();
    }, 50);
  });
  // Paint the stored state first, then take the background's live state.
  syncState(firstAlarms).finally(() => syncState());
  const syncInterval = setInterval(() => {
    if (!isContextAlive()) return clearInterval(syncInterval);
    syncState();
  }, jitterMs(TIMING_INTERVALS.STATE_SYNC));

  every(fetchTrainingData, TIMING_INTERVALS.TRAINING_INITIAL, TIMING_INTERVALS.TRAINING_REPEAT);
  every(fetchWarehouseData, TIMING_INTERVALS.WAREHOUSE_INITIAL, TIMING_INTERVALS.WAREHOUSE_REPEAT);
  every(fetchCelebrationsData, TIMING_INTERVALS.CELEBRATIONS_INITIAL, TIMING_INTERVALS.CELEBRATIONS_REPEAT);
  every(fetchHeroData, TIMING_INTERVALS.HERO_INITIAL, TIMING_INTERVALS.HERO_REPEAT);
  // Auto-re-fetch warehouse when storage alarms expire (lightweight piggyback)
  setInterval(checkFiredStorageAlarms, jitterMs(TIMING_INTERVALS.STORAGE_REGEN));

  // Countdowns show whole seconds: tick just after each second boundary, skip
  // while the tab is hidden and catch up as soon as it is shown again.
  const loop = () => {
    if (!document.hidden) {
      tick();
    }
    setTimeout(loop, 1005 - (Date.now() % 1000));
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  loop();

  // Re-scan the page after it changes, at most every 300ms. Mutations inside
  // our own widget/tooltip are ignored — scan() re-renders the widget, so
  // reacting to those would loop and thrash the section scroll position.
  // The game's own once-a-second ticks (countdowns, server clock, stock bar)
  // are ignored too: otherwise every open tab rescans, writes storage and
  // re-saves all alarms every second.
  let scanTimer = 0;
  // The farm list countdowns rewrite their Start buttons every second.
  const isFarmStartLabel = (node) => {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return !!el?.closest("button.startFarmList");
  };
  const isGameTick = (node) => {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return !!el?.closest(GAME_TICK_SELECTOR);
  };
  new MutationObserver((mutations) => {
    if (scanTimer) return;
    const tooltip = document.getElementById("_tw-tt");
    const external = mutations.some(
      (m) =>
        !timerWidget.contains(m.target) &&
        !tooltip?.contains(m.target) &&
        !isGameTick(m.target) &&
        !isFarmStartLabel(m.target),
    );
    if (external) {
      scanTimer = setTimeout(() => {
        scanTimer = 0;
        scan();
      }, 300);
    }
  }).observe(document.body, { childList: true, subtree: true });

  scan();
  if (FarmStart.isFarmListPage(document, location)) {
    FarmStart.init({ api, doc: document, tag: serverTag });
  }
}

// An ignored server gets no widget, scans or fetches — only the resume pill.
let serverIgnored = false;
// Widget refs are globals: ui.js, scanners.js and startLoops read them.
let timerWidget, listContainer, toggleBtn, audioBtn;
resolveHostIgnored().then((ignored) => {
  serverIgnored = ignored;
  if (ignored) renderIgnoredPill();
  else startTravAlarm();
});

function startTravAlarm() {
  // Remove stale localStorage keys from pre-3.48 versions (STO-01 detection vector).
  try {
    const stale = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (/^_wpt_|^_wpm_|^_twFetchTs_|^_twGranaryTs_|^_twRallyTs_|^_twWorldTry_/.test(k))) {
        stale.push(k);
      }
    }
    stale.forEach((k) => localStorage.removeItem(k));
  } catch {}

  // FNPC moved to the NPC Calculator extension (3.76): drop its cached data.
  try {
    api.storage.local.remove(["_w4deliv", "_w4raidlog"]).catch(() => {});
  } catch {}

  ({ timerWidget, listContainer, toggleBtn, audioBtn } = createWidget());
  loadShortcuts();
  loadWorldTimers().catch((err) =>
    console.warn("[TravAlarm] world timers unavailable:", err),
  );
  // First paint reads the alarms the background persists, so the list shows
  // without waiting for a sleeping service worker to wake and load. startLoops
  // then syncs with the background for the live state.
  const storedAlarms = readStoredAlarmState();
  Promise.all([loadProdCache(), restoreSectionState(), restoreVillageColors()]).then(() => {
    startLoops(storedAlarms);
  });
}

/** The background's persisted alarm state, in the GET_ACTIVE_ALARMS shape. */
async function readStoredAlarmState() {
  try {
    const res = await api.storage.local.get(["_w4a", "_w4sc_snd", "_w4snd_on", "_w4vol"]);
    const alarms = Array.isArray(res._w4a)
      ? res._w4a.filter((a) => a && typeof a.name === "string" && Number.isFinite(a.scheduledTime))
      : [];
    return {
      alarms,
      soundCategories: res._w4sc_snd || {},
      soundEnabled: res._w4snd_on !== false,
      volume: res._w4vol ?? null,
    };
  } catch {
    return null;
  }
}
