/**
 * rally-prefill.js — Pre-fills the Rally Point "Send troops" form.
 * Coordinates and attack type come from the targetMapId URL param.
 * This script handles troop counts and the hero unit (t11).
 */
(function () {
    const params = new URLSearchParams(location.search);
    if (params.get('gid') !== '16' || params.get('tt') !== '2') return;

    const KEY = 'OH_RALLY_PREFILL_' + location.hostname;
    let data;
    try {
        data = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch (e) { return; }

    if (!data) return;

    if (Date.now() - data.ts > 15000) {
        localStorage.removeItem(KEY);
        return;
    }
    localStorage.removeItem(KEY);

    function fire(el) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function prefill() {
        // Fill troop slots — { "4": 50, "6": 10, ... }
        if (data.troops) {
            let lastFilled = null;
            Object.entries(data.troops).forEach(([slot, count]) => {
                const input = document.querySelector(`input[name="troop[t${slot}]"]`);
                if (input && !input.disabled) {
                    input.value = count;
                    fire(input);
                    lastFilled = input;
                }
            });
            if (lastFilled) lastFilled.focus();
        }

        // Fill hero (Travian uses troop[t11] for the hero unit)
        if (data.hero) {
            const heroInput = document.querySelector('input[name="troop[t11]"]');
            if (heroInput && !heroInput.disabled) {
                heroInput.value = 1;
                fire(heroInput);
                heroInput.focus();
            }
        }
    }

    // Wait for Travian.Game.RallyPoint.initialize() to finish
    setTimeout(prefill, 300);
})();
