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
  if (msg.type === "OPEN_CONTEXT_ADD") {
    let prefilled = generateSmartBuildingName();

    if (
      prefilled === CROP_OVERVIEW_LABEL ||
      window.location.pathname.includes("dorf1.php")
    ) {
      const cropAlarms = scanResources();

      if (cropAlarms && cropAlarms.length > 0) {
        api.runtime
          .sendMessage({
            type: "REFRESH_ALARMS",
            buildings: cropAlarms,
          })
          .then(() => syncState(true));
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
          .then(() => syncState(true));
      }
    }, 50);
  }
});

// ==========================================
// AUDIO PLAYBACK (delegated from background service worker)
// MV3 service workers cannot use HTMLAudioElement; content scripts can.
// ==========================================

const _audioCache = new Map(); // filename → Audio instance
let _playState = "idle"; // "idle" | "playing" | "cooldown"
let _audioUnlocked = false; // true once a user gesture has unlocked autoplay

function _requestSoundRecheck() {
  // After cooldown, ask the background to re-evaluate alarms immediately.
  // If alarms are still active, it will re-broadcast PLAY_SOUND.
  api.runtime.sendMessage({ type: "SOUND_RECHECK" }).catch(() => {});
}

/** Lazily creates and caches an Audio instance keyed by filename. */
function _getAudio(file, cooldownMs) {
  if (!_audioCache.has(file)) {
    const audio = new Audio(api.runtime.getURL(file));
    audio.loop = false;
    audio.onended = () => {
      if (_unlocking) return; // silent unlock play — ignore
      clearTimeout(_playingSafetyTimer);
      if (_playState !== "playing") return; // safety timer already reset state — ignore late onended
      _playState = "cooldown";
      setTimeout(() => {
        _playState = "idle";
        _requestSoundRecheck();
      }, cooldownMs);
    };
    _audioCache.set(file, audio);
  }
  return _audioCache.get(file);
}

/**
 * Pre-unlocks both Audio elements on the first user gesture.
 * Chrome blocks autoplay until a gesture occurs; calling play().pause() inside
 * the gesture handler marks the element as unlocked for all future programmatic calls.
 */
function _unlockAudio() {
  if (_audioUnlocked) return;
  _audioUnlocked = true;
  // Pre-create with correct cooldowns, then silently play+pause to bypass autoplay policy
  const files = [
    { file: "alarm.mp3", cooldownMs: 3000 },
    { file: "attack.mp3", cooldownMs: 1000 },
  ];
  _unlocking = true;
  let pending = files.length;
  const done = () => {
    if (--pending === 0) _unlocking = false;
  };
  files.forEach(({ file, cooldownMs }) => {
    const audio = _getAudio(file, cooldownMs);
    audio.muted = true;
    audio
      .play()
      .then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        done();
      })
      .catch(() => {
        audio.muted = false;
        done();
      });
  });
}

// Unlock on first click or keydown anywhere on the page
["click", "keydown", "touchstart"].forEach((evt) => {
  document.addEventListener(evt, _unlockAudio, {
    once: false,
    passive: true,
    capture: true,
  });
});

let _playingSafetyTimer = null;
let _unlocking = false; // true while silent unlock play+pause is in progress

function _playSound(type) {
  if (_playState !== "idle") return;
  _playState = "playing";
  const isAttack = type === "attack";
  const audio = isAttack
    ? _getAudio("attack.mp3", 1000)
    : _getAudio("alarm.mp3", 3000);
  if (isAttack) {
    // Stop normal alarm if it's playing so attack sound takes priority
    const norm = _audioCache.get("alarm.mp3");
    if (norm && !norm.paused) {
      norm.pause();
      norm.currentTime = 0;
    }
  }
  // Reset currentTime so the sound replays from the start on repeated triggers
  audio.currentTime = 0;

  // Safety: if onended never fires (e.g. tab backgrounded, audio suspended),
  // reset state after 15s so future sounds aren't blocked permanently.
  clearTimeout(_playingSafetyTimer);
  _playingSafetyTimer = setTimeout(() => {
    if (_playState === "playing") {
      _playState = "idle";
      _requestSoundRecheck();
    }
  }, 15000);

  audio.play().catch(() => {
    clearTimeout(_playingSafetyTimer);
    _playState = "idle";
  });
}

