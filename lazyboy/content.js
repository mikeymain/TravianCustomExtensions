/**
 * @fileoverview Content script for Macro Recorder Pro.
 * Handles macro recording, playback with human-like behavior, and UI overlays.
 * * @version 4.3.0
 * @license MIT
 */

'use strict';

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIGURATION & CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

/** @constant {Set<string>} Keys that trigger keydown recording */
const SPECIAL_KEYS = Object.freeze(new Set([
  'Enter', 'Tab', 'Escape',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
]));

/** @constant {Object} Timing configuration */
const TIMING = Object.freeze({
  FLASH_DURATION_MS: 400,
  SCROLL_DEBOUNCE_MS: 500,
  INPUT_DEBOUNCE_MS: 200,
  STEP_DELAY_MIN: 1000,
  STEP_DELAY_MAX: 1700,
  WARNING_DURATION_MS: 15000,
  WARNING_PULSE_MS: 800,
});

/** @constant {Object} Visual feedback colors */
const COLORS = Object.freeze({
  CLICK: '#ff5f5f',
  INPUT: '#60cdff',
  SCROLL: '#ffb74d',
  PLAYBACK: '#26a69a',
  WARNING: 'rgba(255, 60, 60, 0.85)',
  WARNING_DIM: 'rgba(255, 60, 60, 0.2)',
});

/**
 * @constant {string[]} Stable attributes to use for selector generation.
 * Ordered by reliability — first match wins.
 */
const STABLE_ATTRIBUTES = Object.freeze([
  'data-testid', 'data-test-id', 'data-cy', 'data-id',
  'data-action', 'data-name', 'data-value',
  'aria-label', 'aria-labelledby',
  'name', 'role', 'type', 'href', 'for', 'placeholder',
]);

/**
 * @constant {RegExp[]} Patterns that indicate a class name is dynamically generated.
 * These are excluded from selectors because they change between page loads.
 */
const DYNAMIC_CLASS_PATTERNS = Object.freeze([
  /^[a-z]{1,3}-[a-z0-9]{5,}$/i,       // css-1a2b3c, sc-bdVTJa
  /^[a-z]{2,4}[A-Z][a-zA-Z]{4,}$/,    // scBdVTJa (styled-components)
  /^_[a-zA-Z0-9]{4,}$/,               // _1a2b3c (CSS modules)
  /^[a-f0-9]{6,}$/i,                  // Pure hex hashes
  /^css-/,                             // Emotion CSS-in-JS
  /^go\d{5,}/,                         // Goober
  /^emotion-/,                         // Emotion
  /^\d+$/,                             // Pure numeric classes
  /[A-Z]{5,}/,                         // Very long uppercase runs (generated)
]);

// ═══════════════════════════════════════════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════════════════════════════════════════

/** @type {boolean} Whether recording is active */
let isRecording = false;

/** @type {number|null} Scroll debounce timer */
let scrollTimer = null;

/** @type {number|null} Input debounce timer */
let inputDebounceTimer = null;

/** @type {Map<string, {target: Element, value: string, timestamp: number}>} Pending inputs */
const pendingInputs = new Map();

/** @type {HTMLElement|null} Recording banner element */
let bannerEl = null;

/** @type {{interval: number, prevOutlineWidth: string, prevOutlineStyle: string, prevOutlineColor: string, prevOffset: string, prevTransition: string}|null} */
let warningState = null;

/** @type {Object<string, Object>} Active runner states for HUD */
let runnerStates = {};

/** @type {HTMLElement|null} HUD overlay element */
let overlayEl = null;

/** @type {number|null} HUD update interval */
let overlayInterval = null;

/** @type {HTMLElement|null} Running border overlay element */
let runningBorderEl = null;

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
 * Generate a random number in a range.
 * @param {number} min - Minimum (inclusive)
 * @param {number} max - Maximum (exclusive)
 * @returns {number}
 */
const rand = (min, max) => min + Math.random() * (max - min);

/**
 * Generate a random integer in a range.
 * @param {number} min - Minimum (inclusive)
 * @param {number} max - Maximum (inclusive)
 * @returns {number}
 */
const randInt = (min, max) => Math.floor(rand(min, max + 1));

/**
 * Log an error with context.
 * @param {string} context - Where the error occurred
 * @param {Error|string} error - The error
 */
function logError(context, error) {
  console.error(`[MacroRecorder:${context}]`, error);
}

/**
 * Format seconds for display.
 * @param {number} s - Seconds
 * @returns {string}
 */
