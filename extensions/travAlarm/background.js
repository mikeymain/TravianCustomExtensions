/**
 * TRAVIAN WATCHMAN PRO - BACKGROUND SCRIPT
 * Version: 6.0 (MV3 Service Worker — audio via Offscreen API)
 *
 * Audio playback is handled by offscreen.js via the Chrome Offscreen API.
 * The offscreen document receives SYNC_SOUND / STOP_SOUND / SET_VOLUME messages.
 */

/* global chrome */

if (typeof importScripts === "function") importScripts("attack-state.js");

let alarms = [];
let dismissedAttacks = [];
// World timer alarms (⭐ BP end / oasis respawn) the user deleted: {name, at}.
// Pages resend them on every load, so deletions must be remembered.
let dismissedWorld = [];
// A resent world alarm within this distance of a dismissed one is the same event.
const WORLD_DISMISS_MATCH_MS = 6 * 60 * 60 * 1000;

function pruneDismissedWorld(list, now) {
  return (Array.isArray(list) ? list : []).filter(
    (d) => d && typeof d.name === "string" && Number.isFinite(d.at) && d.at > now - WORLD_DISMISS_MATCH_MS,
  );
}

function isDismissedWorld(name, at) {
  return dismissedWorld.some(
    (d) => d.name === name && Math.abs(d.at - at) < WORLD_DISMISS_MATCH_MS,
  );
}
let soundQueue = Promise.resolve();
const DEFAULT_SOUND_CATEGORIES = {
  attack: true,
  hero: true,
  building: true,
  farmlist: true,
  storage: true,
  training: true,
  culture: true,
  custom: true,
  daily: true,
  auto: true,
};
let soundCategories = { ...DEFAULT_SOUND_CATEGORIES };
let volume = 80;
let soundEnabled = true;
let _stateLoaded = false;

const STORAGE_KEYS = {
  ALARMS: "_w4a",
  SOUND_CATEGORIES: "_w4sc_snd",
  DISMISSED_ATTACKS: "_w4ad",
  DISMISSED_WORLD: "_w4wd",
  VOLUME: "_w4vol",
  SOUND_ENABLED: "_w4snd_on",
};
const ALARM_TICK = "_w4tick";

// Content scripts can't read chrome.idle, so publish the system idle state to
// storage. They pause background fetches once nobody has touched the computer
// for 10 minutes or the screen is locked.
const IDLE_KEY = "_w4idle";
const IDLE_SECONDS = 600;
if (chrome.idle) {
  const publishIdle = (state) => chrome.storage.local.set({ [IDLE_KEY]: state });
  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  chrome.idle.onStateChanged.addListener(publishIdle);
  chrome.idle.queryState(IDLE_SECONDS, publishIdle);
}

const DUPLICATE_THRESHOLD_MS = 5000; // two alarms with the same name within 5s = duplicate

// The last few Farm List restarts, kept locally so an unexpected one can be traced.
const FARM_LOG_KEY = "_w4flog";
const FARM_LOG_SIZE = 10;
let farmLogQueue = Promise.resolve();
function logFarmRestart(alarm, via, from, sender) {
  if (alarm.customType !== "farmlist" || from === alarm.scheduledTime) return;
  const entry = { at: Date.now(), via, from, to: alarm.scheduledTime, url: sender?.tab?.url || "" };
  farmLogQueue = farmLogQueue
    .then(async () => {
      const res = await chrome.storage.local.get(FARM_LOG_KEY);
      const log = Array.isArray(res[FARM_LOG_KEY]) ? res[FARM_LOG_KEY] : [];
      await chrome.storage.local.set({ [FARM_LOG_KEY]: [...log, entry].slice(-FARM_LOG_SIZE) });
    })
    .catch(() => {});
}
const isStickyPreset = (type) => type === "farmlist" || type === "daily";

