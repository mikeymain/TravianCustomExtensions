/**
 * shared.js — Travian Settlement Planner: Shared Constants & Utilities
 *
 * This module is loaded by background.js, content.js, and popup.js.
 * It attaches everything to `globalThis.TSP` so it works in all contexts
 * (background scripts, content scripts, popup) without ES module imports.
 *
 * Architecture note: Firefox MV3 content scripts cannot use ES module imports,
 * so we use a global namespace pattern instead of export/import.
 */

/* eslint-disable no-unused-vars */
"use strict";

globalThis.TSP = (() => {

    // =========================================================================
    //  BROWSER API SHIM
    // =========================================================================

    /** @type {typeof browser | typeof chrome} Cross-browser extension API */
    const api = (typeof browser !== "undefined") ? browser : chrome;

    // =========================================================================
    //  TIME CONSTANTS (avoids magic numbers throughout the codebase)
    // =========================================================================

    const SECS_PER_DAY  = 86400;
    const SECS_PER_HOUR = 3600;
    const SECS_PER_MIN  = 60;

    /** Pre-computed powers of SECS_PER_DAY used in unit conversions */
    const DAY_SQUARED = SECS_PER_DAY * SECS_PER_DAY;            // 86400²
    const DAY_CUBED   = DAY_SQUARED  * SECS_PER_DAY;            // 86400³
    const DAY_FOURTH  = DAY_CUBED    * SECS_PER_DAY;            // 86400⁴

    // =========================================================================
    //  GAME DATA CONSTANTS
    // =========================================================================

    /** CP awarded per celebration completion (base values, multiply by speed) */
    const CEL_CAPS = { small: 500, large: 2000 };

    /**
     * CP thresholds required for each village slot, keyed by server speed.
     * Index = village number (0-based), value = cumulative CP needed.
     */
    const CP_REQUIREMENTS = {
        1:  [0,2000,8000,20000,39000,65000,99000,141000,191000,251000,319000,397000,486000,584000,692000,811000,941000,1082000,1234000,1397000,1572000,1759000,1957000,2168000,2391000,2627000,2874000,3135000,3409000,3695000,3995000,4308000,4634000,4974000,5327000,5695000,6076000,6471000,6881000,7304000,7742000,8195000,8662000,9143000,9640000,10151000,10677000,11219000,11775000,12347000],
        2:  [0,800,3900,10000,19400,32400,49300,70300,95500,125300,159600,198700,242800,291800,346100,405600,470500,540900,616900,698600,786100,879400,978700,1084100,1195600,1313300,1437200,1567600,1704300,1847600,1997400,2153900,2317000,2487000,2663700,2847400,3038000,3235600,3440300,3652100,3871000,4097300,4330800,4571600,4819800,5075500,5338700,5609400,5887700,6173600],
        3:  [0,500,2600,6700,12900,21600,32900,46900,63700,83500,106400,132500,161900,194600,230700,270400,313700,360600,411300,465700,524000,586300,652500,722700,797000,875500,958200,1045000,1136200,1231700,1331600,1435900,1544700,1658000,1775800,1898300,2025300,2157100,2293500,2434700,2580700,2731500,2887200,3047700,3213200,3383700,3559100,3739600,3925100,4115800],
        5:  [0,300,1600,4000,7800,13000,19700,28100,38200,50100,63800,79500,97100,116700,138400,162200,188200,216400,246800,279400,314400,351800,391500,433600,478200,525300,574900,627000,681700,739000,799000,861600,926800,994800,1065500,1139000,1215200,1294200,1376100,1460800,1548400,1638900,1732300,1828600,1927900,2030200,2135500,2243800,2355100,2469500],
        10: [0,200,800,2000,3900,6500,9900,14100,19100,25100,31900,39700,48600,58400,69200,81100,94100,108200,123400,139700,157200,175900,195700,216800,239100,262700,287400,313500,340900,369500,399500,430800,463400,497400,532700,569500,607600,647100,688100,730400,774200,819500,866200,914300,96400,101510,106770,112190,117750,123470]
    };

    /** Small celebration duration in seconds at x1 speed, indexed by Town Hall level (1–20) */
    const SMALL_CEL_SECS = [
        0,      // Lvl 0 (placeholder)
        86400,  // Lvl 1:  24:00:00
        83290,  // Lvl 2:  23:08:10
        80291,  // Lvl 3:  22:18:11
        77401,  // Lvl 4:  21:30:01
        74614,  // Lvl 5:  20:43:34
        71928,  // Lvl 6:  19:58:48
        69339,  // Lvl 7:  19:15:39
        66843,  // Lvl 8:  18:34:03
        64436,  // Lvl 9:  17:53:56
        62117,  // Lvl 10: 17:15:17
        59880,  // Lvl 11: 16:38:00
        57725,  // Lvl 12: 16:02:05
        55647,  // Lvl 13: 15:27:27
        53643,  // Lvl 14: 14:54:03
        51712,  // Lvl 15: 14:21:52
        49850,  // Lvl 16: 13:50:50
        48056,  // Lvl 17: 13:20:56
        46326,  // Lvl 18: 12:52:06
        44658,  // Lvl 19: 12:24:18
        43050   // Lvl 20: 11:57:30
    ];

    /** Large celebration duration in seconds at x1 speed (available from TH level 10+) */
    const LARGE_CEL_SECS = [
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // Levels 0–9: not available
        155291, // Lvl 10: 43:08:11
        149701, // Lvl 11: 41:35:01
        144312, // Lvl 12: 40:05:12
        139116, // Lvl 13: 38:38:36
        134108, // Lvl 14: 37:15:08
        129280, // Lvl 15: 35:54:40
        124626, // Lvl 16: 34:37:06
        120140, // Lvl 17: 33:22:20
        115815, // Lvl 18: 32:10:15
        111645, // Lvl 19: 31:00:45
        107626  // Lvl 20: 29:53:46
    ];

    // =========================================================================
    //  NUMBER PARSING
    // =========================================================================

    /**
     * Parse Travian's formatted numbers (supports "1.2k", "3,500", "1.5M", etc.)
     * Strips invisible Unicode characters and handles locale-specific separators.
     *
     * @param {string} str - Raw text from the Travian DOM
     * @returns {number} Parsed integer value, or 0 on failure
     */
    function parseGameNumber(str) {
        if (!str) return 0;

        // Strip zero-width / bidirectional Unicode chars
        str = str.replace(/[\u200B-\u200D\uFEFF\u202A-\u202E]/g, "").trim();
        const lower = str.toLowerCase();
        const hasK = lower.includes("k");
        const hasM = lower.includes("m");
        let clean = lower.replace(/[^0-9,.\-]/g, "");

        if (hasK || hasM) {
            // Abbreviated: treat comma as decimal separator (European locale)
            clean = clean.replace(",", ".");
            let val = parseFloat(clean) || 0;
            if (hasK) val *= 1_000;
            if (hasM) val *= 1_000_000;
            return Math.round(val);
        }

        // Full number: strip all separators
        clean = clean.replace(/[.,]/g, "");
        return parseInt(clean, 10) || 0;
    }

    // =========================================================================
    //  HTML / JSON EXTRACTION
    // =========================================================================

    /**
     * Extract the `progression.perDay` array from Travian's embedded JSON.
     * This array contains historical daily CP production data points.
     *
     * @param {string} html - Full page HTML
     * @returns {Array|null} Array of {day, culture_points} objects, or null
     */
    function extractProgression(html) {
        const keyPattern = /"progression"\s*:\s*\{\s*"perDay"\s*:\s*/;
        const match = html.match(keyPattern);
        if (!match) return null;

        const startIdx = match.index + match[0].length;
        let balance = 0;
        let endIdx = startIdx;
        let foundStart = false;

        for (let i = startIdx; i < html.length; i++) {
            if (html[i] === "[") { balance++; foundStart = true; }
            else if (html[i] === "]") {
                balance--;
                if (foundStart && balance === 0) { endIdx = i + 1; break; }
            }
        }

        if (!foundStart || endIdx === startIdx) return null;
        try { return JSON.parse(html.substring(startIdx, endIdx)); }
        catch { return null; }
    }

    // =========================================================================
    //  TREND ANALYSIS (Growth / Jerk / Snap Regression)
    // =========================================================================

    /**
     * Fit a linear regression to (x, y) data pairs.
     *
     * @param {Array<{x: number, y: number}>} points - Data pairs
     * @returns {number} Slope of the best-fit line
     */
    function linearSlope(points) {
        const n = points.length;
        let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
        for (const { x, y } of points) {
            sumX  += x;
            sumY  += y;
            sumXY += x * y;
            sumXX += x * x;
        }
        const denom = n * sumXX - sumX * sumX;
        return denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
    }

    /**
     * Compute finite differences from sequential data points.
     * Given [(day₀,val₀), (day₁,val₁), ...], returns midpoint derivatives.
     *
     * @param {Array<{x: number, y: number}>} points
     * @returns {Array<{x: number, y: number}>} First differences
     */
    function finiteDifferences(points) {
        const diffs = [];
        for (let i = 1; i < points.length; i++) {
            const dx = points[i].x - points[i - 1].x;
            if (dx === 0) continue;
            diffs.push({
                x: (points[i - 1].x + points[i].x) / 2,
                y: (points[i].y - points[i - 1].y) / dx
            });
        }
        return diffs;
    }

    /**
     * Compute acceleration (growth), jerk, and snap from a window of daily CP data.
     *
     * Uses successive finite differences + linear regression:
     *   velocity → acceleration (growth)
     *   acceleration → jerk
     *   jerk → snap
     *
     * @param {Array<{day: number, culture_points: number}>} slice - CP per day data
     * @returns {{growth: number, jerk: number, snap: number}}
     */
    function computeRegression(slice) {
        // Convert to uniform {x, y} format
        const velocities = slice.map(p => ({ x: p.day, y: p.culture_points }));
        const growth = linearSlope(velocities); // Acceleration

        const accels = finiteDifferences(velocities);
        const jerk = accels.length >= 2 ? linearSlope(accels) : 0;

        const jerks = finiteDifferences(accels);
        const snap = jerks.length >= 2 ? linearSlope(jerks) : 0;

        return { growth, jerk, snap };
    }

    /**
     * Select the best regression window and return trend parameters.
     *
     * Tries progressively larger windows (5→28 days) and picks the first
     * where growth and jerk are both non-negative (stable signal).
     * Negative growth is clamped to 0; negative jerk/snap are allowed
     * as they represent decelerating trends.
     *
     * @param {Array} progData - Raw progression array from Travian
     * @returns {{growth: string, jerk: string, snap: string}} Stringified values
     */
    function calculateTrends(progData) {
        const EMPTY = { growth: "0", jerk: "0", snap: "0" };
        if (!Array.isArray(progData) || progData.length < 4) return EMPTY;

        const WINDOWS = [5, 7, 10, 14, 21, 28];
        let best = { growth: 0, jerk: 0, snap: 0 };

        for (const w of WINDOWS) {
            if (progData.length < w) break;
            best = computeRegression(progData.slice(-w));
            // Use first stable window (positive growth + jerk)
            if (best.growth >= 0 && best.jerk >= 0) break;
        }

        // Clamp negative growth (can't lose CP production)
        if (best.growth < 0) best.growth = 0;

        return {
            growth: best.growth.toFixed(2),
            jerk:   best.jerk.toFixed(2),
            snap:   best.snap.toFixed(4)
        };
    }

    // =========================================================================
    //  PHYSICS / TAYLOR SERIES UTILITIES
    // =========================================================================

    /**
     * Convert daily-rate trend parameters to per-second units.
     *
     * The graph data from Travian uses CP/day, CP/day², CP/day³, CP/day⁴.
     * Our simulation ticks in seconds, so we convert here.
     *
     * @param {number} dailyCp   - CP production per day (velocity)
     * @param {number} growth    - CP/day² (acceleration)
     * @param {number} jerk      - CP/day³
     * @param {number} snap      - CP/day⁴
     * @returns {{v: number, a: number, j: number, s: number}} Per-second rates
     */
    function toPerSecond(dailyCp, growth, jerk, snap) {
        return {
            v: dailyCp / SECS_PER_DAY,
            a: growth  / DAY_SQUARED,
            j: jerk    / DAY_CUBED,
            s: snap    / DAY_FOURTH
        };
    }

    /**
     * 4th-order Taylor series: evaluate CP gained over `dt` seconds.
     *
     *   f(t) = v·t + ½·a·t² + ⅙·j·t³ + ¹⁄₂₄·s·t⁴
     *
     * @param {{v:number, a:number, j:number, s:number}} rates - Per-second rates
     * @param {number} dt - Elapsed seconds
     * @returns {number} CP gained
     */
    function taylorCP(rates, dt) {
        const dt2 = dt * dt;
        const dt3 = dt2 * dt;
        const dt4 = dt3 * dt;
        return (rates.v * dt)
             + (0.5 * rates.a * dt2)
             + ((1 / 6) * rates.j * dt3)
             + ((1 / 24) * rates.s * dt4);
    }

    /**
     * Newton-Raphson solver: find time `t` when cumulative CP reaches `distance`.
     *
     * Solves:  v·t + ½·a·t² + ⅙·j·t³ + ¹⁄₂₄·s·t⁴ = distance
     *
     * Falls back to quadratic/linear closed-form for simpler cases.
     *
     * @param {number} distance - CP still needed
     * @param {number} vel      - Current velocity (CP/sec)
     * @param {number} acc      - Current acceleration
     * @param {number} jrk      - Current jerk
     * @param {number} snp      - Current snap
     * @returns {number} Seconds until target reached (99999999 if unsolvable)
     */
    function solveTime(distance, vel, acc, jrk, snp) {
        const UNREACHABLE = 99_999_999;

        // Fast path: constant or linear velocity
        if (Math.abs(snp) < 1e-18 && Math.abs(jrk) < 1e-15) {
            if (Math.abs(acc) < 1e-9) {
                return vel <= 0 ? UNREACHABLE : distance / vel;
            }
            const discriminant = vel * vel + 2 * acc * distance;
            return discriminant < 0 ? UNREACHABLE : (-vel + Math.sqrt(discriminant)) / acc;
        }

        // Newton-Raphson for higher-order polynomials
        let t = vel > 0 ? distance / vel : 10_000;

        for (let i = 0; i < 20; i++) {
            const t2 = t * t;
            const t3 = t2 * t;

            const ft     = (snp / 24) * t3 * t + (jrk / 6) * t3 + (acc / 2) * t2 + vel * t - distance;
            const fPrime = (snp / 6)  * t3     + (jrk / 2) * t2 + acc * t + vel;

            if (Math.abs(fPrime) < 1e-9) break;

            const nextT = t - ft / fPrime;
            if (Math.abs(nextT - t) < 1) return nextT;
            t = nextT;
        }

        return t < 0 ? UNREACHABLE : t;
    }

    // =========================================================================
    //  FORMATTING HELPERS
    // =========================================================================

    /**
     * Format seconds into "Xd Yh Zm" display string.
     * @param {number} totalSeconds
     * @returns {string}
     */
    function formatDuration(totalSeconds) {
        const d = Math.floor(totalSeconds / SECS_PER_DAY);
        const h = Math.floor((totalSeconds % SECS_PER_DAY) / SECS_PER_HOUR);
        const m = Math.floor((totalSeconds % SECS_PER_HOUR) / SECS_PER_MIN);
        return `${d}d ${h}h ${m}m`;
    }

    /**
     * Format seconds into "HH:MM:SS" for clipboard copy.
     * @param {number} totalSeconds
     * @returns {string}
     */
    function formatHMS(totalSeconds) {
        const h = Math.floor(totalSeconds / SECS_PER_HOUR).toString().padStart(2, "0");
        const m = Math.floor((totalSeconds % SECS_PER_HOUR) / SECS_PER_MIN).toString().padStart(2, "0");
        const s = (totalSeconds % SECS_PER_MIN).toString().padStart(2, "0");
        return `${h}:${m}:${s}`;
    }

    /**
     * Get the celebration duration in seconds for a given TH level, type, and speed.
     * @param {"small"|"large"} type
     * @param {number} thLevel - Town Hall level (1–20)
     * @param {number} speed   - Server speed multiplier
     * @returns {number} Duration in seconds
     */
    function getCelebrationDuration(type, thLevel, speed) {
        const table = type === "large" ? LARGE_CEL_SECS : SMALL_CEL_SECS;
        const fallback = type === "large" ? 259200 : SECS_PER_DAY;
        return (table[thLevel] || fallback) / speed;
    }

    /**
     * Build the storage key for a given server URL.
     * @param {string} serverUrl - Server origin (e.g., "https://ts1.travian.com")
     * @returns {string}
     */
    function storageKey(serverUrl) {
        return `tsp_data_${serverUrl}`;
    }

    /**
     * Build the per-server target CP storage key.
     * @param {string} serverUrl - Server origin
     * @returns {string}
     */
    function targetCpKey(serverUrl) {
        return `tsp_target_cp_${serverUrl}`;
    }

    // =========================================================================
    //  PUBLIC API
    // =========================================================================

    return {
        // Browser API
        api,

        // Time constants
        SECS_PER_DAY,
        SECS_PER_HOUR,
        SECS_PER_MIN,
        DAY_SQUARED,
        DAY_CUBED,
        DAY_FOURTH,

        // Game data
        CEL_CAPS,
        CP_REQUIREMENTS,
        SMALL_CEL_SECS,
        LARGE_CEL_SECS,

        // Parsing
        parseGameNumber,
        extractProgression,

        // Trend analysis
        computeRegression,
        calculateTrends,

        // Physics
        toPerSecond,
        taylorCP,
        solveTime,

        // Formatting
        formatDuration,
        formatHMS,
        getCelebrationDuration,

        // Storage
        storageKey,
        targetCpKey,
    };
})();
