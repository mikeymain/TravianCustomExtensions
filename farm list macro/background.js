/**
 * @fileoverview Background service worker for Macro Recorder Pro.
 * Manages macro execution, scheduling, persistence, and cross-tab communication.
 * * @version 4.2.0
 * @license MIT
 */

'use strict';

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIGURATION & CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

/** @constant {number} Keepalive alarm interval in minutes */
const KEEPALIVE_INTERVAL_MINUTES = 1;

/** @constant {number[]} Exponential backoff delays for retrying failed steps (ms) */
const RETRY_DELAYS_MS = Object.freeze([300, 600, 1200, 2000, 3500, 5000, 7000]);

/** @constant {number} Minimum delay between loop iterations (seconds) */
const MIN_LOOP_DELAY_SEC = 15;

/** @constant {number} Warning notification lead time before macro runs (seconds) */
const WARNING_LEAD_TIME_SEC = 15;

/** @constant {number} Maximum age for persisted runner data (hours) */
const STALE_RUNNER_HOURS = 24;

/** @constant {string} Prefix for runner storage keys */
const STORAGE_PREFIX = 'pendingRunner_';

/** @constant {number} Delay between consecutive macro executions (ms) */
const INTER_MACRO_DELAY_MS = 500;

/** @constant {number} Max consecutive step failures before stopping */
const MAX_CONSECUTIVE_FAILURES = 5;

// ═══════════════════════════════════════════════════════════════════════════════
// STATE MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} Runner
 * @property {string} runnerId - Unique identifier for this runner instance
 * @property {number} tabId - Target browser tab ID
 * @property {string} macroId - ID of the macro being executed
 * @property {string} macroName - Display name of the macro
 * @property {boolean} isRunning - Whether the runner is active
 * @property {boolean} isLooping - Whether the runner should repeat
 * @property {boolean} isWaiting - Whether the runner is waiting for next iteration
 * @property {boolean} isPaused - Whether the runner is paused
 * @property {number} speed - Execution speed multiplier (0.1-10)
 * @property {number} interval - Time between loops (minutes)
 * @property {number} variance - Random variance for interval (seconds)
 * @property {Array<Object>} steps - Macro steps to execute
 * @property {number} stepIndex - Current step index
 * @property {number} total - Total number of steps
 * @property {string} label - Display label for the runner
 * @property {number} nextRunAt - Timestamp for next scheduled run
 * @property {number} pausedRemaining - Seconds remaining when timer was paused (0 = not timer-paused)
 */

/** @type {Map<string, Runner>} Active runners keyed by runnerId */
const runners = new Map();

/** @type {Set<string>} Runner IDs currently executing (prevents concurrent runs) */
const runnerLocks = new Set();

/** @type {string[]} Queue of runner IDs waiting to execute */
const executionQueue = [];

/** @type {boolean} Whether the queue processor is currently running */
let isProcessingQueue = false;

// ═══════════════════════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Pause execution for a specified duration.
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Generate a unique runner ID.
 * @returns {string} Unique identifier
 */
const generateRunnerId = () => 
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/**
 * Log an error with context.
 * @param {string} context - Function/area where error occurred
 * @param {Error|string} error - The error object or message
 */
function logError(context, error) {
  console.error(`[MacroRecorder:${context}]`, error);
}

/**
 * Format seconds into human-readable duration string.
 * @param {number} seconds - Number of seconds
 * @returns {string} Formatted string (e.g., "5s", "2m 30s", "1h 15m")
 */
function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  }
  
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Clamp a number between min and max values.
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @returns {number} Clamped value
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// ═══════════════════════════════════════════════════════════════════════════════
// MESSAGING UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Send a message to the popup (if open). Failures are silently ignored.
 * @param {Object} message - Message to send
 */
function notifyPopup(message) {
  browser.runtime.sendMessage(message).catch(() => {});
}

/**
 * Send a log message to the popup.
 * @param {string} message - Log message
 */
function logToPopup(message) {
  notifyPopup({ action: 'log', message });
}

/**
 * Broadcast state update to popup and all content scripts.
 * @param {Object} payload - State update payload
 */