// ==========================================
// CONTEXT MENU
// ==========================================
// Servers TravAlarm has run on (see server-ignore.js). A fresh install
// starts with none, so every server starts off. An update seeds the servers
// that already have alarms, so they stay on.
const KNOWN_SERVERS_KEY = "_tw_known_servers";
function knownServersFromAlarms(list) {
  const tags = (Array.isArray(list) ? list : [])
    .map((a) => (typeof a?.name === "string" ? a.name.match(/\[[^\]]+\]$/)?.[0] : null))
    .filter(Boolean);
  return [...new Set(tags)];
}
async function seedKnownServers(reason) {
  const res = await chrome.storage.local.get([KNOWN_SERVERS_KEY, "_w4a"]);
  if (Array.isArray(res[KNOWN_SERVERS_KEY])) return;
  const known = reason === "install" ? [] : knownServersFromAlarms(res._w4a);
  await chrome.storage.local.set({ [KNOWN_SERVERS_KEY]: known });
}

chrome.runtime.onInstalled.addListener((details) => {
  seedKnownServers(details?.reason).catch(() => {});
  chrome.contextMenus.create({
    id: "_tw-ctx",
    title: "Add to Alarm List",
    contexts: ["all"],
  });
  ensureTickAlarm();
  // FNPC no longer uses Rank Tracker's raid income (3.68).
  chrome.storage.local.remove("_w4raid").catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureTickAlarm();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "_tw-ctx") {
    chrome.tabs
      .sendMessage(tab.id, {
        type: "OPEN_CONTEXT_ADD",
        selectionText: info.selectionText || "",
      })
      .catch(() => {});
  }
});

// ==========================================
// TICK ALARM (replaces setInterval for MV3)
// ==========================================

function ensureTickAlarm() {
  chrome.alarms.get(ALARM_TICK, (existing) => {
    if (!existing) {
      chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
    }
  });
}

// Precision tick: schedule a one-shot wake-up at the earliest upcoming alarm's
// scheduledTime so we don't wait up to 60s for the periodic tick.
const PRECISION_TICK = "_w4pt";
let _precisionTimeout = null;

function schedulePreciseTick() {
  const now = Date.now();
  let earliest = Infinity;
  for (const a of alarms) {
    if (!a.silenced && !a.notified && a.scheduledTime > now) {
      earliest = Math.min(earliest, a.scheduledTime);
    }
    if (a.customType === "attack" && a.impactAt > now) {
      earliest = Math.min(earliest, a.impactAt);
    }
  }
  clearTimeout(_precisionTimeout);
  _precisionTimeout = null;
  if (earliest === Infinity) {
    chrome.alarms.clear(PRECISION_TICK);
    return;
  }

  const delayMs = earliest - now;

  // Best-effort foreground precision. Only chrome.alarms is durable across
  // worker suspension; timers do not keep a service worker alive.
  if (delayMs < 62000) {
    _precisionTimeout = setTimeout(
      () => {
        _precisionTimeout = null;
        runAlarmTick();
      },
      Math.max(delayMs, 100),
    ); // At least 100ms to avoid tight loops
  }

  // Also schedule a chrome.alarms one-shot as a durable fallback.
  // chrome.alarms persists across SW restarts. The min delay may be
  // clamped to ~30s, but it still reduces worst-case from 60s to ~30s.
  chrome.alarms.create(PRECISION_TICK, { when: earliest });
}

// ==========================================
// AUDIO DELEGATION (via Offscreen API)
// ==========================================

const generateId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function sendAudioMessage(message) {
  if (typeof handleTravAlarmAudio === "function") {
    handleTravAlarmAudio(message);
    return;
  }
  await chrome.runtime.sendMessage(message);
}

async function ensureOffscreen() {
  if (!chrome.offscreen) return;
  try {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Play alarm sounds for expired timers",
    });
  } catch {
    // Already exists — fine
  }
}

function classifyAlarmCategory(a) {
  if (a.customType === "farmlist") return "farmlist";
  const n = a.name || "";
  if (a.customType === "attack" || n.includes("🚨") || n.includes("⚠️"))
    return "attack";
  if (n.includes("⚔️")) return "hero";
  if (n.includes("🎓")) return "training";
  if (n.includes("🎉")) return "culture";
  if (a.customType === "storage" || n.includes("📦")) return "storage";
  if (a.customType === "daily") return "daily";
  if (n.startsWith("⭐")) return a.customType === "manual" ? "custom" : "auto";
  return "building";
}