function formatSeconds(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

/**
 * Send a log message to the popup.
 * @param {string} message - Message to log
 */
function logToPopup(message) {
  browser.runtime.sendMessage({ action: 'log', message }).catch(() => {});
}

// ═══════════════════════════════════════════════════════════════════════════════
// ELEMENT RECOGNITION — TRAVIAN-AWARE ENGINE
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @constant {Object} Travian page detection from URL patterns.
 */
const TRAVIAN_PAGES = Object.freeze({
  RESOURCE_FIELDS: /dorf1\.php/,
  VILLAGE_CENTER:  /dorf2\.php/,
  BUILDING:        /build\.php/,
  RALLY_POINT:     /build\.php.*(?:id=39|gid=16)/,
  FARM_LIST:       /build\.php.*(?:tt=99|tt=2).*id=39/,
  MAP:             /karte\.php/,
  REPORTS:         /berichte\.php|reports\.php/,
  MESSAGES:        /nachrichten\.php|messages\.php/,
  PROFILE:         /spieler\.php|profile/,
  HERO:            /hero/,
  AUCTION:         /auction/,
  STATISTICS:      /statistiken\.php|statistics/,
  ALLIANCE:        /allianz\.php|alliance/,
});

/**
 * @constant {Object} Travian CSS class → role mapping.
 * Maps known Travian DOM class names to semantic categories.
 */
const TRAVIAN_CLASS_MAP = Object.freeze({
  // ── Village sidebar ──
  'groupWrapper':       { role: 'village-group',   icon: '🏘️' },
  'villageList':        { role: 'village-list',    icon: '🏘️' },
  'villageGroup':       { role: 'village-group',   icon: '🏘️' },
  'sidebarBoxVillagelist': { role: 'village-list', icon: '🏘️' },

  // ── Farm lists ──
  'villageWrapper':     { role: 'farm-area',       icon: '🌾' },
  'raidList':           { role: 'farm-list',       icon: '🌾' },
  'farmList':           { role: 'farm-list',       icon: '🌾' },
  'listEntry':          { role: 'farm-entry',      icon: '🌾' },
  'raidListContent':    { role: 'farm-list',       icon: '🌾' },

  // ── Buildings ──
  'buildingSlot':       { role: 'building',        icon: '🔨' },
  'building':           { role: 'building',        icon: '🔨' },
  'buildingWrapper':    { role: 'building',        icon: '🔨' },
  'upgradeButtonsContainer': { role: 'build-action', icon: '🔨' },
  'constructionList':   { role: 'build-queue',     icon: '🔨' },

  // ── Troops & Rally Point ──
  'troopInput':         { role: 'train-troops',    icon: '⚔️' },
  'troop_details':      { role: 'troop-info',      icon: '⚔️' },
  'rallyPoint':         { role: 'rally-point',     icon: '⚔️' },

  // ── Resources ──
  'stockBar':           { role: 'resource-bar',    icon: '📦' },
  'stockBarButton':     { role: 'resource-bar',    icon: '📦' },
  'production':         { role: 'resource-info',   icon: '📦' },

  // ── Navigation ──
  'sidebarBoxLinklist': { role: 'link-list',       icon: '🔗' },
  'navigationBar':      { role: 'nav-bar',         icon: '🧭' },
  'tabContainer':       { role: 'nav-tabs',        icon: '🧭' },
  'contentNavi':        { role: 'nav-tabs',        icon: '🧭' },
  'container_menu':     { role: 'nav-tabs',        icon: '🧭' },

  // ── Map ──
  'mapContainer':       { role: 'map',             icon: '🗺️' },

  // ── Hero ──
  'heroWrapper':        { role: 'hero',            icon: '🦸' },
  'heroImage':          { role: 'hero',            icon: '🦸' },
  'adventureList':      { role: 'hero-adventure',  icon: '🦸' },
});

/**
 * @constant {Object} Icon map for all recognized element roles.
 */
const ROLE_ICONS = Object.freeze({
  // Travian-specific
  'village-switch':   '🏘️',
  'village-group':    '🏘️',
  'village-list':     '🏘️',
  'farm-send':        '🌾',
  'farm-send-all':    '🌾',
  'farm-list':        '🌾',
  'farm-area':        '🌾',
  'farm-entry':       '🌾',
  'farm-expand':      '🌾',
  'farm-edit':        '✏️',
  'farm-create':      '🌾',
  'build-upgrade':    '🔨',
  'build-action':     '🔨',
  'build-queue':      '🔨',
  'building':         '🔨',
  'building-slot':    '🏗️',
  'train-troops':     '⚔️',
  'troop-info':       '⚔️',
  'rally-point':      '⚔️',
  'rally-tab':        '⚔️',
  'send-troops':      '⚔️',
  'resource-bar':     '📦',
  'resource-field':   '📦',
  'resource-info':    '📦',
  'nav-bar':          '🧭',
  'nav-tabs':         '🧭',
  'nav-page':         '🧭',
  'link-list':        '🔗',
  'link-list-item':   '🔗',
  'hero':             '🦸',
  'hero-adventure':   '🦸',
  'map':              '🗺️',
  'map-tile':         '🗺️',
  'dismiss':          '❌',
  'checkbox':         '☑️',
  'dropdown':         '📂',
  'close':            '❌',

  // Generic fallbacks
  navigation: '🧭',
  action:     '⚡',
  toggle:     '🔀',
  delete:     '🗑️',
  select:     '👆',
  form:       '📝',
  media:      '🎬',
  resource:   '📦',
  farm:       '🌾',
  link:       '🔗',
  button:     '🔘',
  input:      '⌨️',
  image:      '🖼️',
  text:       '📄',
  unknown:    '❓',
});

/**
 * @constant {Object} Travian rally point tab names → roles.
 */
const RALLY_TAB_ROLES = Object.freeze({
  'management':     { role: 'rally-tab', label: 'Rally Point → Management' },
  'overview':       { role: 'rally-tab', label: 'Rally Point → Overview' },
  'send troops':    { role: 'send-troops', label: 'Rally Point → Send Troops' },
  'send':           { role: 'send-troops', label: 'Rally Point → Send Troops' },
  'simulators':     { role: 'rally-tab', label: 'Rally Point → Simulators' },
  'simulator':      { role: 'rally-tab', label: 'Rally Point → Simulators' },
  'farm list':      { role: 'farm-list', label: 'Rally Point → Farm List' },
  'farm lists':     { role: 'farm-list', label: 'Rally Point → Farm Lists' },
});

// ─── Detection helpers ───────────────────────────────────────────────────────

/**
 * Check if the current page is a Travian game page.
 * @returns {boolean}
 */
function isTravianPage() {
  const host = window.location.hostname || '';
  const path = window.location.pathname || '';
  return (
    /travian\.(com|net|org|de|us|co|pt|fr|it|es|ru|pl|cz|sk|hu|ro|bg|se|no|dk|fi|nl|tr|ae|asia|jp|kr|br|ar|cl|mx)/i.test(host) ||
    /dorf[12]\.php|build\.php|karte\.php|spieler\.php|statistiken\.php|berichte\.php|hero/i.test(path)
  );
}

/**
 * Get the current Travian page type from the URL.
 * @returns {string} Page identifier or 'unknown'
 */
function getTravianPageType() {
  const url = window.location.href;
  if (TRAVIAN_PAGES.FARM_LIST.test(url)) return 'farm-list';
  if (TRAVIAN_PAGES.RALLY_POINT.test(url)) return 'rally-point';
  if (TRAVIAN_PAGES.BUILDING.test(url)) return 'building';
  if (TRAVIAN_PAGES.RESOURCE_FIELDS.test(url)) return 'resource-fields';
  if (TRAVIAN_PAGES.VILLAGE_CENTER.test(url)) return 'village-center';
  if (TRAVIAN_PAGES.MAP.test(url)) return 'map';
  if (TRAVIAN_PAGES.REPORTS.test(url)) return 'reports';
  if (TRAVIAN_PAGES.MESSAGES.test(url)) return 'messages';
  if (TRAVIAN_PAGES.HERO.test(url)) return 'hero';
  if (TRAVIAN_PAGES.AUCTION.test(url)) return 'auction';
  if (TRAVIAN_PAGES.STATISTICS.test(url)) return 'statistics';
  if (TRAVIAN_PAGES.ALLIANCE.test(url)) return 'alliance';
  return 'unknown';
}

// ─── Main analysis function ──────────────────────────────────────────────────

/**
 * Analyze a DOM element to determine its type, role, and generate a human-readable label.
 * On Travian pages, uses game-specific structural detection.
 * On other pages, falls back to generic heuristics.
 *
 * @param {Element} el - The DOM element to analyze
 * @returns {Object} Analysis result
 */
function analyzeElement(el) {
  if (!(el instanceof Element)) {
    return { label: 'Unknown element', role: 'unknown', elementType: 'unknown', context: '', textContent: '', icon: '❓' };
  }

  // Try Travian-specific detection first
  if (isTravianPage()) {
    const travResult = analyzeTravianElement(el);
    if (travResult) return travResult;
  }

  // Fallback: generic analysis
  return analyzeGenericElement(el);
}

/**
 * Travian-specific element analysis.
 * Uses DOM structure, class names, and URL context to identify game elements.
 *
 * @param {Element} el
 * @returns {Object|null} Analysis result, or null if not a recognized Travian element
 */
function analyzeTravianElement(el) {
  const text = getVisibleText(el);
  const textLower = text.toLowerCase();
  const classList = Array.from(el.classList);
  const classStr = classList.join(' ').toLowerCase();
  const tag = el.nodeName.toLowerCase();
  const href = el.getAttribute('href') || '';
  const pageType = getTravianPageType();

  // ── 1. FARM LIST: "Start" / "Start (N)" buttons ──────────────────────────
  if (tag === 'button' || el.closest('button')) {
    const btn = tag === 'button' ? el : el.closest('button');
    const btnText = getVisibleText(btn).trim();

    // "Start" or "Start (65)" buttons on farm lists
    if (/^start(\s*\(\d+\))?$/i.test(btnText)) {
      const farmName = findFarmListName(btn);
      const count = btnText.match(/\((\d+)\)/);
      const countStr = count ? ` (${count[1]} farms)` : '';
      return makeTravResult(
        `Send Farm List: "${farmName}"${countStr}`,
        'farm-send', 'button', farmName, '🌾'
      );
    }

    // "Start all farm lists" button
    if (/start\s+all\s+farm\s*list/i.test(btnText)) {
      return makeTravResult(
        'Send ALL Farm Lists',
        'farm-send-all', 'button', 'All farm lists', '🌾'
      );
    }

    // "Create farm list" button
    if (/create\s+farm\s*list/i.test(btnText)) {
      return makeTravResult(
        'Create New Farm List',
        'farm-create', 'button', '', '🌾'
      );
    }
  }

  // ── 2. FARM LIST: Expand/collapse chevron (▼ / ▽) ─────────────────────────
  // The dropdown arrows next to each farm list
  if (classStr.includes('dropdowncontent') || classStr.includes('listcontent') ||
      classStr.includes('chevron') || classStr.includes('toggle') ||
      (tag === 'div' && el.closest('.villageWrapper') && textLower === '')) {
    // Check if near a farm list entry
    const farmName = findFarmListName(el);
    if (farmName) {
      return makeTravResult(
        `Expand/Collapse Farm List: "${farmName}"`,
        'farm-expand', 'toggle', farmName, '📂'
      );
    }
  }

  // ── 3. FARM LIST: Edit pencil icon ─────────────────────────────────────────
  if (classStr.includes('editlist') || classStr.includes('edit') ||
      (tag === 'img' && /edit|pencil/i.test(el.getAttribute('src') || '')) ||
      (tag === 'a' && el.closest('.villageWrapper') && classStr.includes('edit'))) {
    const farmName = findFarmListName(el);
    if (farmName) {
      return makeTravResult(
        `Edit Farm List: "${farmName}"`,
        'farm-edit', 'button', farmName, '✏️'
      );
    }
  }

  // ── 4. FARM LIST: Farm list name text ──────────────────────────────────────
  if (el.closest('.villageWrapper') && text && !el.closest('button')) {
    // Check if this looks like a farm list name (not "being raided" etc.)
    if (text.length < 50 && !/being raided|\/\d+|start/i.test(text)) {
      return makeTravResult(
        `Farm List Name: "${text}"`,
        'farm-list', 'text', text, '🌾'
      );
    }
  }

  // ── 5. VILLAGE SIDEBAR: Village name links ─────────────────────────────────
  // These are inside groupWrapper and contain village names + coordinates
  const groupWrapper = el.closest('.groupWrapper') || el.closest('[class*="villagelist"]') || el.closest('[class*="villageList"]');
  if (groupWrapper) {
    // Is this a village name link?
    const linkEl = tag === 'a' ? el : el.closest('a');
    if (linkEl) {
      const villageName = extractVillageName(linkEl);
      const coords = extractCoordinates(linkEl);
      const coordStr = coords ? ` ${coords}` : '';
      if (villageName) {
        return makeTravResult(
          `Switch Village: "${villageName}"${coordStr}`,
          'village-switch', 'link', villageName, '🏘️'
        );
      }
    }

    // Village group header (Capital, Def Village, feeder, etc.)
    if (!linkEl && text && text.length < 40) {
      return makeTravResult(
        `Village Group: "${text}"`,
        'village-group', 'text', text, '🏘️'
      );
    }
  }

  // ── 6. RALLY POINT TABS ────────────────────────────────────────────────────
  // Tabs: Management, Overview, Send troops, Simulators, Farm List
  const tabContainer = el.closest('.contentNavi, .tabContainer, .container_menu, .content_menu');
  if (tabContainer || (tag === 'a' && pageType === 'rally-point')) {
    const tabMatch = RALLY_TAB_ROLES[textLower] || RALLY_TAB_ROLES[textLower.replace(/s$/, '')];
    if (tabMatch) {
      return makeTravResult(tabMatch.label, tabMatch.role, 'link', text, ROLE_ICONS[tabMatch.role] || '🧭');
    }
  }

  // ── 7. BUILDING ACTIONS: Upgrade / Construct / Demolish ────────────────────
  if (tag === 'button' || classStr.includes('upgrade') || classStr.includes('build') ||
      (tag === 'a' && /build\.php/i.test(href))) {
    // Upgrade button
    if (/upgrade|level\s*up|ausbau|erweitern/i.test(textLower) || classStr.includes('upgrade')) {
      const buildingName = findBuildingName(el);
      return makeTravResult(
        `Upgrade: "${buildingName || 'Building'}"`,
        'build-upgrade', 'button', buildingName, '🔨'
      );
    }
    // Construct / build new
    if (/construct|build|errichten|new building/i.test(textLower)) {
      return makeTravResult(
        `Build New: "${text}"`,
        'build-action', 'button', text, '🔨'
      );
    }
    // Demolish
    if (/demolish|abreißen|tear down/i.test(textLower)) {
      return makeTravResult(
        `Demolish: "${text}"`,
        'build-action', 'button', text, '🔨'
      );
    }
  }

  // ── 8. BUILDING SLOTS: Clickable building areas on dorf1/dorf2 ─────────────
  if (classStr.includes('buildingslot') || classStr.includes('building') || el.closest('.buildingSlot')) {
    if (pageType === 'resource-fields' || pageType === 'village-center') {
      const buildingName = findBuildingName(el) || text;
      return makeTravResult(
        `Building: "${buildingName || 'Slot'}"`,
        'building-slot', 'link', buildingName, '🏗️'
      );
    }
  }

  // ── 9. RESOURCE FIELDS: Clicking fields on dorf1.php ───────────────────────
  if (pageType === 'resource-fields' && (tag === 'area' || tag === 'img' || el.closest('map'))) {
    const alt = el.getAttribute('alt') || el.getAttribute('title') || '';
    if (/wood|clay|iron|crop|lumber|acker|holz|lehm|eisen|getreide/i.test(alt) || /level/i.test(alt)) {
      return makeTravResult(
        `Resource Field: "${alt || 'field'}"`,
        'resource-field', 'link', alt, '📦'
      );
    }
  }

  // ── 10. TROOP TRAINING: Training buttons and inputs ────────────────────────
  if ((tag === 'button' || tag === 'input') && pageType === 'building') {
    if (/train|ausbilden|recruit/i.test(textLower) || el.getAttribute('value')?.match(/train|ausbilden/i)) {
      return makeTravResult(
        `Train Troops: "${text || 'Train'}"`,
        'train-troops', 'button', text, '⚔️'
      );
    }
  }

  // ── 11. TROOP INPUTS: Number fields for troop counts ───────────────────────
  if (tag === 'input' && el.getAttribute('type') === 'text') {
    const inputName = el.getAttribute('name') || '';
    if (/troop|t\d+|troops\[/i.test(inputName)) {
      return makeTravResult(
        `Troop Count Input: "${inputName}"`,
        'train-troops', 'input', inputName, '⚔️'
      );
    }
  }

  // ── 12. LINK LIST SIDEBAR ──────────────────────────────────────────────────
  const linkListBox = el.closest('.sidebarBoxLinklist, .linklist, [class*="Linklist"]');
  if (linkListBox) {
    return makeTravResult(
      `Link List: "${text || 'link'}"`,
      'link-list-item', 'link', text, '🔗'
    );
  }

  // ── 13. TOP NAVIGATION BAR ─────────────────────────────────────────────────
  // Resource overview, village name at top, navigation icons
  const topBar = el.closest('#topBarHero, .topBar, .headerBar, #header');
  if (topBar) {
    return makeTravResult(
      `Top Nav: "${text || 'navigation'}"`,
      'nav-bar', 'link', text, '🧭'
    );
  }

  // ── 14. HERO ELEMENTS ──────────────────────────────────────────────────────
  if (classStr.includes('hero') || el.closest('.heroWrapper, .heroImage, [class*="hero"]')) {
    return makeTravResult(
      `Hero: "${text || 'hero action'}"`,
      'hero', 'link', text, '🦸'
    );
  }

  // ── 15. DISMISS / CLOSE BUTTONS ────────────────────────────────────────────
  if (/✕|×|x|close|dismiss|schließen/i.test(textLower) && text.length < 5) {
    return makeTravResult('Dismiss / Close', 'dismiss', 'button', '', '❌');
  }

  // ── 16. CHECKBOXES & SELECTION ─────────────────────────────────────────────
  if (tag === 'input' && (el.getAttribute('type') === 'checkbox' || el.getAttribute('type') === 'radio')) {
    const context = findNearestLabel(el);
    return makeTravResult(
      `Select: "${context || 'checkbox'}"`,
      'checkbox', 'toggle', context, '☑️'
    );
  }

  // ── 17. GENERIC TRAVIAN LINK (href to known pages) ─────────────────────────
  if (tag === 'a' && href) {
    if (/dorf1\.php/i.test(href)) {
      return makeTravResult(
        `Navigate: Resource Fields (Village Overview)`,
        'nav-page', 'link', 'Resource Fields', '🧭'
      );
    }
    if (/dorf2\.php/i.test(href)) {
      return makeTravResult(
        `Navigate: Village Center`,
        'nav-page', 'link', 'Village Center', '🧭'
      );
    }
    if (/karte\.php/i.test(href)) {
      return makeTravResult(
        `Navigate: Map`,
        'nav-page', 'link', 'Map', '🗺️'
      );
    }
    if (/berichte|reports/i.test(href)) {
      return makeTravResult(
        `Navigate: Reports`,
        'nav-page', 'link', 'Reports', '🧭'
      );
    }
    if (/hero/i.test(href)) {
      return makeTravResult(
        `Navigate: Hero`,
        'nav-page', 'link', 'Hero', '🦸'
      );
    }
    if (/build\.php/i.test(href)) {
      const buildingName = text || findBuildingName(el) || 'Building';
      return makeTravResult(
        `Open Building: "${buildingName}"`,
        'building', 'link', buildingName, '🔨'
      );
    }
    if (/statistiken|statistics/i.test(href)) {
      return makeTravResult('Navigate: Statistics', 'nav-page', 'link', 'Statistics', '🧭');
    }
    if (/allianz|alliance/i.test(href)) {
      return makeTravResult('Navigate: Alliance', 'nav-page', 'link', 'Alliance', '🧭');
    }
  }

  // ── 18. TRAVIAN CLASS-BASED FALLBACK ───────────────────────────────────────
  for (const cls of classList) {
    const mapped = TRAVIAN_CLASS_MAP[cls];
    if (mapped) {
      return makeTravResult(
        `${mapped.role}: "${text || cls}"`,
        mapped.role, tag === 'a' ? 'link' : 'button', text, mapped.icon
      );
    }
  }
  // Also check parents for known Travian classes
  for (const [clsKey, mapped] of Object.entries(TRAVIAN_CLASS_MAP)) {
    if (el.closest(`.${clsKey}`)) {
      return makeTravResult(
        `${mapped.role}: "${text || clsKey}"`,
        mapped.role, tag === 'a' ? 'link' : 'button', text, mapped.icon
      );
    }
  }

  // Not a recognized Travian element — return null to fall through to generic
  return null;
}

// ─── Travian helper functions ────────────────────────────────────────────────

/**
 * Build a Travian analysis result object.
 */
function makeTravResult(label, role, elementType, textContent, icon) {
  return {
    label: label.slice(0, 80),
    role,
    elementType,
    context: getTravianPageType(),
    textContent: (textContent || '').slice(0, 60),
    icon: icon || ROLE_ICONS[role] || '❓',
  };
}

/**
 * Walk up from a "Start" button to find the farm list name.
 * In Travian T4.5, each farm list row contains the name and a Start button.
 *
 * @param {Element} el - The Start button or a child thereof
 * @returns {string} The farm list name, or 'Unknown list'
 */
function findFarmListName(el) {
  // Walk up to find the row container (typically a div wrapping one farm list entry)
  let node = el.parentElement;
  let depth = 0;

  while (node && depth < 6) {
    // Look for text that looks like a farm list name
    // Farm list rows usually have the name as a text node or in a span
    const allText = node.querySelectorAll('span, a, div, td');
    for (const child of allText) {
      if (child === el || child.contains(el) || el.contains(child)) continue;
      // Skip "Start" buttons, "being raided" labels, and stat numbers
      const t = getVisibleText(child);
      if (t && t.length > 0 && t.length < 50 &&
          !/^start|being raided|\/\d+|\d+\/\d+|create|edit/i.test(t) &&
          !/^\d+$/.test(t)) {
        return t;
      }
    }
    node = node.parentElement;
    depth++;
  }

  return 'Unknown list';
}

/**
 * Extract a village name from a link element in the sidebar.
 * @param {Element} linkEl
 * @returns {string}
 */
function extractVillageName(linkEl) {
  // Village links often have spans with the name
  const spans = linkEl.querySelectorAll('span');
  for (const span of spans) {
    const t = getVisibleText(span);
    // Skip coordinate strings like "(-96|189)"
    if (t && t.length > 0 && !/^\(?\-?\d+\|/.test(t)) {
      return t;
    }
  }
  // Fallback: use the link text, stripping coordinates
  const fullText = getVisibleText(linkEl);
  return fullText.replace(/\s*\(?\-?\d+\s*\|\s*\-?\d+\)?\s*$/, '').trim() || fullText;
}

/**
 * Extract coordinates from a village link.
 * @param {Element} linkEl
 * @returns {string} e.g. "(-96|189)" or ''
 */
function extractCoordinates(linkEl) {
  const fullText = getVisibleText(linkEl);
  const match = fullText.match(/\(?\s*\-?\d+\s*\|\s*\-?\d+\s*\)?/);
  return match ? match[0] : '';
}

/**
 * Find the building name from context around an element.
 * @param {Element} el
 * @returns {string}
 */
function findBuildingName(el) {
  // Check the page heading (h1, h2, .titleInHeader, etc.)
  const heading = document.querySelector('.titleInHeader, .build_title, h1.titleInHeader, #build h2, .contentContainer h1');
  if (heading) {
    const t = getVisibleText(heading);
    // Strip "Level X" suffix
    return t.replace(/\s*level\s*\d+/i, '').trim();
  }

  // Check parent for building name
  let node = el.parentElement;
  let depth = 0;
  while (node && depth < 4) {
    const h = node.querySelector('h1, h2, h3, .name, .title');
    if (h) {
      const t = getVisibleText(h);
      if (t && t.length < 50) return t.replace(/\s*level\s*\d+/i, '').trim();
    }
    node = node.parentElement;
    depth++;
  }

  return '';
}

/**
 * Find the nearest label for a form element.
 * @param {Element} el
 * @returns {string}
 */
function findNearestLabel(el) {
  // Check <label> with matching for=""
  const id = el.id;
  if (id) {
    const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (label) return getVisibleText(label);
  }
  // Check wrapping <label>
  const parentLabel = el.closest('label');
  if (parentLabel) return getVisibleText(parentLabel);
  // Check adjacent text
  const prev = el.previousElementSibling;
  if (prev) {
    const t = getVisibleText(prev);
    if (t && t.length < 40) return t;
  }
  return '';
}

// ─── Generic fallback analysis ───────────────────────────────────────────────

/** @constant {Object} Generic role keywords for non-Travian sites. */
const GENERIC_ROLE_HINTS = Object.freeze({
  navigation: ['overview', 'home', 'dashboard', 'menu', 'nav', 'back', 'next', 'prev'],
  action: ['start', 'send', 'submit', 'confirm', 'apply', 'save', 'create', 'add', 'launch'],
  toggle: ['toggle', 'expand', 'collapse', 'open', 'close', 'show', 'hide', 'dropdown'],
  delete: ['delete', 'remove', 'trash', 'discard', 'clear', 'reset', 'cancel'],
  form: ['login', 'signup', 'register', 'search', 'filter', 'sort'],
});

/**
 * Generic (non-Travian) element analysis.
 * @param {Element} el
 * @returns {Object}
 */
function analyzeGenericElement(el) {
  const tag = el.nodeName.toLowerCase();
  const text = getVisibleText(el);
  const ariaLabel = el.getAttribute('aria-label') || '';
  const title = el.getAttribute('title') || '';
  const alt = el.getAttribute('alt') || '';
  const href = el.getAttribute('href') || '';
  const placeholder = el.getAttribute('placeholder') || '';
  const name = el.getAttribute('name') || '';
  const type = el.getAttribute('type') || '';
  const role = el.getAttribute('role') || '';
  const value = el.value || el.getAttribute('value') || '';
  const classList = Array.from(el.classList).join(' ');

  const signals = [text, ariaLabel, title, alt, href, placeholder, name, classList, role].join(' ').toLowerCase();

  // Element type
  let elementType = 'text';
  if (role === 'button' || tag === 'button') elementType = 'button';
  else if (role === 'link' || tag === 'a') elementType = 'link';
  else if (tag === 'input' || tag === 'textarea' || tag === 'select') elementType = 'input';
  else if (tag === 'img' || tag === 'svg') elementType = 'image';
  else if (el.closest('a')) elementType = 'link';

  // Semantic role
  let semanticRole = 'unknown';
  let bestScore = 0;
  for (const [r, keywords] of Object.entries(GENERIC_ROLE_HINTS)) {
    let score = 0;
    for (const kw of keywords) {
      if (new RegExp(`\\b${kw}\\b`, 'i').test(signals)) score += 2;
      else if (signals.includes(kw)) score += 1;
    }
    if (score > bestScore) { semanticRole = r; bestScore = score; }
  }

  // Display text
  const displayText = [text, ariaLabel, title, alt, placeholder, name, value]
    .find(c => c && c.trim().length > 0 && c.trim().length <= 80) || '';
  const truncText = displayText.length > 40 ? displayText.slice(0, 37) + '…' : displayText;

  // Label
  const roleName = semanticRole !== 'unknown' ? semanticRole.charAt(0).toUpperCase() + semanticRole.slice(1) : '';
  const typeName = elementType.charAt(0).toUpperCase() + elementType.slice(1);
  let label;
  if (truncText) {
    label = roleName && roleName.toLowerCase() !== typeName.toLowerCase()
      ? `${roleName}: "${truncText}" (${typeName})`
      : `${typeName}: "${truncText}"`;
  } else {
    label = roleName ? `${roleName} ${typeName}` : typeName;
  }

  return {
    label,
    role: semanticRole,
    elementType,
    context: '',
    textContent: displayText.slice(0, 60),
    icon: ROLE_ICONS[semanticRole] || ROLE_ICONS[elementType] || '❓',
  };
}

// ─── Shared utility (used by both Travian and generic) ───────────────────────

/**
 * Get the visible text content of an element (trimmed, single-line).
 * @param {Element} el
 * @returns {string}
 */
function getVisibleText(el) {
  let text = '';
  try {
    text = (el.innerText || el.textContent || '').trim();
  } catch {
    text = (el.textContent || '').trim();
  }
  return text.replace(/\s+/g, ' ').slice(0, 120);
}

// ═══════════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Initialize the content script:
 * - Restore recording state if active
 * - Initialize the HUD overlay
 */
async function initialize() {
  try {
    const { isRecording: wasRecording } = await browser.storage.local.get('isRecording');
    if (wasRecording) {
      startRecording();
    }
  } catch (err) {
    logError('initialize', err);
  }
  
  initializeOverlay();
}

initialize();

// ═══════════════════════════════════════════════════════════════════════════════
// MESSAGE HANDLING
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Handle incoming messages from popup and background script.
 */
browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.action !== 'string') {
    sendResponse({ ok: false, detail: 'invalid message' });
    return;
  }
  
  const handlers = {
    ping: () => {
      sendResponse({ ok: true });
    },
    
    start_recording: () => {
      startRecording();
      sendResponse({ ok: true });
    },
    
    stop_recording: () => {
      stopRecording();
      sendResponse({ ok: true });
    },
    
    show_warning: () => {
      showWarning();
      sendResponse({ ok: true });
    },
    
    show_running_border: () => {
      showRunningBorder(msg.macroName || 'Macro');
      sendResponse({ ok: true });
    },
    
    hide_running_border: () => {
      hideRunningBorder();
      sendResponse({ ok: true });
    },
    
    runner_update: () => {
      if (msg.runner === null) {
        delete runnerStates[msg.runnerId];
      } else {
        runnerStates[msg.runnerId] = msg.runner;
      }
      updateOverlay();
      sendResponse({ ok: true });
    },
    
    perform_step: () => {
      if (!msg.step || typeof msg.step !== 'object') {
        sendResponse({ success: false, detail: 'invalid step' });
        return;
      }
      performStep(msg.step, msg.speed ?? 1)
        .then(sendResponse)
        .catch(err => {
          logError('performStep', err);
          sendResponse({ success: false, detail: String(err) });
        });
      return true; // Keep channel open for async
    },
  };
  
  const handler = handlers[msg.action];
  if (handler) {
    const result = handler();
    if (result === true) return true; // Async response needed
  } else {
    sendResponse({ ok: false, detail: `unknown action: ${msg.action}` });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// RECORDING
// ═══════════════════════════════════════════════════════════════════════════════

/** @constant {Object} Options for scroll event listener (must match for add/remove) */
const SCROLL_LISTENER_OPTIONS = { capture: true, passive: true };

/**
 * Start recording user interactions.
 */
function startRecording() {
  if (isRecording) return;
  
  isRecording = true;
  document.addEventListener('click', onRecordClick, true);
  document.addEventListener('input', onRecordInput, true);
  document.addEventListener('scroll', onRecordScroll, SCROLL_LISTENER_OPTIONS);
  document.addEventListener('keydown', onRecordKeydown, true);
  
  showBanner('Recording — open extension to stop');
}

/**
 * Stop recording and clean up.
 */
function stopRecording() {
  if (!isRecording) return;
  
  isRecording = false;
  document.removeEventListener('click', onRecordClick, true);
  document.removeEventListener('input', onRecordInput, true);
  document.removeEventListener('scroll', onRecordScroll, SCROLL_LISTENER_OPTIONS);
  document.removeEventListener('keydown', onRecordKeydown, true);
  
  // Clean up timers
  if (scrollTimer) {
    clearTimeout(scrollTimer);
    scrollTimer = null;
  }
  if (inputDebounceTimer) {
    clearTimeout(inputDebounceTimer);
    inputDebounceTimer = null;
  }
  
  // Flush any pending inputs
  if (pendingInputs.size > 0) {
    flushPendingInputs();
  }
  
  hideBanner();
}

/**
 * Handle click recording.
 * @param {MouseEvent} event
 */
function onRecordClick(event) {
  if (!isRecording || event.button !== 0) return;
  
  const selector = getCssPath(event.target);
  if (!selector) return;
  
  // Analyze the clicked element for human-readable labeling
  const analysis = analyzeElement(event.target);
  
  flashElement(event.target, COLORS.CLICK);
  
  // Build the step with base fields
  const step = {
    type: 'click',
    selector,
    label: analysis.label,
    elementRole: analysis.role,
    elementType: analysis.elementType,
    elementIcon: analysis.icon,
    elementText: analysis.textContent,
    elementContext: analysis.context,
  };
  
  // ── Travian: capture village name so playback can find it by name ──
  if (isTravianPage()) {
    const villageInfo = detectVillageClick(event.target);
    if (villageInfo) {
      step.villageName = villageInfo.name;
      step.villageCoords = villageInfo.coords || '';
      step.label = `🏘️ Switch Village: "${villageInfo.name}"${villageInfo.coords ? ' ' + villageInfo.coords : ''}`;
      step.elementRole = 'village-switch';
      step.elementIcon = '🏘️';
      
      // Log the specific village name so user sees it immediately
      logToPopup(`📌 Village detected: "${villageInfo.name}"`);
    }
    
    // ── Travian: capture farm list name so playback can find it by name ──
    const farmInfo = detectFarmListClick(event.target);
    if (farmInfo) {
      step.farmListName = farmInfo.name;
      step.farmListAction = farmInfo.action; // 'start', 'start-all', 'expand', 'edit'
      step.label = farmInfo.label;
      step.elementRole = farmInfo.role;
      step.elementIcon = farmInfo.icon;
      
      logToPopup(`📌 Farm list detected: "${farmInfo.name}"`);
    }
  }
  
  saveStep(step);
}

/**
 * Detect if a click is on a village name in the sidebar.
 * Returns { name, coords } or null.
 *
 * @param {Element} el - The clicked element
 * @returns {{ name: string, coords: string } | null}
 */
function detectVillageClick(el) {
  // Check if inside a village list sidebar area
  const groupWrapper = el.closest('.groupWrapper') ||
                       el.closest('[class*="villagelist"]') ||
                       el.closest('[class*="villageList"]') ||
                       el.closest('.sidebarBoxVillagelist');
  if (!groupWrapper) return null;
  
  // Find the link element (either el itself or an ancestor)
  const linkEl = el.closest('a') || (el.tagName === 'A' ? el : null);
  if (!linkEl) {
    // Maybe clicked on a span inside an <a>
    const parentLink = el.parentElement?.closest('a');
    if (!parentLink) return null;
    return extractVillageInfo(parentLink);
  }
  
  return extractVillageInfo(linkEl);
}

/**
 * Extract village info from a village link element.
 * @param {Element} linkEl
 * @returns {{ name: string, coords: string } | null}
 */
function extractVillageInfo(linkEl) {
  const name = extractVillageName(linkEl);
  if (!name || name.length === 0) return null;
  
  const coords = extractCoordinates(linkEl);
  return { name, coords };
}

/**
 * Detect if a click is on a farm list Start button or related control.
 * Returns { name, action, label, role, icon } or null.
 *
 * @param {Element} el - The clicked element
 * @returns {Object | null}
 */
function detectFarmListClick(el) {
  const tag = el.nodeName.toLowerCase();
  
  // Check for Start button
  const btn = (tag === 'button') ? el : el.closest('button');
  if (btn) {
    const btnText = getVisibleText(btn).trim();
    
    // "Start" or "Start (N)" button
    if (/^start(\s*\(\d+\))?$/i.test(btnText)) {
      const name = findFarmListName(btn);
      const countMatch = btnText.match(/\((\d+)\)/);
      const count = countMatch ? countMatch[1] : '';
      return {
        name,
        action: 'start',
        label: `🌾 Send Farm List: "${name}"${count ? ' (' + count + ' farms)' : ''}`,
        role: 'farm-send',
        icon: '🌾',
      };
    }
    
    // "Start all farm lists"
    if (/start\s+all\s+farm/i.test(btnText)) {
      return {
        name: '__ALL__',
        action: 'start-all',
        label: '🌾 Send ALL Farm Lists',
        role: 'farm-send-all',
        icon: '🌾',
      };
    }
    
    // "Create farm list"
    if (/create\s+farm/i.test(btnText)) {
      return {
        name: '',
        action: 'create',
        label: '🌾 Create New Farm List',
        role: 'farm-create',
        icon: '🌾',
      };
    }
  }
  
  return null;
}

/**
 * Handle input recording with debouncing.
 * @param {InputEvent} event
 */
function onRecordInput(event) {
  if (!isRecording) return;
  
  const { target } = event;
  if (!target?.tagName) return;
  
  const selector = getCssPath(target);
  if (!selector) return;
  
  // Analyze the input element
  const analysis = analyzeElement(target);
  
  // Store latest value for this selector
  pendingInputs.set(selector, {
    target,
    value: target.value,
    timestamp: Date.now(),
    label: analysis.label,
    elementRole: analysis.role,
    elementType: analysis.elementType,
    elementIcon: analysis.icon,
    elementText: analysis.textContent,
    elementContext: analysis.context,
  });
  
  flashElement(target, COLORS.INPUT);
  
  // Debounce: wait for typing pause before saving
  if (inputDebounceTimer) clearTimeout(inputDebounceTimer);
  inputDebounceTimer = setTimeout(flushPendingInputs, TIMING.INPUT_DEBOUNCE_MS);
}

/**
 * Flush pending input recordings to storage.
 */
async function flushPendingInputs() {
  if (pendingInputs.size === 0) return;
  
  const inputs = new Map(pendingInputs);
  pendingInputs.clear();
  
  try {
    const { macroSteps: steps = [] } = await browser.storage.local.get('macroSteps');
    
    for (const [selector, data] of inputs) {
      // Find existing input step for this selector
      const existingIdx = steps.findIndex(
        (s, i) => s.type === 'input' && s.selector === selector && i === steps.length - 1
      );
      
      if (existingIdx !== -1 && existingIdx === steps.length - 1) {
        // Update the most recent step for this selector
        steps[existingIdx].value = data.value;
        steps[existingIdx].timestamp = data.timestamp;
      } else {
        // Add new step with element analysis
        steps.push({
          type: 'input',
          selector,
          value: data.value,
          delay: randInt(TIMING.STEP_DELAY_MIN, TIMING.STEP_DELAY_MAX),
          timestamp: data.timestamp,
          label: data.label || '',
          elementRole: data.elementRole || '',
          elementType: data.elementType || '',
          elementIcon: data.elementIcon || '',
          elementText: data.elementText || '',
          elementContext: data.elementContext || '',
        });
      }
    }
    
    await browser.storage.local.set({ macroSteps: steps });
    
    // Log each input
    for (const [, data] of inputs) {
      logToPopup(`Rec [INPUT] "${String(data.value).slice(0, 20)}"`);
    }
  } catch (err) {
    logError('flushPendingInputs', err);
    // Fallback: save individually
    for (const [selector, data] of inputs) {
      saveStep({
        type: 'input',
        selector,
        value: data.value,
        label: data.label || '',
        elementRole: data.elementRole || '',
        elementType: data.elementType || '',
        elementIcon: data.elementIcon || '',
        elementText: data.elementText || '',
        elementContext: data.elementContext || '',
      });
    }
  }
}

/**
 * Handle scroll recording with debouncing.
 */
function onRecordScroll() {
  if (!isRecording) return;
  
  if (scrollTimer) clearTimeout(scrollTimer);
  
  scrollTimer = setTimeout(() => {
    if (!isRecording) return;
    scrollTimer = null;
    
    saveStep({
      type: 'scroll',
      x: Math.round(window.scrollX),
      y: Math.round(window.scrollY),
    });
    
    flashBody(COLORS.SCROLL);
  }, TIMING.SCROLL_DEBOUNCE_MS);
}

/**
 * Handle special key recording.
 * @param {KeyboardEvent} event
 */
function onRecordKeydown(event) {
  if (!isRecording || !SPECIAL_KEYS.has(event.key)) return;
  
  const selector = getCssPath(event.target) ?? '';
  const analysis = analyzeElement(event.target);
  
  saveStep({
    type: 'keydown',
    selector,
    key: event.key,
    label: analysis.label,
    elementRole: analysis.role,
    elementType: analysis.elementType,
    elementIcon: analysis.icon,
    elementText: analysis.textContent,
    elementContext: analysis.context,
  });
}

/**
 * Save a recorded step to storage.
 * @param {Object} step - Step data
 */
function saveStep(step) {
  step.delay = randInt(TIMING.STEP_DELAY_MIN, TIMING.STEP_DELAY_MAX);
  step.timestamp = Date.now();
  
  browser.storage.local.get('macroSteps')
    .then(({ macroSteps: steps = [] }) => {
      steps.push(step);
      return browser.storage.local.set({ macroSteps: steps });
    })
    .then(() => {
      logToPopup(`Rec [${step.type.toUpperCase()}] ${describeStep(step)}`);
    })
    .catch(err => logError('saveStep', err));
}

/**
 * Generate a human-readable description of a step.
 * @param {Object} step
 * @returns {string}
 */
function describeStep(step) {
  // Use the human-readable label if available
  if (step.label) {
    const short = step.label.length > 40 ? step.label.slice(0, 37) + '…' : step.label;
    return short;
  }
  switch (step.type) {
    case 'click': return step.selector?.slice(-30) ?? 'unknown';
    case 'input': return `"${String(step.value ?? '').slice(0, 20)}"`;
    case 'scroll': return `Y=${step.y ?? 0}`;
    case 'keydown': return step.key ?? 'unknown';
    default: return step.type;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// PLAYBACK
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Execute a macro step with human-like behavior.
 * @param {Object} step - Step to execute
 * @param {number} [speed=1] - Speed multiplier
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function performStep(step, speed = 1) {
  if (!step || typeof step.type !== 'string') {
    return { success: false, detail: 'invalid step format' };
  }
  
  try {
    // Random micro-pause for human-like behavior (4% chance)
    if (Math.random() < 0.04) {
      await sleep(rand(1500, 7000) / speed);
    }
    
    const handlers = {
      click: () => executeClick(step, speed),
      input: () => executeInput(step, speed),
      scroll: () => executeScroll(step, speed),
      keydown: () => executeKeydown(step, speed),
    };
    
    const handler = handlers[step.type];
    if (!handler) {
      return { success: false, detail: `unknown type: ${step.type}` };
    }
    
    return await handler();
  } catch (err) {
    logError('performStep', err);
    return { success: false, detail: String(err) };
  }
}

/**
 * Execute a click step with realistic mouse movement.
 * @param {Object} step
 * @param {number} speed
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function executeClick(step, speed) {
  if (!step.selector || typeof step.selector !== 'string') {
    return { success: false, detail: 'missing selector' };
  }
  
  let target = null;
  
  // ── Travian: Try to find element by stored name first (more reliable than CSS selectors) ──
  if (isTravianPage()) {
    target = findTravianElementByName(step);
  }
  
  // ── Fallback: Use CSS selector with retry ──
  if (!target) {
    target = await waitForElement(step.selector, 3000);
  }
  
  if (!target) {
    const nameHint = step.villageName || step.farmListName || '';
    return { success: false, detail: `not found: ${nameHint || step.selector.slice(-50)}` };
  }
  
  // Scroll into view
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  await jitter(180, 500, speed);
  
  const rect = target.getBoundingClientRect();
  
  // Handle elements with no visible rect
  if (rect.width < 2 || rect.height < 2) {
    target.click();
    return { success: true, detail: 'clicked (no-rect)' };
  }
  
  // Calculate click position with edge padding
  const padding = 0.15;
  const tx = rect.left + rect.width * (padding + Math.random() * (1 - 2 * padding));
  const ty = rect.top + rect.height * (padding + Math.random() * (1 - 2 * padding));
  
  // Simulate mouse approach
  await simulateMouseApproach(tx, ty, speed);
  await jitter(45, 180, speed);
  
  flashElement(target, COLORS.PLAYBACK);
  
  // Dispatch mouse events
  const mouseOpts = {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: tx,
    clientY: ty,
    screenX: tx + window.screenX,
    screenY: ty + window.screenY,
  };
  
  target.dispatchEvent(new MouseEvent('mouseover', mouseOpts));
  target.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
  await jitter(55, 165, speed);
  target.dispatchEvent(new MouseEvent('mouseup', mouseOpts));
  target.dispatchEvent(new MouseEvent('click', mouseOpts));
  
  const detail = step.villageName
    ? `village: ${step.villageName}`
    : step.farmListName
      ? `farm: ${step.farmListName}`
      : step.selector.slice(-30);
  
  return { success: true, detail };
}

/**
 * Find a Travian element by the stored name (village name or farm list name).
 * This is more reliable than CSS selectors which break when:
 * - Village list order changes
 * - `a.active` targets the wrong village
 * - Farm lists are reordered or renamed
 *
 * @param {Object} step - Step with villageName or farmListName
 * @returns {Element|null}
 */
function findTravianElementByName(step) {
  // ── Find village by name in sidebar ──
  if (step.villageName) {
    return findVillageByName(step.villageName);
  }
  
  // ── Find farm list Start button by farm list name ──
  if (step.farmListName) {
    if (step.farmListAction === 'start-all') {
      return findFarmListStartAllButton();
    }
    return findFarmListStartButton(step.farmListName);
  }
  
  return null;
}

/**
 * Find a village link in the sidebar by its name.
 * Searches all village links in groupWrappers/villagelist areas.
 *
 * @param {string} villageName - The village name to find
 * @returns {Element|null} The clickable link/span element
 */
function findVillageByName(villageName) {
  if (!villageName) return null;
  
  const nameLower = villageName.toLowerCase().trim();
  
  // Search in all known sidebar containers
  const containers = document.querySelectorAll(
    '.groupWrapper, .sidebarBoxVillagelist, [class*="villageList"], [class*="villagelist"]'
  );
  
  for (const container of containers) {
    const links = container.querySelectorAll('a');
    for (const link of links) {
      // Check all spans inside the link for the village name
      const spans = link.querySelectorAll('span');
      for (const span of spans) {
        const spanText = getVisibleText(span).toLowerCase().trim();
        if (spanText === nameLower) {
          // Return the span (which is what the user actually clicks)
          return span;
        }
      }
      
      // Also check the link text itself (minus coordinates)
      const linkName = extractVillageName(link).toLowerCase().trim();
      if (linkName === nameLower) {
        return link;
      }
    }
  }
  
  // Broader search: look at ALL links on the page
  const allLinks = document.querySelectorAll('a');
  for (const link of allLinks) {
    const spans = link.querySelectorAll('span.name, span[class*="name"]');
    for (const span of spans) {
      if (getVisibleText(span).toLowerCase().trim() === nameLower) {
        return span;
      }
    }
  }
  
  return null;
}

/**
 * Find the Start button for a specific farm list by the farm list's name.
 * Searches through all farm list entries on the page.
 *
 * @param {string} farmListName - The farm list name to find
 * @returns {Element|null} The Start button element
 */
function findFarmListStartButton(farmListName) {
  if (!farmListName) return null;
  
  const nameLower = farmListName.toLowerCase().trim();
  
  // Find all buttons that say "Start" or "Start (N)"
  const buttons = document.querySelectorAll('button');
  
  for (const btn of buttons) {
    const btnText = getVisibleText(btn).trim();
    if (!/^start(\s*\(\d+\))?$/i.test(btnText)) continue;
    
    // This is a Start button — check what farm list it belongs to
    const listName = findFarmListName(btn).toLowerCase().trim();
    if (listName === nameLower) {
      return btn;
    }
  }
  
  // Partial match fallback (in case the name changed slightly)
  for (const btn of buttons) {
    const btnText = getVisibleText(btn).trim();
    if (!/^start/i.test(btnText)) continue;
    
    const listName = findFarmListName(btn).toLowerCase().trim();
    if (listName.includes(nameLower) || nameLower.includes(listName)) {
      return btn;
    }
  }
  
  return null;
}

/**
 * Find the "Start all farm lists" button.
 * @returns {Element|null}
 */
function findFarmListStartAllButton() {
  const buttons = document.querySelectorAll('button');
  for (const btn of buttons) {
    const text = getVisibleText(btn).trim();
    if (/start\s+all\s+farm/i.test(text)) {
      return btn;
    }
  }
  return null;
}

/**
 * Simulate realistic mouse movement toward a target.
 * @param {number} tx - Target X coordinate
 * @param {number} ty - Target Y coordinate
 * @param {number} speed
 */
async function simulateMouseApproach(tx, ty, speed) {
  const startX = tx + rand(-160, 160);
  const startY = ty + rand(-90, 90);
  const points = randInt(4, 9);
  
  for (let i = 1; i <= points; i++) {
    const t = i / points;
    const ease = t * t; // Ease-in curve
    const bow = Math.sin(Math.PI * t) * rand(-14, 14);
    const mx = startX + (tx - startX) * ease + bow + rand(-3, 3);
    const my = startY + (ty - startY) * ease + rand(-3, 3);
    
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: mx,
      clientY: my,
    }));
    
    await sleep(rand(8, 28) / speed);
  }
}

/**
 * Execute an input step with realistic typing.
 * @param {Object} step
 * @param {number} speed
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function executeInput(step, speed) {
  if (!step.selector || typeof step.selector !== 'string') {
    return { success: false, detail: 'missing selector' };
  }
  
  // FIX #1D: Use waitForElement for resilient element lookup with retry
  const target = await waitForElement(step.selector, 3000);
  if (!target) {
    return { success: false, detail: `not found: ${step.selector.slice(-50)}` };
  }
  
  target.focus();
  flashElement(target, COLORS.INPUT);
  
  // Clear existing value
  target.value = '';
  target.dispatchEvent(new Event('input', { bubbles: true }));
  await jitter(80, 250, speed);
  
  const text = String(step.value ?? '');
  
  // Type each character with human-like timing
  for (let i = 0; i < text.length; i++) {
    // Random pause to simulate thinking (8% chance after first char)
    if (i > 0 && Math.random() < 0.08) {
      await jitter(250, 1200, speed);
    }
    
    target.value += text[i];
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('keypress', { bubbles: true }));
    await sleep(rand(28, 115) / speed);
  }
  
  target.dispatchEvent(new Event('change', { bubbles: true }));
  
  const preview = text.length > 20 ? `${text.slice(0, 20)}…` : text;
  return { success: true, detail: `"${preview}"` };
}

/**
 * Execute a scroll step.
 * @param {Object} step
 * @param {number} speed
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function executeScroll(step, speed) {
  const x = typeof step.x === 'number' ? step.x : 0;
  const y = typeof step.y === 'number' ? step.y : 0;
  
  window.scrollTo({ top: y, left: x, behavior: 'smooth' });
  await sleep(Math.round(rand(700, 1100) / speed));
  
  return { success: true, detail: `Y=${y}` };
}

/**
 * Execute a keydown step.
 * @param {Object} step
 * @param {number} speed
 * @returns {Promise<{success: boolean, detail?: string}>}
 */
async function executeKeydown(step, speed) {
  if (!step.key || typeof step.key !== 'string') {
    return { success: false, detail: 'missing key' };
  }
  
  const target = step.selector
    ? (findElementWithFallback(step.selector) ?? document.activeElement)
    : document.activeElement;
  
  if (!target) {
    return { success: false, detail: 'no target element' };
  }
  
  const keyOpts = { key: step.key, bubbles: true, cancelable: true };
  
  target.dispatchEvent(new KeyboardEvent('keydown', keyOpts));
  await jitter(40, 95, speed);
  target.dispatchEvent(new KeyboardEvent('keyup', keyOpts));
  
  // Handle Enter key form submission
  if (step.key === 'Enter') {
    const form = target.closest?.('form');
    if (form) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
  }
  
  return { success: true, detail: step.key };
}

/**
 * Add random jitter delay.
 * @param {number} minMs
 * @param {number} maxMs
 * @param {number} speed
 */
async function jitter(minMs, maxMs, speed = 1) {
  await sleep(Math.round(rand(minMs, maxMs) / speed));
}

// ═══════════════════════════════════════════════════════════════════════════════
// DOM UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Find an element by CSS selector with error handling.
 * @param {string} selector
 * @returns {Element|null}
 */
function findElement(selector) {
  if (!selector || typeof selector !== 'string') return null;
  
  try {
    return document.querySelector(selector);
  } catch (err) {
    logError('findElement', err);
    return null;
  }
}

/**
 * FIX #1D: Find an element with progressive fallback strategies.
 * 
 * If the exact selector fails, tries progressively looser strategies:
 * 1. Exact selector (original behavior)
 * 2. Strip nth-child/nth-of-type from the last segment only
 * 3. Try just the last segment of the selector path
 * 4. Try attribute-based selectors extracted from the original
 * 
 * @param {string} selector
 * @returns {Element|null}
 */
function findElementWithFallback(selector) {
  if (!selector || typeof selector !== 'string') return null;
  
  // Strategy 1: Exact match
  const exact = findElement(selector);
  if (exact) return exact;
  
  // Strategy 2: Strip positional pseudo-classes from the last segment
  // e.g., "div > button.submit:nth-child(2)" → "div > button.submit"
  const strippedLast = selector.replace(
    /:nth-(?:child|of-type)\(\d+\)(?=[^>]*$)/g, ''
  );
  if (strippedLast !== selector) {
    try {
      const candidates = document.querySelectorAll(strippedLast);
      if (candidates.length === 1) return candidates[0];
      // If multiple matches, try to find visible one
      if (candidates.length > 1) {
        for (const el of candidates) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) return el;
        }
      }
    } catch { /* invalid selector, skip */ }
  }
  
  // Strategy 3: Try just the last segment (most specific part)
  const segments = selector.split(/\s*>\s*/);
  if (segments.length > 1) {
    const lastSegment = segments[segments.length - 1].trim();
    try {
      const candidates = document.querySelectorAll(lastSegment);
      if (candidates.length === 1) return candidates[0];
    } catch { /* invalid selector, skip */ }
  }
  
  // Strategy 4: Extract attribute selectors (e.g., [data-testid="foo"])
  const attrMatch = selector.match(/\[([^\]]+)\]/);
  if (attrMatch) {
    try {
      const candidates = document.querySelectorAll(`[${attrMatch[1]}]`);
      if (candidates.length === 1) return candidates[0];
    } catch { /* skip */ }
  }
  
  return null;
}

