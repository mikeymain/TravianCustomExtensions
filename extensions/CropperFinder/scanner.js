/**
 * scanner.js — Cropper detection, oasis tracking, and bonus calculation.
 * Runs in isolated world.
 */
const CropScanner = (function () {
  const FIELD_TYPES = {
    "9c": "3-3-3-9",
    "15c": "1-1-1-15",
  };

  // Max oases a village can annex in Travian
  const MAX_OASES = 3;
  // Oasis influence range: within 3 tiles in each axis (7x7 grid)
  const OASIS_RANGE = 3;

  // Deduplicate croppers and oases by coordinate key
  const _seenCroppers = new Set();
  const _seenOases = new Set();
  const _croppers = [];
  const _oases = [];

  function _coordKey(x, y) {
    return x + "|" + y;
  }

  // Index croppers by coordinate key for fast status updates
  const _cropperByKey = {};

  /**
   * Add croppers from scan/tile data. Deduplicates by coordinates; for
   * already-known croppers, updates occupied/player status if it changed.
   * @param {Array} items - [{x, y, type, occupied, player}]
   * @returns {number} Number of croppers added or updated
   */
  function addCroppers(items) {
    let changed = 0;
    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      const key = _coordKey(c.x, c.y);
      if (_seenCroppers.has(key)) {
        const existing = _cropperByKey[key];
        if (existing) {
          const player = c.player || null;
          if (existing.occupied !== c.occupied || existing.player !== player) {
            existing.occupied = c.occupied;
            existing.player = player;
            changed++;
          }
        }
        continue;
      }
      _seenCroppers.add(key);
      const cropper = {
        x: c.x,
        y: c.y,
        type: c.type,
        occupied: c.occupied,
        player: c.player || null,
        dist: null,
        bonus: 0,
      };
      _croppers.push(cropper);
      _cropperByKey[key] = cropper;
      changed++;
    }
    return changed;
  }

  /**
   * Add oases from scan/tile data. Deduplicates by coordinates.
   * @param {Array} items - [{x, y, bonus}]
   * @returns {number} Number of new oases added
   */
  function addOases(items) {
    let added = 0;
    for (let i = 0; i < items.length; i++) {
      const o = items[i];
      const key = _coordKey(o.x, o.y);
      if (_seenOases.has(key)) continue;
      _seenOases.add(key);
      _oases.push({ x: o.x, y: o.y, bonus: o.bonus });
      added++;
    }
    return added;
  }

  /**
   * Calculate crop bonus for a cropper based on nearby crop-bonus oases.
   * In Travian, a village can annex up to 3 oases within a 7x7 area (±3 tiles).
   * We pick the 3 highest-bonus oases in range.
   */
  function _calcBonus(cx, cy) {
    const nearby = [];
    const mapSize = 401;
    for (let i = 0; i < _oases.length; i++) {
      const o = _oases[i];
      let dx = Math.abs(o.x - cx);
      let dy = Math.abs(o.y - cy);
      // Account for map wrapping at ±200
      if (dx > mapSize / 2) dx = mapSize - dx;
      if (dy > mapSize / 2) dy = mapSize - dy;
      if (dx <= OASIS_RANGE && dy <= OASIS_RANGE) {
        nearby.push(o.bonus);
      }
    }
    // Sort descending and take top 3
    nearby.sort(function (a, b) {
      return b - a;
    });
    let total = 0;
    for (let i = 0; i < Math.min(nearby.length, MAX_OASES); i++) {
      total += nearby[i];
    }
    return total;
  }

  /**
   * Recalculate crop bonuses for all croppers.
   */
  function recalcBonuses() {
    for (let i = 0; i < _croppers.length; i++) {
      _croppers[i].bonus = _calcBonus(_croppers[i].x, _croppers[i].y);
    }
  }

  /**
   * Get the active village coordinates from the sidebar.
   * @returns {{x: number, y: number}|null}
   */
  function getActiveVillageCoords() {
    const active = document.querySelector(
      "#sidebarBoxVillagelist .listEntry.active, .villageList .listEntry.active",
    );
    if (!active) return null;
    const coordX = active.querySelector(".coordinateX");
    const coordY = active.querySelector(".coordinateY");
    if (!coordX || !coordY) return null;

    const clean = (s) =>
      s.innerText
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
        .replace(/[()]/g, "")
        .replace("−", "-")
        .trim();

    const x = parseInt(clean(coordX), 10);
    const y = parseInt(clean(coordY), 10);
    if (isNaN(x) || isNaN(y)) return null;
    return { x, y };
  }

  /**
   * Calculate Travian distance between two points, accounting for map wrapping.
   */
  function distance(x1, y1, x2, y2) {
    const mapSize = 401;
    let dx = Math.abs(x2 - x1);
    let dy = Math.abs(y2 - y1);
    if (dx > mapSize / 2) dx = mapSize - dx;
    if (dy > mapSize / 2) dy = mapSize - dy;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Recalculate distances from the active village for all croppers.
   */
  function recalcDistances() {
    const origin = getActiveVillageCoords();
    if (!origin) return;
    for (let i = 0; i < _croppers.length; i++) {
      _croppers[i].dist = distance(
        origin.x,
        origin.y,
        _croppers[i].x,
        _croppers[i].y,
      );
    }
  }

  /**
   * Get filtered and sorted croppers.
   * @param {Object} opts - {filter: 'all'|'9c'|'15c', freeOnly: bool, sortBy: 'dist'|'type'|'coords'|'bonus', greyZone: 'all'|'exclude'|'only'}
   * @returns {Array}
   */
  function getCroppers(opts) {
    opts = opts || {};
    const filter = opts.filter || "all";
    const freeOnly = opts.freeOnly || false;
    const sortBy = opts.sortBy || "dist";
    const greyZone = opts.greyZone || "all";
    const minBonus = opts.minBonus || 0;

    let results = _croppers.slice();

    if (filter !== "all") {
      results = results.filter(function (c) {
        return c.type === filter;
      });
    }
    if (freeOnly) {
      results = results.filter(function (c) {
        return !c.occupied;
      });
    }
    if (greyZone !== "all") {
      results = results.filter(function (c) {
        // Grey zone is a circle with radius 22 from center (0,0)
        const inGreyZone = Math.sqrt(c.x * c.x + c.y * c.y) <= 23;
        return greyZone === "exclude" ? !inGreyZone : inGreyZone;
      });
    }
    if (minBonus > 0) {
      results = results.filter(function (c) {
        return c.bonus >= minBonus;
      });
    }

    results.sort(function (a, b) {
      if (sortBy === "bonus") {
        if (a.bonus !== b.bonus) return b.bonus - a.bonus;
        return (a.dist || 0) - (b.dist || 0);
      }
      if (sortBy === "dist") {
        if (a.dist === null && b.dist === null) return 0;
        if (a.dist === null) return 1;
        if (b.dist === null) return -1;
        return a.dist - b.dist;
      }
      if (sortBy === "type") {
        if (a.type === b.type) return (a.dist || 0) - (b.dist || 0);
        return a.type === "15c" ? -1 : 1;
      }
      // coords
      if (a.x !== b.x) return a.x - b.x;
      return a.y - b.y;
    });

    return results;
  }

  function getTotalCount() {
    return _croppers.length;
  }

  function getOases() {
    return _oases.slice();
  }

  function getOasisCount() {
    return _oases.length;
  }

  function getCountByType() {
    let c9 = 0,
      c15 = 0,
      free = 0;
    for (let i = 0; i < _croppers.length; i++) {
      if (_croppers[i].type === "9c") c9++;
      else c15++;
      if (!_croppers[i].occupied) free++;
    }
    return { "9c": c9, "15c": c15, free: free };
  }

  function clear() {
    _seenCroppers.clear();
    _seenOases.clear();
    _croppers.length = 0;
    _oases.length = 0;
    for (const k in _cropperByKey) delete _cropperByKey[k];
  }

  return {
    FIELD_TYPES: FIELD_TYPES,
    addCroppers: addCroppers,
    addOases: addOases,
    getOases: getOases,
    recalcBonuses: recalcBonuses,
    getActiveVillageCoords: getActiveVillageCoords,
    distance: distance,
    recalcDistances: recalcDistances,
    getCroppers: getCroppers,
    getTotalCount: getTotalCount,
    getOasisCount: getOasisCount,
    getCountByType: getCountByType,
    clear: clear,
  };
})();
