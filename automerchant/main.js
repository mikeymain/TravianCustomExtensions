/**
 * Travian NPC Resource Helper v3.0 - Entry Point
 * Initializes all modules.
 */
/* global NPC */

(function () {
    'use strict';

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'p') {
            e.preventDefault();
            if (document.querySelector('#npc-helper-ui')) NPC.UIManager.executePull();
        }
    });

    function init() {
        NPC.log.info('Travian NPC Resource Helper v3.0 initialized');
        NPC.HeroPageObserver.init();
        NPC.NPCObserver.start();
        NPC.MarketObserver.init();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