// The master switch mutes every category without changing its own setting.
function isCategoryAudible(category) {
  return soundEnabled && soundCategories[category] !== false;
}

function syncAlarmSound(attackEvents, normal) {
  const message = {
    type: "SYNC_SOUND", normal, volume, attackEvents,
    activeAttackIds: !isCategoryAudible("attack") ? [] : alarms
      .filter(a => a.customType === "attack" && !a.silenced && !a.noSound && a.impactAt > Date.now())
      .map(a => a.id),
  };
  // Persist consumed events BEFORE playback; serialize updates so a slow
  // offscreen creation cannot let PLAY overtake a subsequent dismissal.
  const saved = saveState();
  soundQueue = soundQueue.catch(() => {}).then(async () => {
    await saved;
    // Don't create a fresh audio document for an idle tick. Still update an
    // existing one so dismissal, expiry and muting stop playback immediately.
    if (normal || attackEvents.length) await ensureOffscreen();
    // State may have changed while the document was opening. Never deliver a
    // queued cue for an attack that has since been dismissed, muted or landed.
    const eligible = new Set(!isCategoryAudible("attack") ? [] : alarms
      .filter(a => a.customType === "attack" && !a.silenced && !a.noSound && a.impactAt > Date.now())
      .map(a => a.id));
    message.activeAttackIds = message.activeAttackIds.filter(id => eligible.has(id));
    message.attackEvents = message.attackEvents.filter(event => eligible.has(event.id));
    message.normal &&= alarms.some(a => a.customType !== "attack" && !a.silenced &&
      !a.noSound && a.scheduledTime <= Date.now() && isCategoryAudible(classifyAlarmCategory(a)));
    message.volume = volume;
    try {
      await sendAudioMessage(message);
    } catch (error) {
      if (normal || attackEvents.length) throw error;
    }
  }).catch(error => console.warn("TravAlarm audio update failed", error));
}

function stopAlarmSound() {
  syncAlarmSound([], false);
  soundQueue = soundQueue.then(() => sendAudioMessage({ type: "STOP_SOUND" }))
    .catch(error => console.warn("TravAlarm audio stop failed", error));
}

// ==========================================
// STATE
// ==========================================

// Resolves once storage has been loaded into memory.
// GET_ACTIVE_ALARMS waits on this so a freshly-woken service worker never
// returns an empty alarm list before storage has been restored.
let _stateReadyResolve;
const stateReady = new Promise((resolve) => {
  _stateReadyResolve = resolve;
});