function _stopSound() {
  clearTimeout(_playingSafetyTimer);
  for (const audio of _audioCache.values()) {
    audio.pause();
    audio.currentTime = 0;
  }
  _playState = "idle";
}

api.runtime.onMessage.addListener((msg) => {
  if (msg.type === "PLAY_SOUND") {
    _playSound(msg.soundType || "normal");
  } else if (msg.type === "STOP_SOUND") {
    _stopSound();
  }
});

// ==========================================
// STARTUP
// ==========================================
const jitterMs = (ms) => Math.round(ms * (0.7 + Math.random() * 0.8));

const TIMING_INTERVALS = {
  STATE_SYNC: 200,
  TRAINING_INITIAL: 3000,
  TRAINING_REPEAT: 300000, // 5 min
  WAREHOUSE_INITIAL: 5000,
  WAREHOUSE_REPEAT: 120000, // 2 min
  CELEBRATIONS_INITIAL: 7000,
  CELEBRATIONS_REPEAT: 600000, // 10 min
  STORAGE_REGEN: 90000, // 1.5 min
  ATTACK_CHECK_INITIAL: 10000,
  ATTACK_CHECK_REPEAT: 120000, // 2 min
  HERO_SCAN_READY: 500,
};

const _activeIntervals = [];
let _scanObserver = null;
let _rafId = null;

const STORAGE_ALARM_ICONS = ["📦", "🌾"];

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
    fetchState.warehouse.lastTime = 0; // Reset cooldown to allow immediate re-fetch
    fetchWarehouseData();
  }
}

function startLoops() {
  _activeIntervals.push(
    setInterval(syncState, jitterMs(TIMING_INTERVALS.STATE_SYNC)),
  );
  setTimeout(fetchTrainingData, jitterMs(TIMING_INTERVALS.TRAINING_INITIAL));
  _activeIntervals.push(
    setInterval(fetchTrainingData, jitterMs(TIMING_INTERVALS.TRAINING_REPEAT)),
  );
  setTimeout(fetchWarehouseData, jitterMs(TIMING_INTERVALS.WAREHOUSE_INITIAL));
  _activeIntervals.push(
    setInterval(
      fetchWarehouseData,
      jitterMs(TIMING_INTERVALS.WAREHOUSE_REPEAT),
    ),
  );
  setTimeout(
    fetchCelebrationsData,
    jitterMs(TIMING_INTERVALS.CELEBRATIONS_INITIAL),
  );
  _activeIntervals.push(
    setInterval(
      fetchCelebrationsData,
      jitterMs(TIMING_INTERVALS.CELEBRATIONS_REPEAT),
    ),
  );

  // Auto-re-fetch warehouse when storage alarms expire (lightweight piggyback)
  _activeIntervals.push(
    setInterval(
      checkFiredStorageAlarms,
      jitterMs(TIMING_INTERVALS.STORAGE_REGEN),
    ),
  );
  setTimeout(
    checkResourceVillageAttacks,
    jitterMs(TIMING_INTERVALS.ATTACK_CHECK_INITIAL),
  );
  _activeIntervals.push(
    setInterval(
      checkResourceVillageAttacks,
      jitterMs(TIMING_INTERVALS.ATTACK_CHECK_REPEAT),
    ),
  );
  const loop = () => {
    tick();
    _rafId = requestAnimationFrame(loop);
  };
  _rafId = requestAnimationFrame(loop);
  _scanObserver = new MutationObserver(() => scan());
  _scanObserver.observe(document.body, { childList: true, subtree: true });

  setTimeout(() => {
    heroScanReady = true;
  }, jitterMs(TIMING_INTERVALS.HERO_SCAN_READY));

  scan();
}

window.addEventListener("pagehide", () => {
  _activeIntervals.forEach((id) => clearInterval(id));
  _activeIntervals.length = 0;
  if (_scanObserver) {
    _scanObserver.disconnect();
    _scanObserver = null;
  }
  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }
});

const { timerWidget, listContainer, toggleBtn, audioBtn } = createWidget();
loadShortcuts();
restoreSectionState().then(() => startLoops());