async function broadcastState(payload) {
  // Notify popup
  notifyPopup(payload);
  
  // Notify all tabs
  try {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
      browser.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  } catch (err) {
    logError('broadcastState', err);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// RUNNER QUERIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Get all runners associated with a specific tab.
 * @param {number} tabId - Browser tab ID
 * @returns {Array<{runnerId: string, runner: Runner}>}
 */
function getRunnersForTab(tabId) {
  const result = [];
  for (const [runnerId, runner] of runners) {
    if (runner.tabId === tabId) {
      result.push({ runnerId, runner });
    }
  }
  return result;
}

/**
 * Check if a specific macro is already running on a tab.
 * @param {number} tabId - Browser tab ID
 * @param {string} macroId - Macro ID
 * @returns {boolean}
 */
function isMacroRunningOnTab(tabId, macroId) {
  for (const runner of runners.values()) {
    if (runner.tabId === tabId && runner.macroId === macroId && runner.isRunning) {
      return true;
    }
  }
  return false;
}

/**
 * Serialize a runner for transmission to popup/content scripts.
 * @param {Runner|null} runner - Runner to serialize
 * @returns {Object|null} Serialized runner data
 */
function serializeRunner(runner) {
  if (!runner) return null;
  
  return {
    runnerId: runner.runnerId,
    tabId: runner.tabId,
    macroId: runner.macroId,
    macroName: runner.macroName,
    isRunning: runner.isRunning,
    isLooping: runner.isLooping,
    isWaiting: runner.isWaiting,
    isPaused: runner.isPaused || false,
    stepIndex: runner.stepIndex,
    total: runner.total,
    nextRunAt: runner.nextRunAt,
    pausedRemaining: runner.pausedRemaining || 0,
    label: runner.label,
  };
}

/**
 * Broadcast runner state update.
 * @param {string} runnerId - Runner ID
 */
function broadcastRunner(runnerId) {
  const runner = runners.get(runnerId);
  broadcastState({
    action: 'runner_update',
    runnerId,
    runner: serializeRunner(runner),
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Initialize the background script:
 * - Restore persisted runners from storage
 * - Clean up stale alarms and data
 */
async function initialize() {
  try {
    // Restore persisted runners
    const storage = await browser.storage.local.get(null);
    const validTabIds = new Set(
      (await browser.tabs.query({})).map(t => t.id)
    );
    
    for (const [key, data] of Object.entries(storage)) {
      if (!key.startsWith(STORAGE_PREFIX) || !data?.isRunning) continue;
      
      // Check for stale data
      const isStale = data.persistedAt && 
        (Date.now() - data.persistedAt > STALE_RUNNER_HOURS * 60 * 60 * 1000);
      
      if (isStale || !validTabIds.has(data.tabId)) {
        await browser.storage.local.remove(key);
        continue;
      }
      
      // Restore runner
      runners.set(data.runnerId, {
        ...data,
        isRunning: true,
        isWaiting: true,
        isPaused: false,
        pausedRemaining: 0,
        stepIndex: 0,
      });
    }
    
    // Clean up orphaned alarms (kept 'focus' in the regex to clean up legacy alarms)
    const alarms = await browser.alarms.getAll();
    for (const alarm of alarms) {
      if (alarm.name === '__keepalive__') continue;
      
      const match = alarm.name.match(/^(?:runner|warning|focus)-(.+)$/);
      if (match) {
        const runnerId = match[1];
        const runner = runners.get(runnerId);
        
        if (!runner || !validTabIds.has(runner.tabId)) {
          await browser.alarms.clear(alarm.name);
          await clearPersistedRunner(runnerId);
          runners.delete(runnerId);
        }
      }
    }
    
    console.log(`[MacroRecorder] Initialized with ${runners.size} restored runner(s)`);
  } catch (err) {
    logError('initialize', err);
  }
}

// Run initialization
initialize();

// Create keepalive alarm
browser.alarms.create('__keepalive__', { 
  periodInMinutes: KEEPALIVE_INTERVAL_MINUTES 
});

// ═══════════════════════════════════════════════════════════════════════════════
// MESSAGE HANDLERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Central message router for all incoming messages.
 */
browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.action !== 'string') {
    sendResponse({ ok: false, reason: 'Invalid message format' });
    return;
  }
  
  const handlers = {
    start_macro_on_tab: () => handleStartMacro(msg, sendResponse),
    stop_runner: () => handleStopRunner(msg.runnerId, sendResponse),
    stop_all_on_tab: () => handleStopAllOnTab(msg.tabId, sendResponse),
    stop_all_macros: () => handleStopAll(sendResponse),
    get_runner_states: () => handleGetRunnerStates(sendResponse),
    pause_runner: () => handlePauseRunner(msg.runnerId, sendResponse),
    resume_runner: () => handleResumeRunner(msg.runnerId, sendResponse),
    log: () => { logToPopup(msg.message); sendResponse({ ok: true }); },
  };
  
  const handler = handlers[msg.action];
  if (handler) {
    const result = handler();
    // Return true for async handlers
    if (result instanceof Promise || msg.action === 'start_macro_on_tab' || msg.action === 'pause_runner' || msg.action === 'resume_runner') {
      return true;
    }
  } else {
    sendResponse({ ok: false, reason: `Unknown action: ${msg.action}` });
  }
});

/**
 * Handle request to start a macro on a tab.
 * @param {Object} msg - Message containing macro configuration
 * @param {Function} sendResponse - Response callback
 */
async function handleStartMacro(msg, sendResponse) {
  const { tabId, macroId, macroName, loop, interval, variance, speed, tabLabel, steps } = msg;
  
  // Validate inputs
  if (!Number.isInteger(tabId)) {
    sendResponse({ ok: false, reason: 'Invalid tabId' });
    return;
  }
  
  if (!Array.isArray(steps) || steps.length === 0) {
    sendResponse({ ok: false, reason: 'No steps provided' });
    return;
  }
  
  // Verify tab exists
  try {
    await browser.tabs.get(tabId);
  } catch {
    sendResponse({ ok: false, reason: 'Tab not found' });
    return;
  }
  
  // Check for duplicate macro on same tab
  if (isMacroRunningOnTab(tabId, macroId)) {
    sendResponse({ ok: false, reason: 'This macro is already running on this tab' });
    return;
  }
  
  // Create runner
  const runnerId = generateRunnerId();
  const runner = {
    runnerId,
    tabId,
    macroId,
    macroName: macroName || 'Unnamed Macro',
    isRunning: true,
    isLooping: Boolean(loop),
    isWaiting: false,
    isPaused: false,
    speed: clamp(speed ?? 1, 0.1, 10),
    interval: Math.max(0, interval ?? 1),
    variance: Math.max(0, variance ?? 0),
    steps,
    stepIndex: 0,
    total: steps.length,
    label: String(tabLabel ?? `Tab ${tabId}`).slice(0, 40),
    nextRunAt: 0,
    pausedRemaining: 0,
  };
  
  runners.set(runnerId, runner);
  sendResponse({ ok: true, runnerId });
  
  // Queue for execution
  queueRunner(runnerId);
}

/**
 * Handle request to stop a specific runner.
 * @param {string} runnerId - Runner to stop
 * @param {Function} sendResponse - Response callback
 */
function handleStopRunner(runnerId, sendResponse) {
  if (!runnerId || typeof runnerId !== 'string') {
    sendResponse({ ok: false, reason: 'Invalid runnerId' });
    return;
  }
  
  const runner = runners.get(runnerId);
  const label = runner ? `${runner.macroName} on ${runner.label}` : runnerId;
  
  stopRunner(runnerId, true);
  browser.alarms.clear(`runner-${runnerId}`);
  browser.alarms.clear(`warning-${runnerId}`);
  clearPersistedRunner(runnerId);
  
  logToPopup(`⏹ Stopped — ${label}`);
  sendResponse({ ok: true });
}

/**
 * Handle request to stop all runners on a specific tab.
 * @param {number} tabId - Tab ID
 * @param {Function} sendResponse - Response callback
 */
function handleStopAllOnTab(tabId, sendResponse) {
  if (typeof tabId !== 'number') {
    sendResponse({ ok: false, reason: 'Invalid tabId' });
    return;
  }
  
  const tabRunners = getRunnersForTab(tabId);
  let count = 0;
  
  for (const { runnerId } of tabRunners) {
    stopRunner(runnerId, true);
    browser.alarms.clear(`runner-${runnerId}`);
    browser.alarms.clear(`warning-${runnerId}`);
    clearPersistedRunner(runnerId);
    count++;
  }
  
  logToPopup(`⏹ Stopped ${count} runner(s) on tab.`);
  sendResponse({ ok: true, count });
}

/**
 * Handle request to stop all runners globally.
 * @param {Function} sendResponse - Response callback
 */
async function handleStopAll(sendResponse) {
  const count = runners.size;
  const runnerIds = [...runners.keys()];
  
  for (const runnerId of runnerIds) {
    stopRunner(runnerId, true);
    await browser.alarms.clear(`runner-${runnerId}`);
    await browser.alarms.clear(`warning-${runnerId}`);
    await clearPersistedRunner(runnerId);
  }
  
  logToPopup(`⏹ Stopped all ${count} runner(s).`);
  sendResponse({ ok: true });
}

/**
 * Handle request to pause a runner's timer.
 * When the runner is waiting (timer counting down), this pauses the countdown,
 * clears the alarms, and stores the remaining time so it can be resumed later.
 * @param {string} runnerId - Runner to pause
 * @param {Function} sendResponse - Response callback
 */
async function handlePauseRunner(runnerId, sendResponse) {
  if (!runnerId || typeof runnerId !== 'string') {
    sendResponse({ ok: false, reason: 'Invalid runnerId' });
    return;
  }
  
  const runner = runners.get(runnerId);
  if (!runner || !runner.isRunning) {
    sendResponse({ ok: false, reason: 'Runner not found or not running' });
    return;
  }
  
  if (!runner.isWaiting || !runner.nextRunAt) {
    sendResponse({ ok: false, reason: 'Runner is not waiting — timer cannot be paused' });
    return;
  }
  
  // Calculate remaining seconds before the next run
  const remainingSec = Math.max(0, (runner.nextRunAt - Date.now()) / 1000);
  
  // Clear the scheduled alarms
  await browser.alarms.clear(`runner-${runnerId}`);
  await browser.alarms.clear(`warning-${runnerId}`);
  
  // Store paused state
  runner.isPaused = true;
  runner.pausedRemaining = remainingSec;
  runner.nextRunAt = 0; // Clear — no longer counting toward a specific time
  
  broadcastRunner(runnerId);
  logToPopup(`⏸ Timer paused — ${runner.macroName} (${formatDuration(Math.round(remainingSec))} left)`);
  sendResponse({ ok: true });
}

/**
 * Handle request to resume a paused runner's timer.
 * Restores the countdown using the remaining time that was saved when paused,
 * and re-creates the alarms.
 * @param {string} runnerId - Runner to resume
 * @param {Function} sendResponse - Response callback
 */
async function handleResumeRunner(runnerId, sendResponse) {
  if (!runnerId || typeof runnerId !== 'string') {
    sendResponse({ ok: false, reason: 'Invalid runnerId' });
    return;
  }
  
  const runner = runners.get(runnerId);
  if (!runner || !runner.isRunning) {
    sendResponse({ ok: false, reason: 'Runner not found or not running' });
    return;
  }
  
  if (!runner.isPaused) {
    sendResponse({ ok: false, reason: 'Runner is not paused' });
    return;
  }
  
  const remainingSec = runner.pausedRemaining || MIN_LOOP_DELAY_SEC;
  
  // Restore the countdown
  runner.isPaused = false;
  runner.pausedRemaining = 0;
  runner.nextRunAt = Date.now() + remainingSec * 1000;
  
  // Re-create the alarms
  await browser.alarms.create(`runner-${runnerId}`, { delayInMinutes: remainingSec / 60 });
  
  if (remainingSec > WARNING_LEAD_TIME_SEC) {
    await browser.alarms.create(`warning-${runnerId}`, {
      delayInMinutes: (remainingSec - WARNING_LEAD_TIME_SEC) / 60,
    });
  }
  
  // Re-persist so the runner survives sleep with the updated nextRunAt
  await persistRunner(runnerId);
  
  broadcastRunner(runnerId);
  logToPopup(`▶ Timer resumed — ${runner.macroName} (${formatDuration(Math.round(remainingSec))} left)`);
  sendResponse({ ok: true });
}

/**
 * Handle request to get all runner states.
 * @param {Function} sendResponse - Response callback
 */
function handleGetRunnerStates(sendResponse) {
  const states = {};
  for (const [runnerId, runner] of runners) {
    states[runnerId] = serializeRunner(runner);
  }
  sendResponse({ states });
}

// ═══════════════════════════════════════════════════════════════════════════════
// ALARM HANDLERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Handle alarm events (scheduled macro runs and warnings).
 */
browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === '__keepalive__') return;
  
  if (alarm.name.startsWith('warning-')) {
    await handleWarningAlarm(alarm.name.slice(8));
  } else if (alarm.name.startsWith('runner-')) {
    await handleRunnerAlarm(alarm.name.slice(7));
  }
});