// Load State — runAlarmTick() deferred until storage is restored
chrome.storage.local
  .get([
    STORAGE_KEYS.ALARMS,
    STORAGE_KEYS.SOUND_CATEGORIES,
    STORAGE_KEYS.DISMISSED_ATTACKS,
    STORAGE_KEYS.DISMISSED_WORLD,
    STORAGE_KEYS.VOLUME,
    STORAGE_KEYS.SOUND_ENABLED,
  ])
  .then((res) => {
    // One malformed stored record must not stop the whole load: until it
    // finishes no message is answered and no alarm ever fires.
    const savedAlarms = (res[STORAGE_KEYS.ALARMS] || [])
      .filter((a) => a && typeof a === "object" && typeof a.name === "string")
      .map((a) => ({
        ...a,
        id: a.id || generateId(),
        isPinned: a.isPinned || false,
      }));

    // Merge
    const combined = [...savedAlarms, ...alarms];
    const uniqueMap = new Map();
    combined.forEach((item) => {
      const key = item.id || item.name;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, item);
      }
    });

    alarms = Array.from(uniqueMap.values()).flatMap((a) => {
      if (a.customType !== "attack") return [a];
      try {
        return [AttackState.normalize(a, Date.now())];
      } catch (error) {
        console.warn("TravAlarm dropped an unreadable attack alarm", a.name, error);
        return [];
      }
    });
    // Collapse legacy duplicates without replaying an already consumed phase.
    alarms = alarms.reduce((list, a) => {
      const old = a.customType === "attack" && list.find(x =>
        x.customType === "attack" && AttackState.same(x, a));
      if (old) {
        old.notified ||= a.notified;
        old.silenced ||= a.silenced;
      } else list.push(a);
      return list;
    }, []);
    if (res[STORAGE_KEYS.SOUND_CATEGORIES]) {
      soundCategories = {
        ...DEFAULT_SOUND_CATEGORIES,
        ...res[STORAGE_KEYS.SOUND_CATEGORIES],
      };
    }
    if (res[STORAGE_KEYS.VOLUME] != null) volume = res[STORAGE_KEYS.VOLUME];
    if (res[STORAGE_KEYS.SOUND_ENABLED] === false) soundEnabled = false;

    dismissedAttacks = AttackState.prune(
      res[STORAGE_KEYS.DISMISSED_ATTACKS] || [], Date.now());
    dismissedWorld = pruneDismissedWorld(res[STORAGE_KEYS.DISMISSED_WORLD], Date.now());

    // Signal that state is ready — deferred GET_ACTIVE_ALARMS can now respond
    _stateLoaded = true;
    _stateReadyResolve();

    // Now safe to run the tick — alarms array is populated from storage
    runAlarmTick();
  })
  // Left unresolved on purpose: saving now would overwrite the stored alarms.
  .catch((error) => console.error("TravAlarm could not load its state", error));

function saveState() {
  // Guard: don't overwrite persisted data before storage has loaded into memory.
  // A cold SW wake receives messages before the storage .then() resolves —
  // calling saveState() then would persist empty defaults, wiping all alarms.
  if (!_stateLoaded) return;
  return chrome.storage.local.set({
    [STORAGE_KEYS.ALARMS]: alarms,
    [STORAGE_KEYS.SOUND_CATEGORIES]: soundCategories,
    [STORAGE_KEYS.DISMISSED_ATTACKS]: dismissedAttacks,
    [STORAGE_KEYS.DISMISSED_WORLD]: dismissedWorld,
    [STORAGE_KEYS.VOLUME]: volume,
    [STORAGE_KEYS.SOUND_ENABLED]: soundEnabled,
  });
}

// ==========================================
// ALARM TICK LOGIC
// ==========================================

function runAlarmTick() {
  if (!_stateLoaded) return;
  const now = Date.now();
  const attackEvents = [];
  let normal = false;
  dismissedAttacks = AttackState.prune(dismissedAttacks, now);
  alarms = alarms.filter(a => {
    if (a.customType !== "attack" || a.impactAt > now) return true;
    AttackState.dismiss(dismissedAttacks, a);
    return false;
  });
  for (const a of alarms) {
    if (a.silenced || a.scheduledTime > now) continue;
    const audible = !a.noSound && isCategoryAudible(classifyAlarmCategory(a));
    if (a.customType === "attack") {
      if (!a.notified && audible) {
        attackEvents.push({ id: a.id, expiresAt: a.impactAt, phase: a.attackPhase });
      }
    } else if (audible) normal = true;
    // A consumed attack is never replayed by a tick, refresh or recheck.
    a.notified = true;
  }
  syncAlarmSound(attackEvents, normal);
  schedulePreciseTick();
}

// Run tick on every chrome.alarms fire — wait for storage to load first
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_TICK || alarm.name === PRECISION_TICK) {
    stateReady.then(() => runAlarmTick());
  }
});

// Ensure tick alarm exists on wake (runAlarmTick is called after storage loads above)
ensureTickAlarm();

// ==========================================
// HELPERS
// ==========================================

/**
 * Removes stale alarms of a given type that are no longer in the active set.
 * @param {string} type - customType to filter (e.g. "resource", "storage", "culture")
 * @param {string[]} activeNames - names still valid on the page
 * @param {string} serverTag - server identifier to scope the cleanup
 * @param {boolean} [keepExpired=false] - if true, keep alarms that have already fired
 * @param {boolean} [ignoreSilenced=false] - if true, silenced alarms are still removed when not in activeNames
 */