/**
 * Wait for an element to appear in the DOM, with timeout.
 * @param {string} selector - CSS selector
 * @param {number} timeoutMs - Maximum wait time
 * @returns {Promise<Element|null>}
 */
async function waitForElement(selector, timeoutMs = 3000) {
  // Try immediate lookup first
  const immediate = findElementWithFallback(selector);
  if (immediate) return immediate;
  
  // Poll for the element
  const interval = 200;
  const maxAttempts = Math.ceil(timeoutMs / interval);
  
  for (let i = 0; i < maxAttempts; i++) {
    await sleep(interval);
    const found = findElementWithFallback(selector);
    if (found) return found;
  }
  
  return null;
}

/**
 * FIX #1A, #1B, #1C: Generate a robust CSS selector path for an element.
 * 
 * Improvements over v4.2.0:
 * - Prefers stable attributes (data-testid, aria-label, name, etc.) over positional selectors
 * - Uses nth-child instead of nth-of-type when classes are present (avoids the mismatch bug)
 * - Better dynamic class filtering using known CSS-in-JS patterns
 * - Falls back to positional-only when no stable identifiers exist
 * 
 * @param {Element} el
 * @returns {string|null}
 */
function getCssPath(el) {
  if (!(el instanceof Element)) return null;
  
  // Fast path: element has a stable ID
  if (el.id && isStableId(el.id)) {
    return `#${CSS.escape(el.id)}`;
  }
  
  // FIX #1C: Try attribute-based selector first
  const attrSelector = getAttributeSelector(el);
  if (attrSelector) {
    try {
      if (document.querySelectorAll(attrSelector).length === 1) {
        return attrSelector;
      }
    } catch { /* fall through to path-based approach */ }
  }
  
  const segments = [];
  let node = el;
  
  while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.documentElement) {
    const tag = node.nodeName.toLowerCase();
    
    // Try attribute-based selector for this node
    const nodeAttr = getAttributeSelector(node);
    if (nodeAttr) {
      segments.unshift(nodeAttr);
      // Check if current path is unique
      const currentPath = segments.join(' > ');
      try {
        if (document.querySelectorAll(currentPath).length === 1) break;
      } catch { /* continue building */ }
      node = node.parentElement;
      continue;
    }
    
    // FIX #1B: Improved class name filtering
    const stableClasses = Array.from(node.classList)
      .filter(c => isStableClassName(c))
      .slice(0, 3); // Allow up to 3 classes for better specificity
    
    let segment = tag + (stableClasses.length ? '.' + stableClasses.map(c => CSS.escape(c)).join('.') : '');
    
    // FIX #1A: Use nth-child when classes are present, nth-of-type when no classes.
    // This avoids the semantic mismatch where nth-of-type counts by tag name
    // irrespective of classes, causing selectors like div.foo:nth-of-type(3) to
    // target the 3rd div (even if it doesn't have class "foo").
    const parent = node.parentElement;
    if (parent) {
      if (stableClasses.length > 0) {
        // With classes: use nth-child (counts ALL children regardless of type)
        const childIndex = Array.from(parent.children).indexOf(node);
        if (childIndex !== -1) {
          const sameSelector = Array.from(parent.children).filter(c => {
            if (c.nodeName !== node.nodeName) return false;
            return stableClasses.every(cls => c.classList.contains(cls));
          });
          if (sameSelector.length > 1) {
            segment += `:nth-child(${childIndex + 1})`;
          }
        }
      } else {
        // Without classes: nth-of-type is fine (counting by tag is the only disambiguator)
        const siblings = Array.from(parent.children)
          .filter(c => c.nodeName === node.nodeName);
        if (siblings.length > 1) {
          segment += `:nth-of-type(${siblings.indexOf(node) + 1})`;
        }
      }
    }
    
    segments.unshift(segment);
    node = node.parentElement;
    
    // Check if current path is unique
    const currentPath = segments.join(' > ');
    try {
      if (document.querySelectorAll(currentPath).length === 1) break;
    } catch {
      // Invalid selector, continue building
    }
  }
  
  return segments.length ? segments.join(' > ') : el.nodeName.toLowerCase();
}

