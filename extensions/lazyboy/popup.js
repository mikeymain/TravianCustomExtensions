// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

/**
 * @fileoverview Popup UI for Macro Recorder Pro.
 * Manages the extension popup interface including library, step editor, recording, and runner controls.
 * 
 * @version 4.3.0
 * @license MIT
 */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // ═══════════════════════════════════════════════════════════════════════════
  // DOM ELEMENT REFERENCES
  // ═══════════════════════════════════════════════════════════════════════════
  
  /** @type {Object<string, HTMLElement>} Cached DOM element references */
  const el = {
    // Header
    activeMacroName: document.getElementById('active-macro-name'),
    btnStopAll: document.getElementById('btn-stop-all'),
    
    // Recording
    btnRecord: document.getElementById('btn-record'),
    btnStopRec: document.getElementById('btn-stop-rec'),
    saveBar: document.getElementById('save-bar'),
    macroNameInput: document.getElementById('macro-name-input'),
    btnSaveMacro: document.getElementById('btn-save-macro'),
    btnDiscardRec: document.getElementById('btn-discard-rec'),
    
    // Library
    macroList: document.getElementById('macro-list'),
    macroCountBadge: document.getElementById('macro-count-badge'),
    btnExportAll: document.getElementById('btn-export-all'),
    btnImport: document.getElementById('btn-import'),
    fileImport: document.getElementById('file-import'),
    
    // Step Editor
    editorSection: document.getElementById('editor-section'),
    editorMacroTag: document.getElementById('editor-macro-tag'),
    editorStepList: document.getElementById('editor-step-list'),
    editorStepCount: document.getElementById('editor-step-count'),
    btnEditorClose: document.getElementById('btn-editor-close'),
    btnEditorAdd: document.getElementById('btn-editor-add'),
    btnEditorBulk: document.getElementById('btn-editor-bulk'),
    editorBulkPanel: document.getElementById('editor-bulk-panel'),
    editorAddPanel: document.getElementById('editor-add-panel'),
    addStepFields: document.getElementById('add-step-fields'),
    btnAddConfirm: document.getElementById('btn-add-confirm'),
    btnAddCancel: document.getElementById('btn-add-cancel'),
    bulkDelayValue: document.getElementById('bulk-delay-value'),
    bulkDelayScale: document.getElementById('bulk-delay-scale'),
    btnBulkSet: document.getElementById('btn-bulk-set'),
    btnBulkScale: document.getElementById('btn-bulk-scale'),
    
    // Settings
    settingsMacroTag: document.getElementById('settings-macro-tag'),
    settingsNote: document.getElementById('settings-note'),
    interval: document.getElementById('interval'),
    intervalHint: document.getElementById('interval-hint'),
    variance: document.getElementById('variance'),
    speed: document.getElementById('speed'),
    
    // Tabs
    tabList: document.getElementById('tab-list'),
    btnRefresh: document.getElementById('btn-refresh-tabs'),
    
    // Debug
    debugLog: document.getElementById('debug-log'),
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // STATE
  // ═══════════════════════════════════════════════════════════════════════════
  
  /** @type {Object<string, Object>} Macro library keyed by ID */
  let library = {};
  
  /** @type {string|null} Currently active macro ID */
  let activeMacroId = null;
  
  /** @type {boolean} Whether there are unsaved recorded steps */
  let hasUnsaved = false;
  
  /** @type {boolean} Whether recording is active */
  let isRecording = false;
  
  /** @type {Array<Object>} Available browser tabs */
  let tabs = [];
  
  /** @type {number|null} Current tab ID */
  let currentTabId = null;
  
  /** @type {Object<string, Object>} Runner states keyed by runnerId */
  let runnerStates = {};
  
  /** @type {number|null} Countdown update timer */
  let countdownTimer = null;

  /** @type {boolean} Whether the step editor is open */
  let editorOpen = false;

  /** @type {number|null} Index of step currently being edited inline */
  let editingStepIndex = null;

  /** @type {string} Selected type in the Add Step form */
  let addStepType = 'click';

  /** @type {number|null} Drag source index */
  let dragSourceIndex = null;

  // ═══════════════════════════════════════════════════════════════════════════
  // CONSTANTS
  // ═══════════════════════════════════════════════════════════════════════════
  
  const EXPORT_VERSION = '1.0';
  
  /** @type {string[]} Valid step types for import validation */
  const VALID_STEP_TYPES = ['click', 'input', 'scroll', 'keydown'];

  /** @type {Object} Human-readable labels and icons for each step type */
  const STEP_TYPE_META = {
    click:   { emoji: '🖱️', label: 'Click',  color: 'click' },
    input:   { emoji: '⌨️', label: 'Input',  color: 'input' },
    scroll:  { emoji: '📜', label: 'Scroll', color: 'scroll' },
    keydown: { emoji: '🔑', label: 'Key',    color: 'keydown' },
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // SELECTOR-BASED TRAVIAN ANALYSIS (for labeling existing/imported macros)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Travian selector patterns → labels.
   * Each entry: { pattern: RegExp, label: Function|string, role: string, icon: string }
   * The pattern is tested against the step's CSS selector string.
   * If label is a function, it receives the regex match object.
   */
  const TRAVIAN_SELECTOR_RULES = [
    // ── Village sidebar: switch village ──
    {
      pattern: /groupWrapper.*?(?:span\.name|span:nth-child\(2\))/i,
      label: '🏘️ Switch Village (sidebar)',
      role: 'village-switch',
      icon: '🏘️',
    },
    {
      pattern: /a\.active\s*>\s*div.*?span/i,
      label: '🏘️ Click Active Village',
      role: 'village-switch',
      icon: '🏘️',
    },
    {
      pattern: /groupWrapper.*?groupContainer.*?village.*?a\[href/i,
      label: '🏘️ Switch Village (sidebar)',
      role: 'village-switch',
      icon: '🏘️',
    },

    // ── Farm list: Start buttons (within villageWrapper) ──
    {
      pattern: /villageWrapper.*?button(?::nth-child\(\d+\)|\[type.*?button\])/i,
      label: (m) => {
        // Try to extract the farm list position from nth-of-type
        const posMatch = m.input.match(/div(?::nth-of-type|:nth-child)\((\d+)\)/);
        const pos = posMatch ? ` #${posMatch[1]}` : '';
        return `🌾 Start Farm List${pos}`;
      },
      role: 'farm-send',
      icon: '🌾',
    },

    // ── Farm list: Start buttons (via dropContainer) ──
    {
      pattern: /dropContainer.*?button/i,
      label: (m) => {
        const posMatch = m.input.match(/dropContainer:nth-child\((\d+)\)/);
        const pos = posMatch ? ` #${posMatch[1]}` : '';
        return `🌾 Start Farm List${pos}`;
      },
      role: 'farm-send',
      icon: '🌾',
    },

    // ── Farm list: Start buttons (collapsed div pattern — short selector) ──
    {
      pattern: /div:nth-of-type\(\d+\)\s*>\s*div\.collapsed.*?button/i,
      label: (m) => {
        const posMatch = m.input.match(/div:nth-of-type\((\d+)\)/);
        const pos = posMatch ? ` #${posMatch[1]}` : '';
        return `🌾 Start Farm List${pos}`;
      },
      role: 'farm-send',
      icon: '🌾',
    },

    // ── Farm list: "Start all farm lists" ──
    {
      pattern: /startAll|start.*all.*farm/i,
      label: '🌾 Start ALL Farm Lists',
      role: 'farm-send-all',
      icon: '🌾',
    },

    // ── Link list sidebar (referAFriend area) — MUST be before dorf1/dorf2 rules ──
    {
      pattern: /referAFriend.*?a\[href/i,
      label: (m) => {
        if (/dorf1/i.test(m.input)) return '🔗 Link List → Resource Fields';
        if (/dorf2/i.test(m.input)) return '🔗 Link List → Village Center';
        if (/build/i.test(m.input)) return '🔗 Link List → Building';
        return '🔗 Link List Click';
      },
      role: 'link-list-item',
      icon: '🔗',
    },

    // ── sidebarBoxLinklist ──
    {
      pattern: /sidebarBoxLinklist|linklist/i,
      label: '🔗 Link List Click',
      role: 'link-list-item',
      icon: '🔗',
    },

    // ── Open Rally Point farm list tab (before generic dorf/build) ──
    {
      pattern: /a\[href.*?build.*?(?:gid.*?16|tt.*?99)/i,
      label: '🌾 Open Farm List Tab',
      role: 'farm-list',
      icon: '🌾',
    },

    // ── Navigate to Resource Fields (dorf1) ──
    {
      pattern: /a\[href.*?\\?\\?\/?dorf1/i,
      label: '🧭 Navigate → Resource Fields',
      role: 'nav-page',
      icon: '🧭',
    },

    // ── Navigate to Village Center (dorf2) ──
    {
      pattern: /a\[href.*?\\?\\?\/?dorf2/i,
      label: '🧭 Navigate → Village Center',
      role: 'nav-page',
      icon: '🧭',
    },

    // ── Open Rally Point (generic) ──
    {
      pattern: /a\[href.*?build.*?(?:gid.*?16|id.*?39)/i,
      label: '⚔️ Open Rally Point',
      role: 'rally-tab',
      icon: '⚔️',
    },

    // ── Open any building page ──
    {
      pattern: /a\[href.*?build/i,
      label: '🔨 Open Building',
      role: 'building',
      icon: '🔨',
    },

    // ── Map ──
    {
      pattern: /a\[href.*?karte|mapContainer/i,
      label: '🗺️ Navigate → Map',
      role: 'map',
      icon: '🗺️',
    },

    // ── Reports ──
    {
      pattern: /a\[href.*?(?:berichte|reports)/i,
      label: '🧭 Navigate → Reports',
      role: 'nav-page',
      icon: '🧭',
    },

    // ── Hero ──
    {
      pattern: /hero|a\[href.*?hero/i,
      label: '🦸 Hero Action',
      role: 'hero',
      icon: '🦸',
    },

    // ── Building slot clicks on dorf1/dorf2 ──
    {
      pattern: /buildingSlot|building.*?level/i,
      label: '🏗️ Click Building Slot',
      role: 'building-slot',
      icon: '🏗️',
    },

    // ── Troop training inputs ──
    {
      pattern: /troop|input.*?t\d+/i,
      label: '⚔️ Troop Input',
      role: 'train-troops',
      icon: '⚔️',
    },
  ];

  /**
   * Analyze a step's CSS selector to infer a human-readable label.
   * Used for steps that were recorded without the new label system
   * (i.e., imported or pre-v4.3.0 macros).
   *
   * @param {Object} step - The step object
   * @returns {{ label: string, role: string, icon: string } | null}
   */
  function inferLabelFromSelector(step) {
    if (!step || !step.selector) return null;

    const sel = step.selector;

    for (const rule of TRAVIAN_SELECTOR_RULES) {
      const match = sel.match(rule.pattern);
      if (match) {
        const label = typeof rule.label === 'function' ? rule.label(match) : rule.label;
        return { label, role: rule.role, icon: rule.icon };
      }
    }

    return null;
  }

  /**
   * Ensure a step has a label. If not, try to infer one from the selector.
   * Also sets elementRole so the editor knows to show name fields.
   * Mutates the step in place for caching.
   *
   * @param {Object} step - The step to check/enrich
   * @returns {Object} The (potentially enriched) step
   */
  function ensureStepLabel(step) {
    if (step.label && step.elementRole) return step;

    const inferred = inferLabelFromSelector(step);
    if (inferred) {
      if (!step.label) step.label = inferred.label;
      if (!step.elementRole) step.elementRole = inferred.role;
      if (!step.elementIcon) step.elementIcon = inferred.icon;
    }
    return step;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SVG ICONS
  // ═══════════════════════════════════════════════════════════════════════════
  
  const ICONS = {
    LOAD: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5z"/></svg>',
    EDIT: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>',
    DELETE: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>',
    CHECK: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>',
    CLOSE: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
    EXPORT: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>',
    PLAY: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    LOOP: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>',
    STOP: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="1"/></svg>',
    PAUSE: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>',
    RESUME: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    GLOBE: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23555'><path d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z'/></svg>",
    // Step editor icons
    DRAG: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="10" r="1.5"/><circle cx="15" cy="10" r="1.5"/><circle cx="9" cy="15" r="1.5"/><circle cx="15" cy="15" r="1.5"/><circle cx="9" cy="20" r="1.5"/><circle cx="15" cy="20" r="1.5"/></svg>',
    DUP: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>',
    TEST: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    ARROW_UP: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>',
    ARROW_DOWN: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>',
    STEPS: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>',
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // UTILITY FUNCTIONS
  // ═══════════════════════════════════════════════════════════════════════════
  
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const generateId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  
  /**
   * Log a message to the debug log with timestamp.
   * @param {string} msg - Message to log
   */
  function log(msg) {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false });
    el.debugLog.value += `[${time}] ${msg}\n`;
    el.debugLog.scrollTop = el.debugLog.scrollHeight;
  }
  
  /**
   * Format seconds into human-readable duration.
   * @param {number} seconds
   * @returns {string}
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
   * Format minutes into human-readable duration.
   * @param {number} minutes
   * @returns {string}
   */
  function formatMinutes(minutes) {
    if (minutes < 1) return `${Math.round(minutes * 60)}s`;
    if (minutes < 60) return `${+minutes.toFixed(1)}m`;
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  
  /**
   * Sanitize a string for safe display (prevent XSS).
   * @param {*} str
   * @param {number} [maxLength=100]
   * @returns {string}
   */
  function sanitizeString(str, maxLength = 100) {
    if (typeof str !== 'string') return '';
    const escapes = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#x27;' };
    return str.slice(0, maxLength).replace(/[<>&"']/g, c => escapes[c]);
  }
  
  /**
   * Convert string to URL-safe slug.
   * @param {string} str
   * @returns {string}
   */
  function slugify(str) {
    return String(str).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30) || 'macro';
  }
  
  /**
   * Create a small button element.
   * @param {string} className
   * @param {string} icon
   * @param {string} title
   * @returns {HTMLButtonElement}
   */
  function createButton(className, icon, title) {
    const btn = document.createElement('button');
    btn.className = `btn-xs ${className}`;
    btn.innerHTML = icon;
    btn.title = title;
    return btn;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INTERVAL PARSER
  // ═══════════════════════════════════════════════════════════════════════════
  
  /**
   * Parse an interval expression safely.
   * Supports: plain numbers, units (5m, 1.5h, 30s), and arithmetic.
   * @param {string} raw
   * @returns {{value: number|null, label?: string, error?: string}}
   */
  function parseInterval(raw) {
    if (!raw || !String(raw).trim()) {
      return { value: null, error: 'empty' };
    }
    
    const expr = String(raw).trim();
    
    // Pattern: Number with unit
    const unitMatch = expr.match(/^(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)$/i);
    if (unitMatch) {
      const n = parseFloat(unitMatch[1]);
      const u = unitMatch[2].toLowerCase();
      let mins;
      if (u.startsWith('h')) mins = n * 60;
      else if (u.startsWith('s')) mins = n / 60;
      else mins = n;
      return { value: +mins.toFixed(4), label: formatMinutes(mins) };
    }
    
    // Pattern: Plain number (minutes)
    if (/^\d+(\.\d+)?$/.test(expr)) {
      const mins = parseFloat(expr);
      return { value: +mins.toFixed(4), label: formatMinutes(mins) };
    }
    
    // Pattern: Arithmetic expression
    const sanitized = expr.replace(/[xX]/g, '*').replace(/\s+/g, '');
    if (!/^[\d+\-*/().]+$/.test(sanitized)) {
      return { value: null, error: 'invalid characters' };
    }
    
    try {
      const result = safeEvaluate(sanitized);
      if (!isFinite(result) || result <= 0) {
        return { value: null, error: 'must be > 0' };
      }
      return { value: +result.toFixed(4), label: formatMinutes(result) };
    } catch {
      return { value: null, error: 'invalid expression' };
    }
  }
  
  /**
   * Safely evaluate arithmetic expression (no eval/Function).
   * @param {string} expr
   * @returns {number}
   */
  function safeEvaluate(expr) {
    let pos = 0;
    
    const parseNumber = () => {
      const start = pos;
      if (expr[pos] === '-') pos++;
      while (pos < expr.length && /[\d.]/.test(expr[pos])) pos++;
      const numStr = expr.slice(start, pos);
      if (!numStr || numStr === '-') throw new Error('Expected number');
      return parseFloat(numStr);
    };
    
    const parseFactor = () => {
      if (expr[pos] === '(') {
        pos++;
        const result = parseExpression();
        if (expr[pos] !== ')') throw new Error('Missing )');
        pos++;
        return result;
      }
      return parseNumber();
    };
    
    const parseTerm = () => {
      let result = parseFactor();
      while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
        const op = expr[pos++];
        const right = parseFactor();
        if (op === '*') result *= right;
        else {
          if (right === 0) throw new Error('Division by zero');
          result /= right;
        }
      }
      return result;
    };
    
    const parseExpression = () => {
      let result = parseTerm();
      while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
        const op = expr[pos++];
        result = op === '+' ? result + parseTerm() : result - parseTerm();
      }
      return result;
    };
    
    const result = parseExpression();
    if (pos !== expr.length) throw new Error('Unexpected characters');
    return result;
  }
  
  /**
   * Update interval hint display.
   * @returns {number|null} Parsed interval value
   */
  function updateIntervalHint() {
    const raw = el.interval.value;
    if (/^\d+(\.\d+)?$/.test(raw.trim())) {
      el.intervalHint.textContent = '';
      el.intervalHint.className = '';
      return parseFloat(raw) || null;
    }
    const { value, label, error } = parseInterval(raw);
    if (error) {
      el.intervalHint.textContent = `⚠ ${error}`;
      el.intervalHint.className = 'error';
      return null;
    }
    el.intervalHint.textContent = `= ${label}`;
    el.intervalHint.className = 'ok';
    return value;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TIMER SETTINGS
  // ═══════════════════════════════════════════════════════════════════════════
  
  /**
   * Save timer settings to storage and active macro.
   */
  function saveTimerSettings() {
    browser.storage.local.set({
      savedInputs: {
        interval: el.interval.value,
        variance: el.variance.value,
        speed: el.speed.value,
      }
    });
    
    if (activeMacroId && library[activeMacroId]) {
      const macro = library[activeMacroId];
      macro.timerSettings = {
        interval: el.interval.value,
        variance: parseFloat(el.variance.value) || 0,
        speed: parseFloat(el.speed.value) || 1,
      };
      saveLibrary();
      
      // Update meta text in list
      const meta = el.macroList.querySelector(
        `.macro-row[data-id="${CSS.escape(activeMacroId)}"] .macro-meta`
      );
      if (meta) {
        const ts = macro.timerSettings;
        meta.textContent = `${macro.steps.length} · ${ts.interval}m · ${ts.variance}s · ${ts.speed}×`;
      }
    }
  }
  
  /**
   * Load timer settings from a macro.
   * @param {Object} macro
   */
  function loadTimerSettingsFromMacro(macro) {
    if (!macro?.timerSettings) return;
    const ts = macro.timerSettings;
    if (ts.interval != null) el.interval.value = ts.interval;
    if (ts.variance != null) el.variance.value = ts.variance;
    if (ts.speed != null) el.speed.value = ts.speed;
    updateIntervalHint();
  }
  
  /**
   * Update settings label to show active macro.
   */
  function updateSettingsLabel() {
    const macro = activeMacroId ? library[activeMacroId] : null;
    if (macro) {
      el.settingsMacroTag.textContent = `— ${sanitizeString(macro.name, 30)}`;
      el.settingsNote.textContent = 'Settings auto-save to this macro.';
    } else {
      el.settingsMacroTag.textContent = '';
      el.settingsNote.textContent = 'Load a macro to save timer settings per-macro.';
    }
  }
  
  // Settings event listeners
  el.interval.addEventListener('input', () => { updateIntervalHint(); saveTimerSettings(); });
  el.interval.addEventListener('change', () => { updateIntervalHint(); saveTimerSettings(); });
  el.interval.addEventListener('keydown', e => { if (e.key === 'Enter') el.interval.blur(); });
  el.variance.addEventListener('input', saveTimerSettings);
  el.speed.addEventListener('input', saveTimerSettings);

  // ═══════════════════════════════════════════════════════════════════════════
  // MACRO LIBRARY
  // ═══════════════════════════════════════════════════════════════════════════
  
  /**
   * Save library to storage.
   */
  async function saveLibrary() {
    await browser.storage.local.set({ macroLibrary: library, activeMacroId });
  }
  
  /**
   * Load a macro as active.
   * @param {string} id
   */
  async function loadMacro(id) {
    const macro = library[id];
    if (!macro) return;
    
    activeMacroId = id;
    await browser.storage.local.set({ macroSteps: macro.steps, activeMacroId: id });
    loadTimerSettingsFromMacro(macro);
    updateActiveBadge(macro);
    updateSettingsLabel();
    renderMacroList();
    renderTabList();
    // If editor is open, refresh it with the new macro
    if (editorOpen) renderEditor();
    log(`📂 Loaded "${sanitizeString(macro.name)}" — ${macro.steps.length} step(s).`);
  }
  
  /**
   * Save current recording as a new macro.
   * @param {string} name
   * @returns {Promise<boolean>}
   */
  async function saveCurrentAsNewMacro(name) {
    const { macroSteps } = await browser.storage.local.get('macroSteps');
    const steps = Array.isArray(macroSteps) ? macroSteps : [];
    
    if (steps.length === 0) {
      log('⚠ Nothing to save — 0 steps.');
      return false;
    }
    
    const id = generateId();
    const safeName = sanitizeString(name.trim(), 40) || `Macro ${Object.keys(library).length + 1}`;
    
    library[id] = {
      id,
      name: safeName,
      steps,
      createdAt: Date.now(),
      timerSettings: {
        interval: el.interval.value,
        variance: parseFloat(el.variance.value) || 0,
        speed: parseFloat(el.speed.value) || 1,
      },
    };
    
    activeMacroId = id;
    await browser.storage.local.set({ macroLibrary: library, activeMacroId: id });
    updateActiveBadge(library[id]);
    updateSettingsLabel();
    renderMacroList();
    renderTabList();
    log(`💾 Saved "${safeName}" — ${steps.length} step(s).`);
    return true;
  }
  
  /**
   * Rename a macro.
   * @param {string} id
   * @param {string} newName
   */
  async function renameMacro(id, newName) {
    if (!library[id]) return;
    library[id].name = sanitizeString(newName.trim(), 40) || library[id].name;
    await saveLibrary();
    if (id === activeMacroId) {
      updateActiveBadge(library[id]);
      updateSettingsLabel();
      if (editorOpen) {
        el.editorMacroTag.textContent = `— ${sanitizeString(library[id].name, 25)}`;
      }
    }
    renderMacroList();
  }
  
  /**
   * Delete a macro.
   * @param {string} id
   */
  async function deleteMacro(id) {
    const name = library[id]?.name ?? id;
    delete library[id];
    
    if (activeMacroId === id) {
      activeMacroId = null;
      await browser.storage.local.set({ macroLibrary: library, activeMacroId: null, macroSteps: [] });
      updateActiveBadge(null);
      updateSettingsLabel();
      renderTabList();
      closeEditor();
    } else {
      await saveLibrary();
    }
    
    renderMacroList();
    log(`🗑 Deleted "${sanitizeString(name)}".`);
  }
  
  /**
   * Update the active macro badge in header.
   * @param {Object|null} macro
   */
  function updateActiveBadge(macro) {
    if (!macro) {
      el.activeMacroName.textContent = 'No macro loaded';
      el.activeMacroName.classList.remove('has-macro');
    } else {
      el.activeMacroName.textContent = `${sanitizeString(macro.name, 30)} · ${macro.steps.length}`;
      el.activeMacroName.classList.add('has-macro');
    }
  }

  /**
   * Render the macro library list.
   */
  function renderMacroList() {
    const macros = Object.values(library).sort((a, b) => b.createdAt - a.createdAt);
    el.macroCountBadge.textContent = macros.length ? `${macros.length} saved` : '';
    
    if (macros.length === 0) {
      el.macroList.innerHTML = '<div class="macro-empty">No macros saved yet.</div>';
      return;
    }
    
    el.macroList.innerHTML = '';
    for (const macro of macros) {
      el.macroList.appendChild(createMacroRow(macro));
    }
  }
  
  /**
   * Create a macro list row element.
   * @param {Object} macro
   * @returns {HTMLElement}
   */
  function createMacroRow(macro) {
    const isActive = macro.id === activeMacroId;
    
    const row = document.createElement('div');
    row.className = 'macro-row' + (isActive ? ' is-active' : '');
    row.dataset.id = macro.id;
    
    // Active bar (hidden by default)
    const bar = document.createElement('div');
    bar.className = 'macro-active-bar';
    
    // Name wrapper
    const nameWrap = document.createElement('div');
    nameWrap.className = 'macro-name';
    
    const nameText = document.createElement('span');
    nameText.className = 'macro-name-text';
    nameText.textContent = macro.name;
    nameText.title = macro.name;
    
    const nameInput = document.createElement('input');
    nameInput.className = 'macro-name-input';
    nameInput.type = 'text';
    nameInput.value = macro.name;
    nameInput.maxLength = 40;
    
    nameWrap.append(nameText, nameInput);
    
    // Meta info
    const meta = document.createElement('span');
    meta.className = 'macro-meta';
    const ts = macro.timerSettings;
    if (ts) {
      meta.textContent = `${macro.steps.length} · ${ts.interval}m · ${ts.variance}s · ${ts.speed ?? 1}×`;
      meta.title = `${macro.steps.length} steps, interval: ${ts.interval} min, var: ${ts.variance}s, speed: ${ts.speed ?? 1}×`;
    } else {
      meta.textContent = `${macro.steps.length} steps`;
      meta.title = `${macro.steps.length} steps`;
    }
    
    // Action buttons
    const actions = document.createElement('div');
    actions.className = 'macro-actions';
    
    if (!isActive) {
      const loadBtn = createButton('btn-xs-load', ICONS.LOAD, 'Load');
      loadBtn.addEventListener('click', () => loadMacro(macro.id));
      actions.appendChild(loadBtn);
    }
    
    // Edit Steps button (always shown)
    const stepsBtn = createButton('btn-xs-steps', ICONS.STEPS, 'Edit Steps');
    stepsBtn.addEventListener('click', () => {
      if (macro.id !== activeMacroId) {
        loadMacro(macro.id).then(() => openEditor());
      } else {
        openEditor();
      }
    });
    actions.appendChild(stepsBtn);
    
    const exportBtn = createButton('btn-xs-export', ICONS.EXPORT, 'Export');
    exportBtn.addEventListener('click', () => exportMacro(macro.id));
    actions.appendChild(exportBtn);
    
    const renameBtn = createButton('btn-xs-rename', ICONS.EDIT, 'Rename');
    renameBtn.addEventListener('click', () => startRename(row, nameInput, macro, actions));
    actions.appendChild(renameBtn);
    
    const deleteBtn = createButton('btn-xs-del', ICONS.DELETE, 'Delete');
    deleteBtn.addEventListener('click', () => {
      if (confirm(`Delete "${sanitizeString(macro.name)}"?`)) {
        deleteMacro(macro.id);
      }
    });
    actions.appendChild(deleteBtn);
    
    row.append(bar, nameWrap, meta, actions);
    
    // Click to load (if not active)
    if (!isActive) {
      nameText.style.cursor = 'pointer';
      nameText.addEventListener('click', () => loadMacro(macro.id));
    }
    
    return row;
  }
  
  /**
   * Start inline rename mode for a macro.
   * @param {HTMLElement} row
   * @param {HTMLInputElement} nameInput
   * @param {Object} macro
   * @param {HTMLElement} actionsEl
   */
  function startRename(row, nameInput, macro, actionsEl) {
    row.classList.add('renaming');
    actionsEl.innerHTML = '';
    
    const confirmBtn = createButton('btn-xs-confirm', ICONS.CHECK, 'Save');
    const cancelBtn = createButton('btn-xs', ICONS.CLOSE, 'Cancel');
    
    confirmBtn.addEventListener('click', () => renameMacro(macro.id, nameInput.value));
    cancelBtn.addEventListener('click', () => renderMacroList());
    
    actionsEl.append(confirmBtn, cancelBtn);
    nameInput.focus();
    nameInput.select();
    
    nameInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') renameMacro(macro.id, nameInput.value);
      if (e.key === 'Escape') renderMacroList();
    }, { once: true });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // IMPORT / EXPORT
  // ═══════════════════════════════════════════════════════════════════════════
  
  /**
   * Export a single macro to JSON file.
   * @param {string} macroId
   */
  function exportMacro(macroId) {
    const macro = library[macroId];
    if (!macro) {
      log('⚠ Macro not found.');
      return;
    }
    
    const exportData = {
      version: EXPORT_VERSION,
      exportedAt: Date.now(),
      macros: [{
        name: macro.name,
        steps: macro.steps,
        timerSettings: macro.timerSettings || null,
        createdAt: macro.createdAt,
      }]
    };
    
    downloadJson(exportData, `macro-${slugify(macro.name)}.json`);
    log(`📤 Exported "${sanitizeString(macro.name)}".`);
  }
  
  /**
   * Export all macros to JSON file.
   */
  function exportAllMacros() {
    const macros = Object.values(library);
    if (macros.length === 0) {
      log('⚠ No macros to export.');
      return;
    }
    
    const exportData = {
      version: EXPORT_VERSION,
      exportedAt: Date.now(),
      macros: macros.map(m => ({
        name: m.name,
        steps: m.steps,
        timerSettings: m.timerSettings || null,
        createdAt: m.createdAt,
      }))
    };
    
    const date = new Date().toISOString().slice(0, 10);
    downloadJson(exportData, `macros-backup-${date}.json`);
    log(`📤 Exported ${macros.length} macro(s).`);
  }
  
  /**
   * Import macros from JSON file.
   * @param {File} file
   */
  async function importMacros(file) {
    if (!file) return;
    
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      
      if (!data || !Array.isArray(data.macros)) {
        throw new Error('Invalid file format: missing macros array');
      }
      
      const imported = [];
      const skipped = [];
      const existingNames = new Set(Object.values(library).map(m => m.name.toLowerCase()));
      
      for (const m of data.macros) {
        if (!m.name || !Array.isArray(m.steps)) {
          skipped.push(m.name || 'unnamed');
          continue;
        }
        
        // Validate steps
        const validSteps = m.steps.filter(s => 
          s && typeof s.type === 'string' && VALID_STEP_TYPES.includes(s.type)
        );
        
        if (validSteps.length === 0) {
          skipped.push(m.name);
          continue;
        }
        
        // Generate unique name
        let finalName = sanitizeString(m.name.trim(), 40);
        if (existingNames.has(finalName.toLowerCase())) {
          let counter = 1;
          while (existingNames.has(`${finalName} (${counter})`.toLowerCase())) counter++;
          finalName = `${finalName} (${counter})`;
        }
        existingNames.add(finalName.toLowerCase());
        
        // Create macro
        const id = generateId();
        library[id] = {
          id,
          name: finalName,
          steps: validSteps,
          createdAt: m.createdAt || Date.now(),
          timerSettings: m.timerSettings || null,
        };
        
        imported.push(finalName);
      }
      
      await saveLibrary();
      renderMacroList();
      
      if (imported.length > 0) {
        const preview = imported.slice(0, 3).map(n => `"${n}"`).join(', ');
        log(`📥 Imported ${imported.length} macro(s): ${preview}${imported.length > 3 ? '…' : ''}`);
      }
      if (skipped.length > 0) {
        log(`⚠ Skipped ${skipped.length} invalid macro(s).`);
      }
      if (imported.length === 0 && skipped.length === 0) {
        log('⚠ No macros found in file.');
      }
    } catch (err) {
      void err;
      log(`⚠ Import failed: ${err.message}`);
    }
  }
  
  /**
   * Download data as JSON file.
   * @param {Object} data
   * @param {string} filename
   */
  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  
  // Import/Export event listeners
  if (el.btnExportAll) {
    el.btnExportAll.addEventListener('click', exportAllMacros);
  }
  
  if (el.btnImport && el.fileImport) {
    el.btnImport.addEventListener('click', () => {
      // Firefox popup closes on file picker - open in new tab instead
      if (window.innerWidth <= 420) {
        browser.tabs.create({ url: browser.runtime.getURL('popup.html') });
        window.close();
      } else {
        el.fileImport.click();
      }
    });
    
    el.fileImport.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (file) {
        await importMacros(file);
        el.fileImport.value = '';
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STEP EDITOR
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get the steps array for the currently active macro.
   * @returns {Array<Object>|null}
   */
  function getActiveSteps() {
    if (!activeMacroId || !library[activeMacroId]) return null;
    return library[activeMacroId].steps;
  }

  /**
   * Persist current macro steps to storage after edit.
   */
  async function saveStepsAfterEdit() {
    const macro = library[activeMacroId];
    if (!macro) return;
    await browser.storage.local.set({ macroLibrary: library, macroSteps: macro.steps });
    updateActiveBadge(macro);
    renderMacroList();
  }

  /**
   * Open the step editor panel.
   */
  function openEditor() {
    if (!activeMacroId || !library[activeMacroId]) {
      log('⚠ Load a macro before editing.');
      return;
    }
    editorOpen = true;
    editingStepIndex = null;
    el.editorSection.classList.remove('hidden');
    el.editorMacroTag.textContent = `— ${sanitizeString(library[activeMacroId].name, 25)}`;
    el.editorBulkPanel.classList.add('hidden');
    el.editorAddPanel.classList.add('hidden');
    renderEditor();
  }

  /**
   * Close the step editor panel.
   */
  function closeEditor() {
    editorOpen = false;
    editingStepIndex = null;
    el.editorSection.classList.add('hidden');
    el.editorBulkPanel.classList.add('hidden');
    el.editorAddPanel.classList.add('hidden');
  }

  /**
   * Render the step editor list.
   */
  function renderEditor() {
    const steps = getActiveSteps();
    if (!steps) {
      el.editorStepList.innerHTML = '<div class="editor-empty">No macro loaded.</div>';
      el.editorStepCount.textContent = '';
      return;
    }

    if (steps.length === 0) {
      el.editorStepList.innerHTML = '<div class="editor-empty">No steps yet — add one above.</div>';
      el.editorStepCount.textContent = '0 steps';
      return;
    }

    el.editorStepList.innerHTML = '';
    for (let i = 0; i < steps.length; i++) {
      el.editorStepList.appendChild(
        editingStepIndex === i
          ? createStepEditRow(steps[i], i)
          : createStepRow(steps[i], i, steps.length)
      );
    }
    el.editorStepCount.textContent = `${steps.length} step${steps.length !== 1 ? 's' : ''}`;
  }

  /**
   * Build a display row for a single step.
   * @param {Object} step
   * @param {number} index
   * @param {number} total
   * @returns {HTMLElement}
   */
  function createStepRow(step, index, total) {
    ensureStepLabel(step);
    const meta = STEP_TYPE_META[step.type] || { emoji: '❓', label: step.type, color: 'click' };

    const row = document.createElement('div');
    row.className = 'step-row';
    row.dataset.index = index;
    row.draggable = true;

    // Drag handle
    const drag = document.createElement('div');
    drag.className = 'step-drag';
    drag.innerHTML = ICONS.DRAG;
    drag.title = 'Drag to reorder';

    // Index badge
    const idx = document.createElement('span');
    idx.className = 'step-index';
    idx.textContent = index + 1;

    // Type badge
    const badge = document.createElement('span');
    badge.className = `step-type-badge step-type-${meta.color}`;
    badge.textContent = meta.label;

    // Content
    const content = document.createElement('div');
    content.className = 'step-content';

    const summary = document.createElement('span');
    summary.className = 'step-summary';
    summary.title = getStepSummaryFull(step);
    summary.innerHTML = getStepSummaryHTML(step);

    const delay = document.createElement('span');
    delay.className = 'step-delay-display';
    delay.textContent = `${step.delay ?? 1200}ms delay`;

    content.append(summary, delay);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'step-actions';

    // Test button
    const testBtn = document.createElement('button');
    testBtn.className = 'btn-step btn-step-test';
    testBtn.innerHTML = ICONS.TEST;
    testBtn.title = 'Test this step on active tab';
    testBtn.addEventListener('click', () => testStep(index));

    // Edit button
    const editBtn = document.createElement('button');
    editBtn.className = 'btn-step btn-step-edit';
    editBtn.innerHTML = ICONS.EDIT;
    editBtn.title = 'Edit';
    editBtn.addEventListener('click', () => {
      editingStepIndex = index;
      renderEditor();
    });

    // Duplicate button
    const dupBtn = document.createElement('button');
    dupBtn.className = 'btn-step btn-step-dup';
    dupBtn.innerHTML = ICONS.DUP;
    dupBtn.title = 'Duplicate';
    dupBtn.addEventListener('click', () => duplicateStep(index));

    // Move up
    const upBtn = document.createElement('button');
    upBtn.className = 'btn-step btn-step-up';
    upBtn.innerHTML = ICONS.ARROW_UP;
    upBtn.title = 'Move up';
    upBtn.disabled = index === 0;
    if (index === 0) upBtn.style.opacity = '0.25';
    upBtn.addEventListener('click', () => moveStep(index, index - 1));

    // Move down
    const downBtn = document.createElement('button');
    downBtn.className = 'btn-step btn-step-down';
    downBtn.innerHTML = ICONS.ARROW_DOWN;
    downBtn.title = 'Move down';
    downBtn.disabled = index === total - 1;
    if (index === total - 1) downBtn.style.opacity = '0.25';
    downBtn.addEventListener('click', () => moveStep(index, index + 1));

    // Delete button
    const delBtn = document.createElement('button');
    delBtn.className = 'btn-step btn-step-del';
    delBtn.innerHTML = ICONS.DELETE;
    delBtn.title = 'Delete';
    delBtn.addEventListener('click', () => deleteStep(index));

    actions.append(testBtn, editBtn, dupBtn, upBtn, downBtn, delBtn);

    row.append(drag, idx, badge, content, actions);

    // Drag events
    row.addEventListener('dragstart', e => {
      dragSourceIndex = index;
      row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(index));
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('dragging');
      dragSourceIndex = null;
      // Remove all drag-over classes
      el.editorStepList.querySelectorAll('.drag-over').forEach(r => r.classList.remove('drag-over'));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', () => {
      row.classList.remove('drag-over');
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.classList.remove('drag-over');
      const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
      const to = index;
      if (!isNaN(from) && from !== to) {
        moveStep(from, to);
      }
    });

    return row;
  }

  /**
   * Build an inline edit form for a step.
   * @param {Object} step
   * @param {number} index
   * @returns {HTMLElement}
   */
  function createStepEditRow(step, index) {
    ensureStepLabel(step);
    const meta = STEP_TYPE_META[step.type] || { emoji: '❓', label: step.type, color: 'click' };

    const row = document.createElement('div');
    row.className = 'step-row is-editing';
    row.dataset.index = index;

    // Index badge
    const idx = document.createElement('span');
    idx.className = 'step-index';
    idx.textContent = index + 1;

    // Type badge
    const badge = document.createElement('span');
    badge.className = `step-type-badge step-type-${meta.color}`;
    badge.textContent = meta.label;

    // Edit form
    const form = document.createElement('div');
    form.className = 'step-edit-form';

    // Label field (editable — user can rename the recognized label)
    form.appendChild(makeEditField('Label', 'text', step.label ?? '', 'edit-label'));

    // Delay field (common to all types)
    form.appendChild(makeEditField('Delay (ms)', 'number', step.delay ?? 1200, 'edit-delay', { min: 0, max: 60000, step: 50 }));

    // Type-specific fields
    switch (step.type) {
      case 'click':
        form.appendChild(makeEditField('Selector', 'text', step.selector ?? '', 'edit-selector'));
        // Travian name fields — show if the step has them or if it looks like a village/farm step
        if (step.villageName !== undefined || step.elementRole === 'village-switch' ||
            (step.label && /village/i.test(step.label))) {
          form.appendChild(makeEditField('Village Name', 'text', step.villageName ?? '', 'edit-village-name'));
        }
        if (step.farmListName !== undefined || step.elementRole === 'farm-send' ||
            (step.label && /farm list/i.test(step.label))) {
          form.appendChild(makeEditField('Farm List Name', 'text', step.farmListName ?? '', 'edit-farm-name'));
        }
        break;
      case 'input':
        form.appendChild(makeEditField('Selector', 'text', step.selector ?? '', 'edit-selector'));
        form.appendChild(makeEditField('Value', 'text', step.value ?? '', 'edit-value'));
        break;
      case 'scroll':
        form.appendChild(makeEditField('X', 'number', step.x ?? 0, 'edit-x', { min: 0, step: 10 }));
        form.appendChild(makeEditField('Y', 'number', step.y ?? 0, 'edit-y', { min: 0, step: 10 }));
        break;
      case 'keydown':
        form.appendChild(makeEditField('Selector', 'text', step.selector ?? '', 'edit-selector'));
        form.appendChild(makeEditField('Key', 'text', step.key ?? '', 'edit-key'));
        break;
    }

    // Save/Cancel
    const editActions = document.createElement('div');
    editActions.className = 'step-edit-actions';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn btn-success btn-sm';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => saveStepEdit(index));

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn btn-ghost btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      editingStepIndex = null;
      renderEditor();
    });

    editActions.append(saveBtn, cancelBtn);
    form.appendChild(editActions);

    row.append(idx, badge, form);

    // Allow Enter to save, Escape to cancel
    form.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        saveStepEdit(index);
      }
      if (e.key === 'Escape') {
        editingStepIndex = null;
        renderEditor();
      }
    });

    return row;
  }

  /**
   * Create an edit field row.
   * @param {string} label
   * @param {string} type
   * @param {*} value
   * @param {string} id
   * @param {Object} [attrs] - Extra input attributes
   * @returns {HTMLElement}
   */
  function makeEditField(label, type, value, id, attrs = {}) {
    const row = document.createElement('div');
    row.className = 'step-edit-row';

    const lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.setAttribute('for', id);

    const input = document.createElement('input');
    input.className = 'input input-sm';
    input.type = type;
    input.value = value;
    input.id = id;
    for (const [k, v] of Object.entries(attrs)) {
      input.setAttribute(k, v);
    }

    row.append(lbl, input);
    return row;
  }

  /**
   * Save inline step edits.
   * @param {number} index
   */
  async function saveStepEdit(index) {
    const steps = getActiveSteps();
    if (!steps || !steps[index]) return;

    const step = steps[index];

    // Read common fields
    const delayInput = document.getElementById('edit-delay');
    if (delayInput) step.delay = Math.max(0, parseInt(delayInput.value, 10) || 0);

    const labelInput = document.getElementById('edit-label');
    if (labelInput) step.label = labelInput.value.trim();

    // Read type-specific fields
    switch (step.type) {
      case 'click': {
        const sel = document.getElementById('edit-selector');
        if (sel) step.selector = sel.value.trim();
        // Save Travian name fields
        const villageNameInput = document.getElementById('edit-village-name');
        if (villageNameInput) {
          const vn = villageNameInput.value.trim();
          if (vn) step.villageName = vn;
          else delete step.villageName;
        }
        const farmNameInput = document.getElementById('edit-farm-name');
        if (farmNameInput) {
          const fn = farmNameInput.value.trim();
          if (fn) step.farmListName = fn;
          else delete step.farmListName;
        }
        break;
      }
      case 'input': {
        const sel = document.getElementById('edit-selector');
        const val = document.getElementById('edit-value');
        if (sel) step.selector = sel.value.trim();
        if (val) step.value = val.value;
        break;
      }
      case 'scroll': {
        const xEl = document.getElementById('edit-x');
        const yEl = document.getElementById('edit-y');
        if (xEl) step.x = parseInt(xEl.value, 10) || 0;
        if (yEl) step.y = parseInt(yEl.value, 10) || 0;
        break;
      }
      case 'keydown': {
        const sel = document.getElementById('edit-selector');
        const key = document.getElementById('edit-key');
        if (sel) step.selector = sel.value.trim();
        if (key) step.key = key.value.trim();
        break;
      }
    }

    editingStepIndex = null;
    await saveStepsAfterEdit();
    renderEditor();
    log(`✏️ Step ${index + 1} updated.`);
  }

  /**
   * Delete a step at the given index.
   * @param {number} index
   */
  async function deleteStep(index) {
    const steps = getActiveSteps();
    if (!steps || index < 0 || index >= steps.length) return;

    steps.splice(index, 1);
    if (editingStepIndex === index) editingStepIndex = null;
    else if (editingStepIndex !== null && editingStepIndex > index) editingStepIndex--;

    await saveStepsAfterEdit();
    renderEditor();
    log(`🗑 Step ${index + 1} deleted.`);
  }

  /**
   * Duplicate a step at the given index.
   * @param {number} index
   */
  async function duplicateStep(index) {
    const steps = getActiveSteps();
    if (!steps || index < 0 || index >= steps.length) return;

    const clone = JSON.parse(JSON.stringify(steps[index]));
    clone.timestamp = Date.now();
    steps.splice(index + 1, 0, clone);

    await saveStepsAfterEdit();
    renderEditor();
    log(`📋 Step ${index + 1} duplicated.`);
  }

  /**
   * Move a step from one index to another.
   * @param {number} from
   * @param {number} to
   */
  async function moveStep(from, to) {
    const steps = getActiveSteps();
    if (!steps || from < 0 || from >= steps.length) return;
    to = Math.max(0, Math.min(steps.length - 1, to));
    if (from === to) return;

    const [item] = steps.splice(from, 1);
    steps.splice(to, 0, item);

    // Update editing index if needed
    if (editingStepIndex !== null) {
      if (editingStepIndex === from) editingStepIndex = to;
      else if (from < editingStepIndex && to >= editingStepIndex) editingStepIndex--;
      else if (from > editingStepIndex && to <= editingStepIndex) editingStepIndex++;
    }

    await saveStepsAfterEdit();
    renderEditor();
  }

  /**
   * Test a single step by sending it to the active tab.
   * @param {number} index
   */
  async function testStep(index) {
    const steps = getActiveSteps();
    if (!steps || !steps[index]) return;

    const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (!tab) {
      log('⚠ No active tab to test on.');
      return;
    }

    try {
      const response = await browser.tabs.sendMessage(tab.id, {
        action: 'perform_step',
        step: steps[index],
        speed: parseFloat(el.speed.value) || 1,
      });
      const status = response?.success ? '✓' : '✗';
      const detail = response?.detail ? ` — ${response.detail}` : '';
      log(`🧪 Test step ${index + 1} [${steps[index].type}]: ${status}${detail}`);
    } catch (err) {
      log(`⚠ Test failed: content script not reachable. Navigate to the target page first.`);
    }
  }

  /**
   * Get a short HTML summary of a step for display.
   * @param {Object} step
   * @returns {string}
   */
  function getStepSummaryHTML(step) {
    ensureStepLabel(step);

    // If we have a stored Travian name, show it as primary label
    if (step.type === 'click') {
      if (step.villageName) {
        const coords = step.villageCoords ? ` <span class="step-coords">${sanitizeString(step.villageCoords)}</span>` : '';
        return `<span class="step-label">🏘️ Switch Village: "${sanitizeString(step.villageName, 40)}"${coords}</span>`;
      }
      if (step.farmListName) {
        if (step.farmListAction === 'start-all') {
          return `<span class="step-label">🌾 Send ALL Farm Lists</span>`;
        }
        return `<span class="step-label">🌾 Send Farm List: "${sanitizeString(step.farmListName, 40)}"</span>`;
      }
    }

    // If we have a generic label, show it
    if (step.label) {
      switch (step.type) {
        case 'click':
          return `<span class="step-label">${sanitizeString(step.label, 55)}</span>`;
        case 'input': {
          const val = sanitizeString(String(step.value ?? '').slice(0, 18), 20);
          return `<span class="step-label">${sanitizeString(step.label, 40)}</span> <span class="step-input-val">"${val}"</span>`;
        }
        case 'scroll':
          return `X:${step.x ?? 0} Y:${step.y ?? 0}`;
        case 'keydown':
          return `<code>${sanitizeString(step.key ?? '—')}</code> on <span class="step-label">${sanitizeString(step.label, 40)}</span>`;
        default:
          return `<span class="step-label">${sanitizeString(step.label, 55)}</span>`;
      }
    }

    // No label — fallback to raw selector display
    switch (step.type) {
      case 'click':
        return `<code>${sanitizeString(step.selector?.slice(-35) ?? '—', 40)}</code>`;
      case 'input': {
        const val = sanitizeString(String(step.value ?? '').slice(0, 18), 20);
        return `"${val}" → <code>${sanitizeString(step.selector?.slice(-20) ?? '—', 25)}</code>`;
      }
      case 'scroll':
        return `X:${step.x ?? 0} Y:${step.y ?? 0}`;
      case 'keydown':
        return `<code>${sanitizeString(step.key ?? '—')}</code>` +
               (step.selector ? ` on <code>${sanitizeString(step.selector.slice(-15), 18)}</code>` : '');
      default:
        return step.type;
    }
  }

  /**
   * Get a full-text summary for a step (used for title/tooltip).
   * @param {Object} step
   * @returns {string}
   */
  function getStepSummaryFull(step) {
    ensureStepLabel(step);
    const label = step.label ? `[${step.label}]` : '';
    const ctx = step.elementContext ? ` (in: ${step.elementContext})` : '';
    const vn = step.villageName ? `\nVillage: ${step.villageName}${step.villageCoords ? ' ' + step.villageCoords : ''}` : '';
    const fn = step.farmListName ? `\nFarm List: ${step.farmListName}` : '';
    switch (step.type) {
      case 'click': return `Click: ${label || step.selector || '—'}${ctx}${vn}${fn}\nSelector: ${step.selector ?? '—'}`;
      case 'input': return `Input "${step.value ?? ''}" into ${label || step.selector || '—'}${ctx}\nSelector: ${step.selector ?? '—'}`;
      case 'scroll': return `Scroll to X:${step.x ?? 0} Y:${step.y ?? 0}`;
      case 'keydown': return `Key: ${step.key ?? '—'} on ${label || step.selector || 'active element'}${ctx}`;
      default: return step.type;
    }
  }

  // ── Bulk Delay Controls ──

  el.btnEditorBulk.addEventListener('click', () => {
    el.editorBulkPanel.classList.toggle('hidden');
    el.editorAddPanel.classList.add('hidden');
  });

  el.btnBulkSet.addEventListener('click', async () => {
    const steps = getActiveSteps();
    if (!steps || steps.length === 0) {
      log('⚠ No steps to update — load a macro first.');
      return;
    }
    const parsed = parseInt(el.bulkDelayValue.value, 10);
    if (isNaN(parsed) || parsed < 0) {
      log('⚠ Invalid delay value — enter a number ≥ 0.');
      el.bulkDelayValue.focus();
      return;
    }
    const val = Math.max(0, parsed);
    for (const step of steps) step.delay = val;
    await saveStepsAfterEdit();
    renderEditor();
    log(`⏱ All ${steps.length} delays set to ${val}ms.`);
  });

  el.btnBulkScale.addEventListener('click', async () => {
    const steps = getActiveSteps();
    if (!steps || steps.length === 0) {
      log('⚠ No steps to update — load a macro first.');
      return;
    }
    const parsed = parseFloat(el.bulkDelayScale.value);
    if (isNaN(parsed) || parsed <= 0) {
      log('⚠ Invalid scale factor — enter a number > 0.');
      el.bulkDelayScale.focus();
      return;
    }
    const factor = Math.max(0.01, parsed);
    for (const step of steps) {
      const current = typeof step.delay === 'number' ? step.delay : 1200;
      step.delay = Math.max(0, Math.round(current * factor));
    }
    await saveStepsAfterEdit();
    renderEditor();
    log(`⏱ All delays scaled by ${factor}×.`);
  });

  // ── Add Step Controls ──

  el.btnEditorAdd.addEventListener('click', () => {
    el.editorAddPanel.classList.toggle('hidden');
    el.editorBulkPanel.classList.add('hidden');
    if (!el.editorAddPanel.classList.contains('hidden')) {
      addStepType = 'click';
      renderAddStepFields();
      // Select the click type button
      el.editorAddPanel.querySelectorAll('.add-type-btn').forEach(b => {
        b.classList.toggle('selected', b.dataset.type === 'click');
      });
    }
  });

  // Type selector buttons
  el.editorAddPanel.querySelectorAll('.add-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      addStepType = btn.dataset.type;
      el.editorAddPanel.querySelectorAll('.add-type-btn').forEach(b => {
        b.classList.toggle('selected', b === btn);
      });
      renderAddStepFields();
    });
  });

  /**
   * Render the "Add Step" form fields for the selected type.
   */
  function renderAddStepFields() {
    el.addStepFields.innerHTML = '';

    el.addStepFields.appendChild(makeEditField('Delay (ms)', 'number', 1200, 'new-delay', { min: 0, max: 60000, step: 50 }));

    switch (addStepType) {
      case 'click':
        el.addStepFields.appendChild(makeEditField('Selector', 'text', '', 'new-selector'));
        break;
      case 'input':
        el.addStepFields.appendChild(makeEditField('Selector', 'text', '', 'new-selector'));
        el.addStepFields.appendChild(makeEditField('Value', 'text', '', 'new-value'));
        break;
      case 'scroll':
        el.addStepFields.appendChild(makeEditField('X', 'number', 0, 'new-x', { min: 0, step: 10 }));
        el.addStepFields.appendChild(makeEditField('Y', 'number', 0, 'new-y', { min: 0, step: 10 }));
        break;
      case 'keydown':
        el.addStepFields.appendChild(makeEditField('Selector', 'text', '', 'new-selector'));
        el.addStepFields.appendChild(makeEditField('Key', 'text', 'Enter', 'new-key'));
        break;
    }
  }

  el.btnAddConfirm.addEventListener('click', async () => {
    const steps = getActiveSteps();
    if (!steps) return;

    const newStep = { type: addStepType, timestamp: Date.now() };

    // Common field
    const delayEl = document.getElementById('new-delay');
    newStep.delay = Math.max(0, parseInt(delayEl?.value, 10) || 1200);

    // Type-specific
    switch (addStepType) {
      case 'click': {
        const sel = document.getElementById('new-selector')?.value?.trim();
        if (!sel) { log('⚠ Selector is required for click steps.'); return; }
        newStep.selector = sel;
        break;
      }
      case 'input': {
        const sel = document.getElementById('new-selector')?.value?.trim();
        if (!sel) { log('⚠ Selector is required for input steps.'); return; }
        newStep.selector = sel;
        newStep.value = document.getElementById('new-value')?.value ?? '';
        break;
      }
      case 'scroll': {
        newStep.x = parseInt(document.getElementById('new-x')?.value, 10) || 0;
        newStep.y = parseInt(document.getElementById('new-y')?.value, 10) || 0;
        break;
      }
      case 'keydown': {
        const key = document.getElementById('new-key')?.value?.trim();
        if (!key) { log('⚠ Key is required.'); return; }
        newStep.selector = document.getElementById('new-selector')?.value?.trim() || '';
        newStep.key = key;
        break;
      }
    }

    steps.push(newStep);
    await saveStepsAfterEdit();
    renderEditor();
    el.editorAddPanel.classList.add('hidden');

    // Scroll to bottom of list to show new step
    el.editorStepList.scrollTop = el.editorStepList.scrollHeight;

    const meta = STEP_TYPE_META[addStepType];
    log(`➕ Added ${meta?.label ?? addStepType} step (${steps.length} total).`);
  });

  el.btnAddCancel.addEventListener('click', () => {
    el.editorAddPanel.classList.add('hidden');
  });

  // ── Editor Open/Close ──

  el.btnEditorClose.addEventListener('click', closeEditor);

  // ═══════════════════════════════════════════════════════════════════════════
  // RECORDING
  // ═══════════════════════════════════════════════════════════════════════════
  
  el.btnRecord.addEventListener('click', async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      log('⚠ No active tab.');
      return;
    }
    
    await browser.storage.local.set({ macroSteps: [], isRecording: true });
    await browser.tabs.sendMessage(tab.id, { action: 'start_recording' }).catch(() => {});
    isRecording = true;
    hasUnsaved = false;
    setRecordingUI(true);
    closeEditor();
    log('🔴 Recording started.');
    window.close();
  });
  
  el.btnStopRec.addEventListener('click', async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      await browser.tabs.sendMessage(tab.id, { action: 'stop_recording' }).catch(() => {});
    }
    
    await browser.storage.local.set({ isRecording: false });
    isRecording = false;
    log('⏹ Recording stopped.');
    
    await sleep(Math.round(500 * (0.7 + Math.random() * 0.8)));
    const { macroSteps } = await browser.storage.local.get('macroSteps');
    const count = macroSteps?.length ?? 0;
    
    if (count === 0) {
      log('⚠ No steps recorded.');
      setRecordingUI(false);
      return;
    }
    
    log(`📼 ${count} step(s) captured — give it a name to save.`);
    hasUnsaved = true;
    
    // Generate default name
    const now = new Date();
    el.macroNameInput.value = `Macro ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    
    el.btnStopRec.classList.add('hidden');
    el.btnRecord.classList.add('hidden');
    el.saveBar.classList.remove('hidden');
    
    setTimeout(() => {
      el.macroNameInput.focus();
      el.macroNameInput.select();
    }, 80);
  });
  
  el.btnSaveMacro.addEventListener('click', async () => {
    const ok = await saveCurrentAsNewMacro(el.macroNameInput.value);
    if (ok) {
      hasUnsaved = false;
      el.saveBar.classList.add('hidden');
      el.btnRecord.classList.remove('hidden');
    }
  });
  
  el.macroNameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') el.btnSaveMacro.click();
  });
  
  el.btnDiscardRec.addEventListener('click', async () => {
    hasUnsaved = false;
    const prevSteps = activeMacroId ? library[activeMacroId]?.steps ?? [] : [];
    await browser.storage.local.set({ macroSteps: prevSteps });
    el.saveBar.classList.add('hidden');
    el.btnRecord.classList.remove('hidden');
    log('🗑 Recording discarded.');
  });
  
  /**
   * Update UI for recording state.
   * @param {boolean} active
   */
  function setRecordingUI(active) {
    el.btnRecord.classList.toggle('hidden', active);
    el.btnStopRec.classList.toggle('hidden', !active);
    renderTabList();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB RUNNERS
  // ═══════════════════════════════════════════════════════════════════════════
  
  /**
   * Get all runners for a tab.
   * @param {number} tabId
   * @returns {Array<{runnerId: string, runner: Object}>}
   */
  function getRunnersForTab(tabId) {
    return Object.entries(runnerStates)
      .filter(([, r]) => r?.tabId === tabId)
      .map(([runnerId, runner]) => ({ runnerId, runner }));
  }
  
  /**
   * Check if any runners are active.
   * @returns {boolean}
   */
  function hasAnyRunners() {
    return Object.values(runnerStates).some(r => r?.isRunning);
  }

  /**
   * Load and display available tabs.
   */
  async function loadTabs() {
    el.tabList.innerHTML = '<div class="tab-loading">Loading…</div>';
    el.btnRefresh.classList.add('spinning');
    setTimeout(() => el.btnRefresh.classList.remove('spinning'), 450);
    
    const allTabs = await browser.tabs.query({}).catch(() => []);
    tabs = allTabs.filter(t =>
      t.url &&
      !t.url.startsWith('about:') &&
      !t.url.startsWith('moz-extension:') &&
      !t.url.startsWith('chrome')
    );
    
    const [active] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    currentTabId = active?.id ?? null;
    
    const resp = await browser.runtime.sendMessage({ action: 'get_runner_states' }).catch(() => ({ states: {} }));
    runnerStates = resp?.states ?? {};
    
    renderTabList();
    startCountdown();
  }
  
  /**
   * Render the tab list.
   */
  function renderTabList() {
    el.tabList.innerHTML = '';
    const hasActiveMacro = !!activeMacroId && !!library[activeMacroId];
    
    if (tabs.length === 0) {
      el.tabList.innerHTML = '<div class="tab-empty">No browsable tabs.</div>';
      updateStopAllBtn();
      return;
    }
    
    // Sort: current first, then running, then others
    const sorted = [...tabs].sort((a, b) => {
      const aRunners = getRunnersForTab(a.id).length;
      const bRunners = getRunnersForTab(b.id).length;
      const scoreA = a.id === currentTabId ? 0 : aRunners > 0 ? 1 : 2;
      const scoreB = b.id === currentTabId ? 0 : bRunners > 0 ? 1 : 2;
      return scoreA - scoreB;
    });
    
    for (const tab of sorted) {
      el.tabList.appendChild(createTabRow(tab, hasActiveMacro));
    }
    updateStopAllBtn();
  }
  
  /**
   * Create a tab list row element.
   * @param {Object} tab
   * @param {boolean} hasActiveMacro
   * @returns {HTMLElement}
   */
  function createTabRow(tab, hasActiveMacro) {
    const tabRunners = getRunnersForTab(tab.id);
    const isCurrent = tab.id === currentTabId;
    const hasRunners = tabRunners.length > 0;
    const hasLooping = tabRunners.some(r => r.runner.isLooping);
    const hasWaiting = tabRunners.some(r => r.runner.isWaiting || r.runner.isPaused);
    
    const row = document.createElement('div');
    row.className = [
      'tab-row',
      isCurrent ? 'is-current' : '',
      hasRunners && !hasLooping ? 'is-running' : '',
      hasRunners && hasLooping ? 'is-looping' : '',
    ].filter(Boolean).join(' ');
    row.dataset.tabId = tab.id;
    
    // Status dot
    const dot = document.createElement('div');
    const hasPaused = tabRunners.some(r => r.runner.isPaused);
    dot.className = `tab-dot ${hasRunners ? (hasPaused ? 'dot-paused' : hasWaiting ? 'dot-wait' : hasLooping ? 'dot-loop' : 'dot-run') : 'dot-idle'}`;
    
    // Favicon
    const fav = document.createElement('img');
    fav.className = 'tab-favicon';
    fav.src = tab.favIconUrl || ICONS.GLOBE;
    fav.onerror = () => { fav.src = ICONS.GLOBE; };
    
    // Tab info
    const info = document.createElement('div');
    info.className = 'tab-info';
    
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || tab.url || 'Untitled';
    title.title = `${tab.title}\n${tab.url}`;
    info.appendChild(title);
    
    if (isCurrent) {
      const badge = document.createElement('span');
      badge.className = 'tab-badge tab-badge-current';
      badge.textContent = 'here';
      info.appendChild(badge);
    }
    
    if (tabRunners.length > 1) {
      const countBadge = document.createElement('span');
      countBadge.className = 'tab-badge tab-badge-count';
      countBadge.textContent = `${tabRunners.length} macros`;
      info.appendChild(countBadge);
    }
    
    // Actions
    const actions = document.createElement('div');
    actions.className = 'tab-actions';
    
    const canRun = hasActiveMacro && !isRecording && !hasUnsaved;
    
    const runBtn = document.createElement('button');
    runBtn.className = 'btn-sm btn-tab-run';
    runBtn.innerHTML = ICONS.PLAY;
    runBtn.title = 'Run once';
    runBtn.disabled = !canRun;
    runBtn.addEventListener('click', () => startTabRunner(tab, false));
    
    const loopBtn = document.createElement('button');
    loopBtn.className = 'btn-sm btn-tab-loop';
    loopBtn.innerHTML = ICONS.LOOP;
    loopBtn.title = 'Loop';
    loopBtn.disabled = !canRun;
    loopBtn.addEventListener('click', () => startTabRunner(tab, true));
    
    actions.append(runBtn, loopBtn);
    
    if (tabRunners.length > 1) {
      const stopAllBtn = document.createElement('button');
      stopAllBtn.className = 'btn-sm btn-tab-stop';
      stopAllBtn.innerHTML = ICONS.STOP;
      stopAllBtn.title = 'Stop all on this tab';
      stopAllBtn.addEventListener('click', () => stopAllOnTab(tab.id));
      actions.appendChild(stopAllBtn);
    }
    
    row.append(dot, fav, info, actions);
    
    // Add runner rows if any
    if (tabRunners.length > 0) {
      const runnerContainer = document.createElement('div');
      runnerContainer.className = 'tab-runners';
      
      for (const { runnerId, runner } of tabRunners) {
        runnerContainer.appendChild(createRunnerRow(runnerId, runner));
      }
      
      const wrapper = document.createElement('div');
      wrapper.className = 'tab-wrapper';
      wrapper.dataset.tabId = tab.id;
      wrapper.append(row, runnerContainer);
      return wrapper;
    }
    
    return row;
  }
  
  /**
   * Create a runner row element.
   * @param {string} runnerId
   * @param {Object} runner
   * @returns {HTMLElement}
   */
  function createRunnerRow(runnerId, runner) {
    const row = document.createElement('div');
    row.className = 'runner-row' + (runner.isWaiting ? ' is-waiting' : '') + (runner.isPaused ? ' is-paused' : '');
    row.dataset.runnerId = runnerId;
    
    const name = document.createElement('span');
    name.className = 'runner-name';
    name.textContent = runner.macroName || 'Macro';
    name.title = runner.macroName;
    
    const mode = document.createElement('span');
    mode.className = 'runner-mode';
    mode.textContent = runner.isPaused ? '⏸' : runner.isLooping ? '🔁' : '▶';
    
    const progress = document.createElement('span');
    progress.className = 'runner-progress' + (runner.isWaiting ? ' waiting' : '') + (runner.isPaused ? ' paused' : '');
    
    if (runner.isPaused && runner.pausedRemaining) {
      // Timer is paused — show frozen remaining time
      progress.textContent = `⏸ ${formatDuration(Math.round(runner.pausedRemaining))}`;
    } else if (runner.isWaiting && runner.nextRunAt) {
      const remain = Math.max(0, Math.round((runner.nextRunAt - Date.now()) / 1000));
      progress.textContent = `⏳ ${formatDuration(remain)}`;
      progress.dataset.nextRunAt = runner.nextRunAt;
    } else {
      progress.textContent = `${(runner.stepIndex ?? 0) + 1}/${runner.total || '?'}`;
    }
    
    // Pause/Resume button — only shown when waiting or paused (timer state)
    const pauseBtn = document.createElement('button');
    let showPauseBtn = false;
    
    if (runner.isPaused) {
      // Timer is paused — show resume button
      pauseBtn.className = 'btn-xs btn-runner-resume';
      pauseBtn.innerHTML = ICONS.RESUME;
      pauseBtn.title = 'Resume timer';
      pauseBtn.addEventListener('click', () => resumeRunner(runnerId));
      showPauseBtn = true;
    } else if (runner.isWaiting) {
      // Timer is counting down — show pause button
      pauseBtn.className = 'btn-xs btn-runner-pause';
      pauseBtn.innerHTML = ICONS.PAUSE;
      pauseBtn.title = 'Pause timer';
      pauseBtn.addEventListener('click', () => pauseRunner(runnerId));
      showPauseBtn = true;
    }
    
    const stopBtn = document.createElement('button');
    stopBtn.className = 'btn-xs btn-runner-stop';
    stopBtn.innerHTML = ICONS.STOP;
    stopBtn.title = 'Stop this macro';
    stopBtn.addEventListener('click', () => stopRunner(runnerId));
    
    row.append(name, mode, progress);
    if (showPauseBtn) {
      row.appendChild(pauseBtn);
    }
    row.appendChild(stopBtn);
    return row;
  }
  
  /**
   * Start countdown timer for waiting runners.
   */
  function startCountdown() {
    if (countdownTimer) return;
    
    countdownTimer = setInterval(() => {
      const waitingEls = el.tabList.querySelectorAll('[data-next-run-at]');
      if (waitingEls.length === 0) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        return;
      }
      
      for (const progressEl of waitingEls) {
        const nextRunAt = parseInt(progressEl.dataset.nextRunAt, 10);
        const remain = Math.max(0, Math.round((nextRunAt - Date.now()) / 1000));
        progressEl.textContent = `⏳ ${formatDuration(remain)}`;
      }
    }, 1000);
  }
  
  /**
   * Update runner state and re-render.
   * @param {string} runnerId
   * @param {Object|null} runner
   */
  function updateRunnerState(runnerId, runner) {
    if (runner === null) {
      delete runnerStates[runnerId];
    } else {
      runnerStates[runnerId] = runner;
    }
    renderTabList();
    if (runner?.isWaiting || runner?.isPaused) startCountdown();
  }
  
  /**
   * Update stop all button visibility.
   */
  function updateStopAllBtn() {
    el.btnStopAll.classList.toggle('hidden', !hasAnyRunners());
  }
  
  /**
   * Start a macro runner on a tab.
   * @param {Object} tab
   * @param {boolean} loop
   */
  async function startTabRunner(tab, loop) {
    const intervalResult = parseInterval(el.interval.value);
    if (loop && !intervalResult.value) {
      log(`⚠ Invalid interval: "${el.interval.value}"`);
      el.interval.focus();
      return;
    }
    
    const activeMacro = library[activeMacroId];
    if (!activeMacro?.steps?.length) {
      log('⚠ No macro loaded — select one from the library first.');
      return;
    }
    
    const resp = await browser.runtime.sendMessage({
      action: 'start_macro_on_tab',
      tabId: tab.id,
      macroId: activeMacroId,
      macroName: activeMacro.name,
      tabLabel: (tab.title || `Tab ${tab.id}`).slice(0, 35),
      loop,
      interval: intervalResult.value ?? 1,
      variance: parseFloat(el.variance.value) || 0,
      speed: parseFloat(el.speed.value) || 1,
      steps: activeMacro.steps,
    }).catch(() => ({ ok: false }));
    
    if (resp?.ok && resp.runnerId) {
      runnerStates[resp.runnerId] = {
        runnerId: resp.runnerId,
        tabId: tab.id,
        macroId: activeMacroId,
        macroName: activeMacro.name,
        isRunning: true,
        isLooping: loop,
        isWaiting: false,
        isPaused: false,
        pausedRemaining: 0,
        stepIndex: 0,
        total: activeMacro.steps.length,
        nextRunAt: 0,
      };
      renderTabList();
      
      const modeStr = loop 
        ? `🔁 loop ~${intervalResult.label ?? intervalResult.value + 'm'}` 
        : '▶ single run';
      log(`[${sanitizeString(activeMacro.name)}] ${modeStr} on "${sanitizeString(tab.title?.slice(0, 20))}"`);
    } else {
      log(`⚠ Failed: ${resp?.reason || 'unknown error'}`);
    }
  }
  
  /**
   * Stop a specific runner.
   * @param {string} runnerId
   */
  async function stopRunner(runnerId) {
    await browser.runtime.sendMessage({ action: 'stop_runner', runnerId }).catch(() => {});
    delete runnerStates[runnerId];
    renderTabList();
  }
  
  /**
   * Pause a specific runner.
   * @param {string} runnerId
   */
  async function pauseRunner(runnerId) {
    await browser.runtime.sendMessage({ action: 'pause_runner', runnerId }).catch(() => {});
    if (runnerStates[runnerId]) {
      runnerStates[runnerId].isPaused = true;
    }
    renderTabList();
  }
  
  /**
   * Resume a paused runner.
   * @param {string} runnerId
   */
  async function resumeRunner(runnerId) {
    await browser.runtime.sendMessage({ action: 'resume_runner', runnerId }).catch(() => {});
    if (runnerStates[runnerId]) {
      runnerStates[runnerId].isPaused = false;
    }
    renderTabList();
  }
  
  /**
   * Stop all runners on a tab.
   * @param {number} tabId
   */
  async function stopAllOnTab(tabId) {
    await browser.runtime.sendMessage({ action: 'stop_all_on_tab', tabId }).catch(() => {});
    for (const runnerId of Object.keys(runnerStates)) {
      if (runnerStates[runnerId]?.tabId === tabId) {
        delete runnerStates[runnerId];
      }
    }
    renderTabList();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EVENT LISTENERS
  // ═══════════════════════════════════════════════════════════════════════════
  
  el.btnRefresh.addEventListener('click', loadTabs);
  
  el.btnStopAll.addEventListener('click', async () => {
    await browser.runtime.sendMessage({ action: 'stop_all_macros' }).catch(() => {});
    runnerStates = {};
    renderTabList();
  });

  // Handle messages from background script
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.action !== 'string') return;
    
    switch (msg.action) {
      case 'log':
        log(msg.message);
        break;
      case 'runner_update':
        updateRunnerState(msg.runnerId, msg.runner);
        break;
      case 'run_complete':
        // Could add notification here
        break;
      case 'tab_removed':
        tabs = tabs.filter(t => t.id !== msg.tabId);
        for (const runnerId of Object.keys(runnerStates)) {
          if (runnerStates[runnerId]?.tabId === msg.tabId) {
            delete runnerStates[runnerId];
          }
        }
        renderTabList();
        updateStopAllBtn();
        break;
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // INITIALIZATION
  // ═══════════════════════════════════════════════════════════════════════════
  
  browser.storage.local.get(['isRecording', 'macroLibrary', 'activeMacroId', 'savedInputs'])
    .then(({ isRecording: wasRec, macroLibrary, activeMacroId: savedId, savedInputs }) => {
      // Restore saved inputs
      if (savedInputs) {
        if (savedInputs.interval != null) el.interval.value = savedInputs.interval;
        if (savedInputs.variance != null) el.variance.value = savedInputs.variance;
        if (savedInputs.speed != null) el.speed.value = savedInputs.speed;
        updateIntervalHint();
      }
      
      // Restore library
      library = macroLibrary ?? {};
      activeMacroId = savedId ?? null;
      
      // Load macro settings if active
      const activeMacro = activeMacroId ? library[activeMacroId] : null;
      if (activeMacro?.timerSettings) loadTimerSettingsFromMacro(activeMacro);
      
      // Update UI
      updateActiveBadge(activeMacro ?? null);
      updateSettingsLabel();
      renderMacroList();
      
      // Handle recording state
      isRecording = !!wasRec;
      if (wasRec) {
        setRecordingUI(true);
        log('🔴 Recording active.');
      } else {
        const count = Object.keys(library).length;
        log(count > 0
          ? `${count} macro(s) in library.${activeMacro ? ` Active: "${sanitizeString(activeMacro.name)}".` : ' Click a macro to load it.'}`
          : 'No macros yet — press Start Recording to begin.');
      }
      
      loadTabs();
    });
});