function filterStaleAlarms(
  type,
  activeNames,
  serverTag,
  keepExpired = false,
  ignoreSilenced = false,
) {
  const activeSet = new Set(activeNames || []);
  alarms = alarms.filter((a) => {
    if (a.customType !== type) return true;
    if (!a.name.includes(serverTag)) return true;
    if (keepExpired && a.scheduledTime <= Date.now()) return true;
    if (!ignoreSilenced && a.silenced) return true;
    return activeSet.has(a.name);
  });
}

// ==========================================
// GAME WORLD CALENDAR
// ==========================================
const WORLD_CALENDAR_URL = "https://lobby.legends.travian.com/api/calendar";

/**
 * Looks up a game world's start (unix seconds) and speed by its hostname.
 * @param {string} host - e.g. ts21.x2.international.travian.com
 * @returns {Promise<{start: number, speed: number|null}|null>}
 */
async function fetchWorldStart(host, fetchImpl = fetch) {
  if (typeof host !== "string" || !host.endsWith(".travian.com")) return null;
  const res = await fetchImpl(WORLD_CALENDAR_URL, { credentials: "omit" });
  if (!res.ok) throw new Error(`calendar HTTP ${res.status}`);
  const worlds = await res.json();
  if (!Array.isArray(worlds)) return null;
  // Only worlds that already started: a host can list its next round
  // while the current one is still running.
  const nowSec = Date.now() / 1000;
  const match = worlds.find((w) => {
    if (!(Number(w?.start) <= nowSec)) return false;
    try {
      return new URL(w?.metadata?.url).hostname === host;
    } catch {
      return false;
    }
  });
  const start = Number(match?.start);
  if (!Number.isFinite(start) || start <= 0) return null;
  const speed = Number(match.metadata.speed);
  return { start, speed: Number.isFinite(speed) ? speed : null };
}