/**
 * Check if an ID is likely stable (not dynamically generated).
 * @param {string} id
 * @returns {boolean}
 */
function isStableId(id) {
  if (!id) return false;
  // Reject IDs that look auto-generated: pure hex, UUIDs, react IDs, numeric
  if (/^[a-f0-9]{8,}$/i.test(id)) return false;           // hex hash
  if (/^[a-f0-9-]{36}$/i.test(id)) return false;           // UUID
  if (/^:r[a-z0-9]+:$/.test(id)) return false;             // React useId
  if (/^\d+$/.test(id)) return false;                       // Pure numeric
  if (/^[a-z]{1,3}[-_][a-z0-9]{6,}$/i.test(id)) return false; // hash-style
  // Must start with a letter and contain word chars
  return /^[a-zA-Z][\w-]*$/.test(id);
}

/**
 * FIX #1B: Check if a class name is stable (not dynamically generated).
 * @param {string} className
 * @returns {boolean}
 */
function isStableClassName(className) {
  if (!className || className.length === 0 || className.length > 40) return false;
  
  // Check against known dynamic patterns
  for (const pattern of DYNAMIC_CLASS_PATTERNS) {
    if (pattern.test(className)) return false;
  }
  
  // Must start with a letter (or single letter is ok for utility frameworks)
  return /^[a-zA-Z][\w-]*$/.test(className);
}

