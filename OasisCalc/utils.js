/**
 * utils.js — Pure utilities: escapeHTML, detectTribe, debug, log, sleep
 */

// Utility: XSS Prevention
const escapeHTML = (str) => {
    return String(str).replace(/[&<>'"]/g,
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag])
    );
};

function detectTribe() {
    // Strategy 1: JS globals
    try {
        const id = Number(
            window.Travian?.Game?.tribe ||
            window.Travian?.gameData?.tribe ||
            window.gameData?.tribe
        );
        if (id >= 1 && id <= 3) return id;
    } catch (_) {}

    // Strategy 2: inline script pattern matching
    const patterns = [
        /["']?tribe["']?\s*[:=]\s*([123])/,
        /["']?tribeId["']?\s*[:=]\s*([123])/,
        /playerTribe\s*[:=]\s*([123])/
    ];
    for (const script of document.querySelectorAll('script:not([src])')) {
        for (const pat of patterns) {
            const m = script.textContent.match(pat);
            if (m) return Number(m[1]);
        }
    }

    // Strategy 3: unit CSS class counting
    const counts = { 1: 0, 2: 0, 3: 0 };
    document.querySelectorAll('[class*="u1"], [class*="u2"], [class*="u3"]').forEach(el => {
        const m = el.className.match(/\bu([123])\d\b/);
        if (m) counts[Number(m[1])]++;
    });
    let best = null, bestCount = 0;
    for (const [id, count] of Object.entries(counts)) {
        if (Number(count) > bestCount) { best = Number(id); bestCount = Number(count); }
    }
    if (best) return best;

    // Strategy 4: profile sidebar
    const profileEl = document.querySelector('.playerProfile .tribe, .details .tribe, #profile .tribe');
    if (profileEl) {
        const t = profileEl.textContent.toLowerCase();
        if (t.includes('roman')) return 1;
        if (t.includes('teuton')) return 2;
        if (t.includes('gaul')) return 3;
    }

    return null;
}

function debug(cat, msg) {
    console.log(`%c[OH-${cat}]`, 'color: #4ade80; font-weight: bold;', msg);
}

function log(msg) {
    const el = document.getElementById('oh-debug-log');
    if (el) el.value = `> ${escapeHTML(msg)}\n` + el.value;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