// ==========================================
// MESSAGE LISTENER
// ==========================================
function handleMessage(msg, sender, sendResponse) {
  switch (msg.type) {
    case "REFRESH_ALARMS":
      // The outer listener gates ALL messages on storage load, in arrival order.
      msg.buildings.forEach((newB) => {
        const delay = parseInt(newB.delay, 10);
        if (isNaN(delay) || delay < 0) return;

        const now = Date.now();
        const newScheduledTime = now + delay;

        if (newB.customType === "world" && isDismissedWorld(newB.name, newScheduledTime)) return;

        if (newB.customType === "attack") {
          AttackState.upsert(alarms, dismissedAttacks, newB, now, generateId);
          return;
        }

        const stickyPreset = isStickyPreset(newB.customType);
        const matchesName = (a) => a.name === newB.name &&
          (a.customType === newB.customType || (!stickyPreset && !isStickyPreset(a.customType)));
        // For refreshable types, update an existing alarm in-place rather than creating a duplicate.
        // resource/storage: skip update if silenced and already past due (user dismissed it).
        // culture: update time but keep silenced state (no auto-un-silence on cultural alarms).
        const refreshTypes = [
          "training",
          "settler",
          "research",
          "resource",
          "storage",
          "culture",
          "farmlist",
          "daily",
          "hero",
          "world",
        ];
        if (refreshTypes.includes(newB.customType)) {
          let existing;
          if (newB.customType === "hero") {
            // Hero has one state at a time per server — match by customType + serverTag
            // so status transitions (e.g. "Going to Oasis" → "Returning") reuse the
            // same alarm record instead of accumulating stale expired duplicates.
            const newServerTag = newB.name.split(" ").pop();
            existing = alarms.find(
              (a) => a.customType === "hero" && a.name.endsWith(newServerTag),
            );
          } else {
            existing = alarms.find(matchesName);
          }
          if (existing) {
            // Re-selecting an unchanged farm preset must preserve even an overdue alarm.
            if (newB.customType === "farmlist" && Number(existing.recurring) === delay) return;
            if (stickyPreset) {
              existing.createdAt = now;
              existing.recurring = newB.recurring ?? existing.recurring;
            }

            if (newB.customType === "hero") {
              existing.name = newB.name;
              existing.noSound = newB.noSound || false;
            }
            // The overview only knows the finish time. Keep a matching building snapshot.
            if (newB.customType === "training" && existing.unitBatches && !newB.unitBatches &&
                Math.abs(existing.scheduledTime - newScheduledTime) <= 2000) return;
            if (newB.customType === "training" || newB.customType === "settler") {
              existing.unitBatches = newB.unitBatches;
            }
            const previousTime = existing.scheduledTime;
            existing.scheduledTime = newScheduledTime;
            if (Array.isArray(newB.partyEnds)) existing.partyEnds = newB.partyEnds;
            logFarmRestart(existing, "REFRESH_ALARMS", previousTime, sender);
            existing.notified = false;
            if (newB.customType !== "culture" && newB.customType !== "world")
              existing.silenced = false;
            return;
          }
        }

        const isDuplicate = alarms.some(
          (a) =>
            matchesName(a) &&
            Math.abs(a.scheduledTime - newScheduledTime) <
              DUPLICATE_THRESHOLD_MS,
        );
        if (!isDuplicate) {
          const isHero = newB.name.includes("⚔️");
          if (isHero) {
            const serverTag = newB.name.split(" ").pop();
            const idx = alarms.findIndex(
              (a) =>
                a.name.includes("⚔️") &&
                a.name.endsWith(serverTag) &&
                a.scheduledTime <= now,
            );
            if (idx !== -1) alarms.splice(idx, 1);
          } else if (newB.customType == null) {
            const buildingTagMatch = newB.name.match(
              /\((.+)\)\s*(\[[^\]]+\])$/,
            );
            if (buildingTagMatch) {
              const villagePart = buildingTagMatch[1];
              const serverTagPart = buildingTagMatch[2];
              // Strip the `#N` disambiguator the scanner appends to buildings
              // queued at the same time, leaving the base
              // "<name> lvl <n> (village) [tag]" identity. Alarms that share
              // this identity are distinct completions of the same upgrade on
              // different fields (e.g. leveling crops one-by-one) — keep them
              // until the user clears them, instead of letting a new same-named
              // build evict the earlier one.
              // Only evict alarms the user has acknowledged (silenced). A fired
              // but unacknowledged alarm (e.g. Cranny lvl 5 done while lvl 6 is
              // queued) must stay until the user clears it.
              const baseId = (n) => n.replace(/ #\d+$/, "");
              const newBaseId = baseId(newB.name);
              for (let i = alarms.length - 1; i >= 0; i--) {
                const a = alarms[i];
                if (
                  a.customType == null &&
                  !a.name.includes("⚔️") &&
                  !a.isPinned &&
                  baseId(a.name) !== newBaseId &&
                  a.name.includes(`(${villagePart})`) &&
                  a.name.includes(serverTagPart) &&
                  a.silenced === true
                ) {
                  alarms.splice(i, 1);
                }
              }
            }
          }
          alarms.push({
            id: generateId(),
            name: newB.name,
            scheduledTime: newScheduledTime,
            createdAt: now,
            notified: false,
            silenced: false,
            recurring: newB.recurring || 0,
            customType: newB.customType || null,
            isPinned: false,
            noSound: newB.noSound || false,
            ...(newB.unitBatches ? { unitBatches: newB.unitBatches } : {}),
            ...(Array.isArray(newB.partyEnds) ? { partyEnds: newB.partyEnds } : {}),
          });
        }
      });
      // Run a tick immediately after new alarms are added
      runAlarmTick();
      sendResponse({ ok: true });
      return true;

    case "GET_ACTIVE_ALARMS":
      sendResponse({ alarms, soundCategories, soundEnabled, volume });
      return true;

    case "STOP_SOUND_ONLY":
      stopAlarmSound();
      break;

    case "DELETE_ALARM": {
      const target = alarms.find((a) => a.id === msg.id || a.name === msg.name);

      // Older tabs send this when their stale sidebar has no attack marker.
      // Only the impact deadline or an explicit dismissal may expire a card.
      if (target?.customType === "attack" && msg.autoClear) break;

      if (target && target.customType === "attack") {
        AttackState.dismiss(dismissedAttacks, target);
      }
      if (target?.customType === "world") {
        dismissedWorld = [
          ...pruneDismissedWorld(dismissedWorld, Date.now()),
          { name: target.name, at: target.scheduledTime },
        ];
      }

      if (msg.id) alarms = alarms.filter((a) => a.id !== msg.id);
      else if (msg.name) alarms = alarms.filter((a) => a.name !== msg.name);

      runAlarmTick();
      break;
    }

    case "ATTACK_CLEARED":
      // A sidebar clear must not erase dismissal history for stale tabs.
      break;

    case "EDIT_ALARM": {
      const alarmToEdit = alarms.find((a) => a.id === msg.id);
      if (alarmToEdit && alarmToEdit.customType !== "attack") {
        if (alarmToEdit.customType === "farmlist" && msg.expectedScheduledTime !== undefined &&
            msg.expectedScheduledTime !== alarmToEdit.scheduledTime) break;
        if (msg.newName) alarmToEdit.name = msg.newName;
        // A Farm List card sends a delay without a name when clicked to reset.
        // Use the saved interval because the card may still have an older copy.
        const delay = alarmToEdit.customType === "farmlist" && msg.newName === undefined &&
          msg.newDelay !== undefined && alarmToEdit.recurring > 0
          ? Number(alarmToEdit.recurring)
          : msg.newDelay;
        if (delay) {
          const now = Date.now();
          const previousTime = alarmToEdit.scheduledTime;
          if (alarmToEdit.customType === "farmlist") alarmToEdit.recurring = delay;
          alarmToEdit.scheduledTime = now + delay;
          logFarmRestart(alarmToEdit, "EDIT_ALARM", previousTime, sender);
          alarmToEdit.createdAt = now;
          alarmToEdit.notified = false;
          alarmToEdit.silenced = false;
        }
        runAlarmTick();
      }
      break;
    }

    case "TOGGLE_PIN": {
      const pinTarget = alarms.find((a) => a.id === msg.id);
      if (pinTarget) {
        pinTarget.isPinned = !pinTarget.isPinned;
        saveState();
      }
      break;
    }

    case "CLEAR_STALE_TRAINING": {
      // Can't use filterStaleAlarms() here — training alarms support a legacy
      // name format (without the 🎓 prefix) that requires fuzzy matching below.
      const activeSet = new Set(msg.activeNames || []);
      alarms = alarms.filter((a) => {
        if (a.customType !== "training") return true;
        if (!a.name.includes(msg.serverTag)) return true;
        // Keep alarms that already fired — let user dismiss them manually
        if (a.scheduledTime <= Date.now()) return true;
        // Match both new (🎓) and old (no emoji) name formats
        if (activeSet.has(a.name)) return true;
        const legacyName = a.name.replace("🎓 ", "");
        if (activeSet.has("🎓 " + a.name) || activeSet.has(legacyName))
          return true;
        return false;
      });
      runAlarmTick();
      break;
    }

    case "CLEAR_STALE_RESOURCES":
      filterStaleAlarms("resource", msg.activeNames, msg.serverTag);
      runAlarmTick();
      break;

    case "CLEAR_STALE_STORAGE":
      filterStaleAlarms("storage", msg.activeNames, msg.serverTag, false, true);
      runAlarmTick();
      break;

    case "CLEAR_STALE_CELEBRATIONS":
      // keepExpired=true: alarms that already fired stay until user dismisses them
      filterStaleAlarms("culture", msg.activeNames, msg.serverTag, true);
      runAlarmTick();
      break;

    case "CLEAR_STALE_HERO":
      // Hero has one state per server — collapse any accumulated duplicates.
      // Drop expired hero alarms not in activeNames so stale "Going to Oasis"
      // or "Returning" entries from prior trips don't persist across cycles.
      filterStaleAlarms("hero", msg.activeNames, msg.serverTag, false);
      runAlarmTick();
      break;

    case "SILENCE_ALARM": {
      const silenceTarget = alarms.find((a) => a.id === msg.id);
      if (silenceTarget) {
        silenceTarget.silenced = true;
        runAlarmTick();
      }
      break;
    }

    case "SOUND_RECHECK":
      // Offscreen document finished playing a sound and cooldown expired —
      // re-evaluate alarms to see if sound should repeat.
      runAlarmTick();
      break;

    case "SET_SOUND_ENABLED":
      soundEnabled = !!msg.enabled;
      runAlarmTick();
      sendResponse({ soundEnabled });
      return true;

    case "SET_SOUND_CATEGORY":
      if (
        msg.category &&
        Object.prototype.hasOwnProperty.call(DEFAULT_SOUND_CATEGORIES, msg.category)
      ) {
        soundCategories[msg.category] = !!msg.enabled;
        runAlarmTick();
      }
      sendResponse({ soundCategories });
      return true;

    case "GET_WORLD_START":
      fetchWorldStart(msg.host)
        .then((world) => sendResponse({ world }))
        .catch((error) => sendResponse({ world: null, error: String(error) }));
      return true;

    case "SET_VOLUME":
      // Only process SET_VOLUME from content scripts (sender.tab exists).
      // The background itself forwards SET_VOLUME via chrome.runtime.sendMessage,
      // which is also received by the background's own onMessage listener —
      // without this guard, it creates an infinite recursion loop.
      if (!sender.tab) break;
      volume = msg.volume;
      saveState();
      ensureOffscreen()
        .then(() => sendAudioMessage({ type: "SET_VOLUME", volume }))
        .catch(error => console.warn("TravAlarm audio volume update failed", error));
      break;
  }
}