/**
 * FIX #1C: Generate an attribute-based selector for an element.
 * Tries stable attributes in priority order.
 * @param {Element} el
 * @returns {string|null} Attribute selector like 'button[data-testid="submit"]'
 */
function getAttributeSelector(el) {
  const tag = el.nodeName.toLowerCase();
  
  for (const attr of STABLE_ATTRIBUTES) {
    const value = el.getAttribute(attr);
    if (value && value.length > 0 && value.length <= 80) {
      // Skip values that look dynamic (UUIDs, hashes, pure numbers over 4 digits)
      if (/^[a-f0-9-]{20,}$/i.test(value)) continue;
      if (/^\d{5,}$/.test(value)) continue;
      
      return `${tag}[${attr}="${CSS.escape(value)}"]`;
    }
  }
  
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════════
// VISUAL FEEDBACK
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Flash an element's outline for visual feedback.
 * FIX #2B: Skip if target is body and warning is active.
 * @param {Element} el
 * @param {string} color
 */
function flashElement(el, color) {
  if (!el?.style) return;
  
  // FIX #2B: Don't clobber warning outline on body
  if (el === document.body && (warningState || runningBorderEl)) return;
  
  const prevOutline = el.style.outline;
  el.style.outline = `3px solid ${color}`;
  
  setTimeout(() => {
    if (el.style) el.style.outline = prevOutline;
  }, TIMING.FLASH_DURATION_MS);
}

/**
 * Flash the body outline for visual feedback.
 * Skip when warning or running border is active.
 * @param {string} color
 */
function flashBody(color) {
  if (warningState || runningBorderEl) return;
  
  if (!document.body) return;
  
  const prev = document.body.style.outline;
  document.body.style.outline = `4px solid ${color}`;
  
  setTimeout(() => {
    if (!warningState && !runningBorderEl && document.body) {
      document.body.style.outline = prev;
    }
  }, TIMING.FLASH_DURATION_MS - 20);
}

/**
 * Create or get the warning/running border overlay element.
 * Uses a fixed-position overlay div that cannot be overridden by page CSS.
 * @returns {HTMLElement}
 */
function getOrCreateBorderOverlay() {
  let el = document.getElementById('macro-recorder-border-overlay');
  if (el) return el;
  
  el = document.createElement('div');
  el.id = 'macro-recorder-border-overlay';
  
  Object.assign(el.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    pointerEvents: 'none',
    zIndex: '2147483646',
    border: 'none',
    boxSizing: 'border-box',
    display: 'none',
    transition: 'border-color 0.3s ease-in-out',
  });
  
  // Attach to document element (not body) to survive body reflows
  (document.documentElement || document.body).appendChild(el);
  return el;
}