/**
 * Handle warning alarm (visual notification before macro runs).
 * FIX #2C: Retries sending warning to target tab if content script isn't loaded yet.
 * @param {string} runnerId - Runner ID
 */
async function handleWarningAlarm(runnerId) {
  const runner = runners.get(runnerId);
  if (!runner) return;
  
  // Send warning to the target tab with retry
  let sent = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await browser.tabs.sendMessage(runner.tabId, { action: 'show_warning' });
      sent = true;
      break;
    } catch {
      // Content script may not be loaded yet — wait and retry
      if (attempt < 2) {
        await sleep(500);
      }
    }
  }
  
  if (!sent) {
    // Last resort: try injecting the content script, then send
    try {
      await browser.scripting.executeScript({
        target: { tabId: runner.tabId },
        files: ['content.js'],
      });
      await sleep(200);
      await browser.tabs.sendMessage(runner.tabId, { action: 'show_warning' }).catch(() => {});
    } catch {
      logError('handleWarningAlarm', `Failed to send warning to tab ${runner.tabId} after retries`);
    }
  }
  
  // Also show warning on all other tabs
  try {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
      if (tab.id !== runner.tabId) {
        browser.tabs.sendMessage(tab.id, { action: 'show_warning' }).catch(() => {});
      }
    }
  } catch (err) {
    logError('handleWarningAlarm', err);
  }
}

