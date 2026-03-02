/**
 * main.js — Entry point: initialise the panel when on the map page
 */
if (location.pathname.includes('karte.php') || location.pathname.includes('map')) {
    setTimeout(() => {
        createUI();
        // Auto-fetch hero stats on app start/refresh
        if (typeof syncHeroStats === 'function') {
            syncHeroStats();
        }
    }, 800);
}