/**
 * Show warning visual indicator (pulsing red border) using overlay.
 * 
 * Uses a dedicated overlay div instead of body inline styles,
 * making it immune to page CSS overrides.
 * 
 * @param {number} durationMs - How long the warning should remain active
 */
function showWarning(durationMs = TIMING.WARNING_DURATION_MS) {
  // If running border is active, it takes priority — skip short warning
  if (runningBorderEl) return;
  
  // Clean up existing warning
  if (warningState) {
    clearInterval(warningState.interval);
    warningState = null;
  }
  
  const overlay = getOrCreateBorderOverlay();
  overlay.style.display = 'block';
  overlay.style.border = `6px solid ${COLORS.WARNING}`;
  
  // Pulse effect
  let flash = true;
  const interval = setInterval(() => {
    flash = !flash;
    overlay.style.borderColor = flash ? COLORS.WARNING : COLORS.WARNING_DIM;
  }, TIMING.WARNING_PULSE_MS);
  
  warningState = { interval };
  
  // Auto-clear after duration
  setTimeout(() => {
    if (warningState?.interval === interval) {
      clearInterval(interval);
      // Only hide if running border hasn't taken over
      if (!runningBorderEl) {
        overlay.style.display = 'none';
        overlay.style.border = 'none';
      }
      warningState = null;
    }
  }, durationMs);
}