/**
 * Handle runner alarm (time to execute macro).
 * @param {string} runnerId - Runner ID
 */
async function handleRunnerAlarm(runnerId) {
  let runner = runners.get(runnerId);
  
  // Try to restore from persistence if not in memory
  if (!runner) {
    runner = await loadPersistedRunner(runnerId);
    if (!runner) {
      logToPopup(`Runner ${runnerId}: alarm fired but runner was already stopped.`);
      return;
    }
    runners.set(runnerId, runner);
    logToPopup(`[${runner.macroName}] ⏰ Woke up and added to queue.`);
  }
  
  if (!runner.isRunning) {
    runners.delete(runnerId);
    return;
  }
  
  // Reset state for next run
  runner.isWaiting = false;
  runner.isPaused = false;
  runner.nextRunAt = 0;
  runner.stepIndex = 0;
  await clearPersistedRunner(runnerId);
  
  // Queue for execution
  queueRunner(runnerId);
}

// ═══════════════════════════════════════════════════════════════════════════════
// RUNNER STATE MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Stop a runner and clean up its state.
 * @param {string} runnerId - Runner to stop
 * @param {boolean} notify - Whether to broadcast state update
 */
function stopRunner(runnerId, notify) {
  const runner = runners.get(runnerId);
  if (!runner) return;
  
  runner.isRunning = false;
  runner.isLooping = false;
  runner.isPaused = false;
  runners.delete(runnerId);
  runnerLocks.delete(runnerId);
  
  // Remove from queue
  const queueIndex = executionQueue.indexOf(runnerId);
  if (queueIndex !== -1) {
    executionQueue.splice(queueIndex, 1);
  }
  
  if (notify) {
    broadcastState({ action: 'runner_update', runnerId, runner: null });
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXECUTION QUEUE
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Add a runner to the execution queue.
 * @param {string} runnerId - Runner to queue
 */
function queueRunner(runnerId) {
  if (executionQueue.includes(runnerId)) return;
  
  executionQueue.push(runnerId);
  const runner = runners.get(runnerId);
  
  if (isProcessingQueue && runner) {
    logToPopup(`[${runner.macroName}] Queued (position: ${executionQueue.length})`);
  }
  
  processQueue();
}

/**
 * Process the execution queue sequentially.
 * Adds a small delay between macros to prevent UI thrashing.
 */
async function processQueue() {
  if (isProcessingQueue || executionQueue.length === 0) return;
  
  isProcessingQueue = true;
  let isFirstInBatch = true;
  
  while (executionQueue.length > 0) {
    const runnerId = executionQueue.shift();
    const runner = runners.get(runnerId);
    
    if (runner?.isRunning) {
      // Add delay between consecutive macro executions (not before first)
      if (!isFirstInBatch) {
        await sleep(INTER_MACRO_DELAY_MS);
      }
      isFirstInBatch = false;
      
      await executeRunner(runnerId);
    }
  }
  
  isProcessingQueue = false;
}

// ═══════════════════════════════════════════════════════════════════════════════
// MACRO EXECUTION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Ensure content script is reachable on a tab, re-injecting if needed.
 * @param {number} tabId
 * @returns {Promise<boolean>}
 */
async function ensureContentScript(tabId) {
  try {
    const resp = await browser.tabs.sendMessage(tabId, { action: 'ping' });
    if (resp?.ok) return true;
  } catch {
    // Content script not responding, try re-injecting
  }
  
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    await sleep(400);
    const resp = await browser.tabs.sendMessage(tabId, { action: 'ping' });
    return resp?.ok === true;
  } catch (err) {
    logError('ensureContentScript', err);
    return false;
  }
}

/**
 * Execute a runner's macro steps.
 * @param {string} runnerId - Runner to execute
 */
async function executeRunner(runnerId) {
  // Prevent concurrent execution
  if (runnerLocks.has(runnerId)) return;
  runnerLocks.add(runnerId);
  
  try {
    const runner = runners.get(runnerId);
    if (!runner?.isRunning) return;
    
    // Focus the target tab so the macro executes in the foreground
    await focusTab(runner.tabId);
    
    // Ensure content script is reachable
    const csReady = await ensureContentScript(runner.tabId);
    if (!csReady) {
      logToPopup(`[${runner.macroName}] ⚠ Content script unreachable — retrying in 5s…`);
      await sleep(5000);
      const retryReady = await ensureContentScript(runner.tabId);
      if (!retryReady) {
        logToPopup(`[${runner.macroName}] ⚠ Cannot reach tab — stopping.`);
        stopRunner(runnerId, true);
        return;
      }
    }
    
    const { steps } = runner;
    runner.isWaiting = false;
    runner.total = steps.length;
    
    if (!steps?.length) {
      logToPopup(`[${runner.macroName}] ⚠ No steps — runner stopped.`);
      stopRunner(runnerId, true);
      return;
    }
    
    logToPopup(`[${runner.macroName}] ▶ ${steps.length} step(s) at ${runner.speed}×…`);
    
    // Tell content script to show the running border
    browser.tabs.sendMessage(runner.tabId, { 
      action: 'show_running_border', 
      macroName: runner.macroName 
    }).catch(() => {});
    
    broadcastRunner(runnerId);
    
    let consecutiveFailures = 0;
    
    // Execute each step
    for (let i = 0; i < steps.length; i++) {
      if (!runners.get(runnerId)?.isRunning) break;
      
      runner.stepIndex = i;
      broadcastRunner(runnerId);
      
      // Human-like delay with jitter
      const baseDelay = steps[i].delay ?? 1200;
      const jitter = 0.75 + Math.random() * 0.5;
      const delay = Math.round(baseDelay * jitter / runner.speed);
      await sleep(delay);
      
      if (!runners.get(runnerId)?.isRunning) break;
      
      // Execute step with retry
      const result = await sendStepWithRetry(runner.tabId, steps[i], runner.speed, runnerId);
      
      // Log result
      const status = result.success ? '✓' : '✗';
      const detail = result.detail ? ` — ${result.detail}` : '';
      logToPopup(`[${runner.macroName}] ${status} ${i + 1}/${steps.length} [${steps[i].type}]${detail}`);
      
      if (result.success) {
        consecutiveFailures = 0;
      } else {
        consecutiveFailures++;
        
        // Handle critical step failure
        if (steps[i].critical) {
          logToPopup(`[${runner.macroName}] ⚠ Critical step failed — stopping.`);
          stopRunner(runnerId, true);
          notifyPopup({ action: 'run_complete', runnerId, success: false });
          browser.tabs.sendMessage(runner.tabId, { action: 'hide_running_border' }).catch(() => {});
          return;
        }
        
        // Too many consecutive failures
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          logToPopup(`[${runner.macroName}] ⚠ ${MAX_CONSECUTIVE_FAILURES} consecutive failures — stopping.`);
          stopRunner(runnerId, true);
          notifyPopup({ action: 'run_complete', runnerId, success: false });
          browser.tabs.sendMessage(runner.tabId, { action: 'hide_running_border' }).catch(() => {});
          return;
        }
        
        // Brief extra pause after failure to let page settle
        await sleep(Math.round(800 / runner.speed));
      }
    }
    
    // Handle completion
    if (!runners.get(runnerId)?.isRunning) {
      browser.tabs.sendMessage(runner.tabId, { action: 'hide_running_border' }).catch(() => {});
      return;
    }
    
    // Hide running border after steps complete
    browser.tabs.sendMessage(runner.tabId, { action: 'hide_running_border' }).catch(() => {});
    
    if (runner.isLooping) {
      await scheduleNextRun(runnerId);
    } else {
      logToPopup(`[${runner.macroName}] ✅ Run complete.`);
      stopRunner(runnerId, true);
      notifyPopup({ action: 'run_complete', runnerId, success: true });
    }
    
  } catch (err) {
    logError('executeRunner', err);
    logToPopup(`[Runner ${runnerId}] ⚠ Error: ${err.message}`);
    const runner = runners.get(runnerId);
    if (runner) {
      browser.tabs.sendMessage(runner.tabId, { action: 'hide_running_border' }).catch(() => {});
    }
    stopRunner(runnerId, true);
  } finally {
    runnerLocks.delete(runnerId);
  }
}