// Travian QoL reports a farm list Start click: restart Farm List cards with the
// same period from that moment, so both timers show the same time.
const FARM_START_MAX_SKEW_MS = 60000;
const FARM_START_MAX_INTERVAL_MS = 1440 * 60000;
function restartFarmListsFromStart(msg) {
  const at = Number(msg.at);
  const now = Date.now();
  if (!Number.isFinite(at) || Math.abs(now - at) > FARM_START_MAX_SKEW_MS) return false;
  const intervals = new Set((Array.isArray(msg.intervals) ? msg.intervals : [])
    .map(Number).filter((ms) => Number.isFinite(ms) && ms > 0 && ms <= FARM_START_MAX_INTERVAL_MS));
  let changed = false;
  for (const alarm of alarms) {
    if (alarm.customType !== "farmlist" || !intervals.has(Number(alarm.recurring))) continue;
    const previousTime = alarm.scheduledTime;
    alarm.scheduledTime = at + Number(alarm.recurring);
    alarm.createdAt = at;
    alarm.notified = false;
    alarm.silenced = false;
    logFarmRestart(alarm, "FARM_LISTS_STARTED", previousTime, null);
    changed = true;
  }
  if (changed) runAlarmTick();
  return changed;
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  // Extensions only (no externally_connectable web pages); one message type.
  if (!sender.id || sender.url && !sender.url.startsWith("chrome-extension://")) return false;
  if (!msg || msg.type !== "FARM_LISTS_STARTED") return false;
  stateReady
    .then(() => sendResponse({ ok: restartFarmListsFromStart(msg) }))
    .catch((error) => sendResponse({ ok: false, error: String(error) }));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Offscreen audio messages are handled only by the offscreen document.
  if (["SYNC_SOUND", "PLAY_SOUND", "STOP_SOUND"].includes(msg.type)) return false;
  if (msg.type === "SET_VOLUME" && !sender.tab) return false;
  stateReady.then(() => {
    const pending = handleMessage(msg, sender, sendResponse);
    if (pending !== true) sendResponse({ ok: true });
  }).catch(error => sendResponse({ ok: false, error: String(error) }));
  return true;
});