/**
 * Show a persistent red border while a macro is running.
 * This border stays visible until explicitly hidden.
 * @param {string} macroName - Name of the running macro (for debugging)
 */
function showRunningBorder(macroName) {
  // Clean up any existing warning pulse
  if (warningState) {
    clearInterval(warningState.interval);
    warningState = null;
  }
  
  const overlay = getOrCreateBorderOverlay();
  overlay.style.display = 'block';
  overlay.style.border = `5px solid ${COLORS.WARNING}`;
  overlay.style.transition = 'none';
  
  runningBorderEl = overlay;
}

/**
 * Hide the running border.
 */
function hideRunningBorder() {
  runningBorderEl = null;
  
  // Only hide the overlay if no warning is active
  if (!warningState) {
    const overlay = document.getElementById('macro-recorder-border-overlay');
    if (overlay) {
      overlay.style.display = 'none';
      overlay.style.border = 'none';
    }
  }
}

/**
 * Show recording banner at top of page.
 * @param {string} text
 */
function showBanner(text) {
  hideBanner();
  
  if (!document.body) return; // FIX #2D: guard
  
  bannerEl = document.createElement('div');
  Object.assign(bannerEl.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    background: 'rgba(30, 10, 10, 0.92)',
    color: '#ff5f5f',
    textAlign: 'center',
    padding: '8px 16px',
    fontSize: '13px',
    fontWeight: '700',
    zIndex: '2147483647',
    fontFamily: 'system-ui, sans-serif',
    letterSpacing: '0.5px',
    boxShadow: '0 2px 12px rgba(0, 0, 0, 0.6)',
    borderBottom: '1px solid rgba(255, 95, 95, 0.3)',
  });
  bannerEl.textContent = `🔴 ${text}`;
  document.body.appendChild(bannerEl);
}