/**
 * Focus a tab and its window.
 * @param {number} tabId - Tab to focus
 */
async function focusTab(tabId) {
  try {
    const tab = await browser.tabs.get(tabId);
    await browser.tabs.update(tabId, { active: true });
    await browser.windows.update(tab.windowId, { focused: true });
  } catch {
    // Tab may have been closed
  }
}

/**
 * Schedule the next iteration of a looping macro.
 * @param {string} runnerId - Runner to schedule
 */
async function scheduleNextRun(runnerId) {
  const runner = runners.get(runnerId);
  if (!runner?.isRunning) return;
  
  // Calculate delay with variance and drift
  const baseSec = runner.interval * 60;
  const varianceJitter = (Math.random() * 2 - 1) * runner.variance;
  const driftFraction = Math.random() * 0.1 - 0.05; // ±5% drift
  const delaySec = Math.max(MIN_LOOP_DELAY_SEC, baseSec + varianceJitter + baseSec * driftFraction);
  
  // Update runner state
  runner.isWaiting = true;
  runner.nextRunAt = Date.now() + delaySec * 1000;
  broadcastRunner(runnerId);
  
  logToPopup(`[${runner.macroName}] 🔁 Done. Next in ${formatDuration(Math.round(delaySec))}…`);
  
  // Persist and schedule alarms
  await persistRunner(runnerId);
  await browser.alarms.create(`runner-${runnerId}`, { delayInMinutes: delaySec / 60 });
  
  if (delaySec > WARNING_LEAD_TIME_SEC) {
    await browser.alarms.create(`warning-${runnerId}`, { 
      delayInMinutes: (delaySec - WARNING_LEAD_TIME_SEC) / 60 
    });
  }
}

