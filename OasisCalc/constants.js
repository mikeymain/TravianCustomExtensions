/**
 * TRAVIAN OASIS HUNTER (FIREFOX EDITION)
 * constants.js — Static data, storage keys, and shared mutable state
 */

// ==========================================
// 1. CONFIGURATION & CONSTANTS
// ==========================================

const MAP_SIZE = 401;
const OASIS_BASE_DEF = 10;

// Scoped Storage Keys to prevent multi-server bleeding
const STORAGE_KEY = "OH_DB_" + window.location.hostname;
const SCAN_DATA_KEY = "OH_LAST_SCAN_" + window.location.hostname;
const SETTINGS_KEY = "OH_SETTINGS_" + window.location.hostname;
const TROOPS_KEY   = "OH_TROOPS_"   + window.location.hostname;
const SMITHY_KEY   = "OH_SMITHY_"   + window.location.hostname;

// Centralized Regex for performance (Compiled once)
const UNIT_REGEX = /u(\d+)["'].*?class=["']val(?:ue)?\s*["']>(\d+)/g;

const ANIMAL_STATS = {
    31: { name: "Rat",       def: 20,  xp: 1,  res: 160 },
    32: { name: "Spider",    def: 40,  xp: 1,  res: 160 },
    33: { name: "Snake",     def: 60,  xp: 1,  res: 160 },
    34: { name: "Bat",       def: 50,  xp: 1,  res: 160 },
    35: { name: "Wild Boar", def: 33,  xp: 2,  res: 320 },
    36: { name: "Wolf",      def: 70,  xp: 2,  res: 320 },
    37: { name: "Bear",      def: 200, xp: 3,  res: 480 },
    38: { name: "Crocodile", def: 240, xp: 3,  res: 480 },
    39: { name: "Tiger",     def: 250, xp: 3,  res: 480 },
    40: { name: "Elephant",  def: 520, xp: 5,  res: 800 }
};

const TROOP_UNIT_COST = (arr) => arr.reduce((a, b) => a + b, 0);

const TROOP_DATA = {
    1: {
        name: 'Romans',
        units: [
            { id: 'u1',  name: 'Legionnaire',          atk: 40,  spd: 6,  carry: 50,  cost: [120, 100, 150, 30] },
            { id: 'u3',  name: 'Imperian',              atk: 70,  spd: 7,  carry: 50,  cost: [150, 160, 210, 80] },
            { id: 'u5',  name: 'Equites Imperatoris',   atk: 120, spd: 14, carry: 100, cost: [550, 440, 320, 100] },
            { id: 'u6',  name: 'Equites Caesaris',      atk: 180, spd: 10, carry: 70,  cost: [550, 640, 800, 180] },
        ]
    },
    2: {
        name: 'Teutons',
        units: [
            { id: 'u11', name: 'Clubswinger',      atk: 40,  spd: 5,  carry: 60,  cost: [95,  75,  40,  40] },
            { id: 'u13', name: 'Axeman',           atk: 60,  spd: 6,  carry: 50,  cost: [130, 120, 170, 70] },
            { id: 'u15', name: 'Paladin',          atk: 55,  spd: 10, carry: 110, cost: [370, 270, 290, 75] },
            { id: 'u16', name: 'Teutonic Knight',  atk: 150, spd: 9,  carry: 80,  cost: [450, 515, 480, 80] },
        ]
    },
    3: {
        name: 'Gauls',
        units: [
            { id: 'u22', name: 'Swordsman',          atk: 65,  spd: 6,  carry: 45,  cost: [140, 150, 185, 60] },
            { id: 'u24', name: 'Theutates Thunder',  atk: 100, spd: 19, carry: 75,  cost: [350, 450, 230, 60] },
            { id: 'u25', name: 'Druidrider',         atk: 45,  spd: 16, carry: 35,  cost: [360, 330, 280, 120] },
            { id: 'u26', name: 'Haeduan',            atk: 140, spd: 13, carry: 65,  cost: [500, 620, 675, 170] },
        ]
    }
};

// Global State isolated within IIFE
let isScanning = false;
let requestBlueprint = null;
let resultsMap = new Map();
let knownOases = new Set();
let scannedKeys = new Set();
let skippedOases = [];
let failedBlocks = [];

let stats = {
    tilesChecked: 0,
    skippedBlocks: 0,
    ghostBlocks: 0,
    totalExpected: 0,
    validScanned: 0
};

let tickerWorker = null;
let screenLock = null;
let mapState = 'IDLE';