/**
 * Hide the recording banner.
 */
function hideBanner() {
  if (bannerEl) {
    bannerEl.remove();
    bannerEl = null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// HUD OVERLAY
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Initialize the on-screen HUD overlay for runner status.
 */
function initializeOverlay() {
  if (!document.body) { // FIX #2D: guard
    document.addEventListener('DOMContentLoaded', initializeOverlay, { once: true });
    return;
  }
  
  overlayEl = document.createElement('div');
  overlayEl.id = 'macro-recorder-timers';

  Object.assign(overlayEl.style, {
    position: 'fixed',
    top: '570px',
    right: '13px',
    background: 'rgba(26, 26, 30, 0.85)',
    border: '1px solid #3a3a40',
    borderRadius: '6px',
    color: '#e8e8ec',
    padding: '10px',
    fontFamily: 'system-ui, sans-serif',
    fontSize: '12px',
    zIndex: '2147483647',
    minWidth: '190px',
    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
    pointerEvents: 'none', // Allow clicks to pass through by default
    display: 'none',
  });

  // Click on a macro name row to pause/resume its timer
  overlayEl.addEventListener('click', async (e) => {
    const nameEl = e.target.closest('[data-runner-id]');
    if (!nameEl) return;
    const runnerId = nameEl.dataset.runnerId;
    const runner = runnerStates[runnerId];
    if (!runner) return;
    if (runner.isPaused) {
      await browser.runtime.sendMessage({ action: 'resume_runner', runnerId }).catch(() => {});
      runner.isPaused = false;
    } else if (runner.isWaiting) {
      await browser.runtime.sendMessage({ action: 'pause_runner', runnerId }).catch(() => {});
      runner.isPaused = true;
    }
    updateOverlay();
  });
  
  document.body.appendChild(overlayEl);
  
  // Fetch initial state
  browser.runtime.sendMessage({ action: 'get_runner_states' })
    .then(response => {
      if (response?.states) {
        runnerStates = response.states;
        updateOverlay();
        
        // Check if we need to restore visual states after a refresh
        const now = Date.now();
        let hasActiveRunner = false;
        for (const runner of Object.values(runnerStates)) {
          if (runner.isRunning && !runner.isWaiting && !runner.isPaused) {
            hasActiveRunner = true;
          }
          if (runner.isWaiting && runner.nextRunAt) {
            const timeRemaining = runner.nextRunAt - now;
            if (timeRemaining > 0 && timeRemaining <= TIMING.WARNING_DURATION_MS) {
              showWarning(timeRemaining);
              break; 
            }
          }
        }
        
        // Restore running border if a macro is actively executing
        if (hasActiveRunner) {
          showRunningBorder('Macro');
        }
      }
    })
    .catch(() => {});
  
  // Update every second
  if (overlayInterval) clearInterval(overlayInterval);
  overlayInterval = setInterval(updateOverlay, 1000);
}

/**
 * Update the HUD overlay content.
 */
function updateOverlay() {
  if (!overlayEl) return;
  
  const activeRunners = Object.values(runnerStates).filter(r => r?.isRunning);
  
  if (activeRunners.length === 0) {
    overlayEl.style.display = 'none';
    return;
  }
  
  overlayEl.style.display = 'block';
  
  let html = `
    <div style="font-weight: bold; border-bottom: 1px solid #3a3a40; 
                padding-bottom: 4px; margin-bottom: 6px; color: #a0a0a8;">
      Active Macros
    </div>
  `;
  
  for (const runner of activeRunners) {
    let status;
    let color;
    const canToggle = runner.isWaiting || runner.isPaused;

    if (runner.isPaused) {
      const remain = runner.pausedRemaining ? formatSeconds(Math.round(runner.pausedRemaining)) : '';
      status = remain ? `⏸ ${remain}` : '⏸ Paused';
      color = '#f59e0b'; // Warning yellow
    } else if (runner.isWaiting && runner.nextRunAt) {
      const remain = Math.max(0, Math.round((runner.nextRunAt - Date.now()) / 1000));
      status = `⏳ ${formatSeconds(remain)}`;
      color = '#f59e0b'; // Warning yellow
    } else {
      status = '▶ Running';
      color = '#22c55e'; // Success green
    }

    const nameTitle = canToggle
      ? `${runner.macroName} — click to ${runner.isPaused ? 'resume' : 'pause'}`
      : runner.macroName;
    const nameStyle = canToggle
      ? `pointer-events:auto;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;border-bottom:1px dashed rgba(255,255,255,0.25);`
      : `white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;`;

    html += `
      <div style="display: flex; justify-content: space-between; margin-bottom: 4px; gap: 12px;">
        <span style="${nameStyle}" title="${nameTitle}"
              ${canToggle ? `data-runner-id="${runner.runnerId}"` : ''}
        >${runner.macroName}</span>
        <span style="color: ${color}; white-space: nowrap; font-variant-numeric: tabular-nums;">
          ${status}
        </span>
      </div>
    `;
  }
  
  overlayEl.innerHTML = html;
}