/**
 * Send a step to the content script with exponential backoff retry.
 * Re-injects content script if tab becomes unreachable.
 * @param {number} tabId - Target tab
 * @param {Object} step - Step to execute
 * @param {number} speed - Execution speed
 * @param {string} runnerId - Runner ID for stop checking
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function sendStepWithRetry(tabId, step, speed, runnerId) {
  let reinjected = false;
  
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
    // Check if runner was stopped
    const runner = runners.get(runnerId);
    if (!runner?.isRunning) {
      return { success: false, detail: 'runner stopped' };
    }
    
    try {
      const response = await browser.tabs.sendMessage(tabId, {
        action: 'perform_step',
        step,
        speed,
      });
      
      if (response && response.success !== undefined) {
        return response;
      }
      return response ?? { success: false, detail: 'no response' };
    } catch {
      // On 3rd failure, try re-injecting content script once
      if (attempt === 2 && !reinjected) {
        reinjected = true;
        try {
          await browser.scripting.executeScript({
            target: { tabId },
            files: ['content.js'],
          });
          await sleep(500);
          continue;
        } catch {
          // Injection failed, continue with normal retry
        }
      }
      
      if (attempt === RETRY_DELAYS_MS.length - 1) {
        return { success: false, detail: `unreachable after ${RETRY_DELAYS_MS.length} tries` };
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  return { success: false, detail: 'retry exhausted' };
}

// ═══════════════════════════════════════════════════════════════════════════════
// PERSISTENCE
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Persist runner state to storage (for browser restarts/sleep).
 * @param {string} runnerId - Runner to persist
 */
