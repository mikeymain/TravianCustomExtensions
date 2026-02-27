/**
 * Travian NPC Resource Helper - Tribe Auto-Detection
 * Detects the player's tribe from the page without requiring manual selection.
 *
 * Travian tribe IDs: 1 = Romans, 2 = Teutons, 3 = Gauls
 * @global NPC
 *
 * Detection methods (in priority order):
 * 1. Travian JS globals (Travian.Game.tribe, etc.)
 * 2. Inline script parsing for tribe assignment
 * 3. Unit CSS classes on troop images (u1x = Roman, u2x = Teuton, u3x = Gaul)
 * 4. Profile/sidebar tribe indicator elements
 */

NPC.TribeDetector = {
    _detected: null,
    _TRIBE_MAP: { 1: 'romans', 2: 'teutons', 3: 'gauls' },

    /** Returns the faction key ('romans'|'gauls'|'teutons') or null. */
    detect() {
        if (this._detected) return this._detected;

        const tribeId =
            this._fromGlobals() ||
            this._fromScripts() ||
            this._fromUnitClasses() ||
            this._fromProfileElement();

        if (tribeId && this._TRIBE_MAP[tribeId]) {
            this._detected = this._TRIBE_MAP[tribeId];
            NPC.log.success(`Tribe detected: ${this._detected} (id ${tribeId})`);
            return this._detected;
        }

        NPC.log.warn('Could not auto-detect tribe');
        return null;
    },

    /** Clear cached result (e.g. on page navigation). */
    reset() { this._detected = null; },

    // --- Detection strategies ---

    _fromGlobals() {
        try {
            if (window.Travian?.Game?.tribe) return Number(window.Travian.Game.tribe);
            if (window.Travian?.gameData?.tribe) return Number(window.Travian.gameData.tribe);
            if (window.gameData?.tribe) return Number(window.gameData.tribe);
        } catch (_) {}
        return null;
    },

    _fromScripts() {
        const scripts = document.querySelectorAll('script:not([src])');
        for (const script of scripts) {
            const text = script.textContent;
            // Match patterns like tribe: 1, "tribe":2, tribeId = 3
            const patterns = [
                /["']?tribe["']?\s*[:=]\s*(\d)/,
                /["']?tribeId["']?\s*[:=]\s*(\d)/,
                /playerTribe\s*[:=]\s*(\d)/
            ];
            for (const pattern of patterns) {
                const match = text.match(pattern);
                if (match) {
                    const id = Number(match[1]);
                    if (id >= 1 && id <= 3) return id;
                }
            }
        }
        return null;
    },

    _fromUnitClasses() {
        // Travian unit classes: u11-u10 = Romans, u21-u20 = Teutons, u31-u30 = Gauls
        const unitEls = document.querySelectorAll('[class*=" u1"], [class*=" u2"], [class*=" u3"]');
        const counts = { 1: 0, 2: 0, 3: 0 };

        for (const el of unitEls) {
            const match = el.className.match(/\bu([123])\d\b/);
            if (match) counts[Number(match[1])]++;
        }

        // Return the tribe with most matches (player's own troops dominate their pages)
        let best = null, bestCount = 0;
        for (const [id, count] of Object.entries(counts)) {
            if (count > bestCount) { best = Number(id); bestCount = count; }
        }
        return bestCount > 0 ? best : null;
    },

    _fromProfileElement() {
        // Some Travian versions show tribe in the profile sidebar
        const profileEl = document.querySelector('.playerProfile .tribe, .details .tribe, #profile .tribe');
        if (profileEl) {
            const text = profileEl.textContent.toLowerCase().trim();
            if (text.includes('roman')) return 1;
            if (text.includes('teuton')) return 2;
            if (text.includes('gaul')) return 3;
        }

        // Check the player tribe icon class
        const tribeIcon = document.querySelector('[class*="tribeSmall"]');
        if (tribeIcon) {
            if (tribeIcon.classList.contains('tribeSmall1')) return 1;
            if (tribeIcon.classList.contains('tribeSmall2')) return 2;
            if (tribeIcon.classList.contains('tribeSmall3')) return 3;
        }

        return null;
    }
};
