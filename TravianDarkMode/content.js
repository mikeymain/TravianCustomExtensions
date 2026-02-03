// 1. Define CSS ONLY for the white interface boxes (No body/background overrides)
const cssRules = `
    /* --- UI Box Recoloring (White -> Dark Gray) --- */
    
    /* Target the specific containers that are usually white 'paper' */
    .buildingList, 
    .villageInfobox,
    .stockBar /* Top resource bar */
    {
        background-color: rgba(40, 44, 52, 0.95) !important; /* Dark gray */
        color: #e0e0e0 !important; /* Light text */
    }
		/* Fix table rows/cells */
    #production th, #production .num, #production .res, #troops th, #troops td.un, #troops .num, #movements th {
        color: #ffffff !important;
    }
		/* Fix table rows/cells */
    .allianceBonusOverview {
        color: #333333 !important;
    }
    /* Fix text headers to pop against the dark gray */
    h1, h5, .buildingList, b {
        color: #ffffff !important;
    }
	/* Fix timers */
    .dur_r, .buildDuration {
        color: #cccccc !important;
    }
`;

const styleId = 'travian-night-mode-boxes';

function setNight() {
    // 1. Force the Game's Native Night Mode (For the Sky/Map)
    if (document.body && document.body.getAttribute('data-theme') !== 'night') {
        document.body.setAttribute('data-theme', 'night');
    }

    // 2. Inject our Custom CSS (For the Gray Boxes)
    if (!document.getElementById(styleId)) {
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = cssRules;
        (document.head || document.documentElement).appendChild(style);
    }
}

function setDay() {
    // Revert Game Theme
    if (document.body) {
        document.body.setAttribute('data-theme', 'default');
    }
    // Remove Custom CSS
    const style = document.getElementById(styleId);
    if (style) style.remove();
}

// --- MAIN EXECUTION ---

browser.storage.local.get('nightMode').then((res) => {
    if (res.nightMode) {
        // Apply immediately
        setNight();

        // Watch for the body to ensure we catch the theme attribute
        const observer = new MutationObserver(() => {
            if (document.body) {
                // Keep the native theme set to night
                if (document.body.getAttribute('data-theme') !== 'night') {
                    document.body.setAttribute('data-theme', 'night');
                }
            }
        });
        
        // Start observing
        observer.observe(document.documentElement, { 
            childList: true, 
            subtree: true,
            attributes: true,
            attributeFilter: ['data-theme']
        });
    } else {
        setDay();
    }
});

// Listen for toggle
browser.runtime.onMessage.addListener((request) => {
    if (request.nightMode) {
        setNight();
    } else {
        setDay();
        window.location.reload();
    }
});