async function persistRunner(runnerId) {
  const runner = runners.get(runnerId);
  if (!runner) return;
  
  try {
    await browser.storage.local.set({
      [`${STORAGE_PREFIX}${runnerId}`]: {
        runnerId: runner.runnerId,
        tabId: runner.tabId,
        macroId: runner.macroId,
        macroName: runner.macroName,
        isRunning: true,
        isLooping: runner.isLooping,
        isPaused: runner.isPaused || false,
        pausedRemaining: runner.pausedRemaining || 0,
        speed: runner.speed,
        interval: runner.interval,
        variance: runner.variance,
        steps: runner.steps,
        total: runner.total,
        label: runner.label,
        nextRunAt: runner.nextRunAt,
        persistedAt: Date.now(),
      },
    });
  } catch (err) {
    logError('persistRunner', err);
  }
}

/**
 * Load a persisted runner from storage.
 * @param {string} runnerId - Runner to load
 * @returns {Promise<Runner|null>}
 */
async function loadPersistedRunner(runnerId) {
  try {
    const key = `${STORAGE_PREFIX}${runnerId}`;
    const result = await browser.storage.local.get(key);
    const data = result[key];
    
    if (!data?.isRunning) return null;
    
    // Check if data is stale
    if (data.persistedAt && Date.now() - data.persistedAt > STALE_RUNNER_HOURS * 60 * 60 * 1000) {
      await clearPersistedRunner(runnerId);
      return null;
    }
    
    return {
      runnerId: data.runnerId,
      tabId: data.tabId,
      macroId: data.macroId,
      macroName: data.macroName,
      isRunning: true,
      isLooping: data.isLooping,
      isWaiting: false,
      isPaused: false,
      pausedRemaining: 0,
      speed: data.speed,
      interval: data.interval,
      variance: data.variance,
      steps: data.steps,
      stepIndex: 0,
      total: data.total,
      label: data.label,
      nextRunAt: data.nextRunAt,
    };
  } catch (err) {
    logError('loadPersistedRunner', err);
    return null;
  }
}

/**
 * Remove persisted runner data from storage.
 * @param {string} runnerId - Runner to clear
 */
async function clearPersistedRunner(runnerId) {
  try {
    await browser.storage.local.remove(`${STORAGE_PREFIX}${runnerId}`);
  } catch (err) {
    logError('clearPersistedRunner', err);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB EVENT HANDLERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Handle tab closure - clean up associated runners.
 */
browser.tabs.onRemoved.addListener(async (tabId) => {
  const tabRunners = getRunnersForTab(tabId);
  
  if (tabRunners.length === 0) return;
  
  for (const { runnerId } of tabRunners) {
    stopRunner(runnerId, false);
    await browser.alarms.clear(`runner-${runnerId}`);
    await browser.alarms.clear(`warning-${runnerId}`);
    await clearPersistedRunner(runnerId);
  }
  
  notifyPopup({ action: 'tab_removed', tabId });
  logToPopup(`Tab ${tabId} closed — ${tabRunners.length} runner(s) removed.`);
});

/**
 * Handle tab navigation - notify about potential reconnection needs.
 */
browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  
  for (const { runner } of getRunnersForTab(tabId)) {
    if (runner && !runner.isWaiting) {
      logToPopup(`[${runner.macroName}] ⚠ Page navigated, reconnecting…`);
    }
  }
});