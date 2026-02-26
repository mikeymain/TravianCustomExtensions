// 1. Define CSS ONLY for the white interface boxes (No body/background overrides) 
const cssRules = `
    /* --- UI Box Recoloring (White -> Dark Gray) --- */
    
    /* Target the specific containers that are usually white 'paper' */
    .buildingList, 
    .villageInfobox
    {
        background-color: rgba(40, 44, 52, 0.95) !important; /* Dark gray */
        color: #e0e0e0 !important; /* Light text */
    }
		/* --- Fix Village Table Header --- */
    th.villageName {
        color: #333333 !important;
	}
		/* text in dorf1 boxes "gray" */
    #production th, #production .num, #production .res, #troops td.un, #troops .num, .villageInfobox  th, #movements th {
        color: #ebebeb !important;
    }
		/* Fix table rows/cells "black" */
    #titleInHeader h1, .allianceBonusOverview {
        color: #333333 !important;
    }
	/* Fix timers */
    .dur_r, .buildDuration {
        color: #cccccc !important;
    }
	/* Fix timers */
    .mainVillage {
        color: #949494 !important;
	}
	/* fix adventure text */
    .mov .adventure {
        color: #88e9f2 !important;
	}
	/* ---  Fix for Adventure Icon --- */
    img.hero_on_adventure {
        /* invert(1): Flips it back from the dark background (keep this).
           hue-rotate(0deg): Keeps original colors (try changing 0deg to 90deg or 180deg if you want to shift the color).
        */
        filter: invert(1) hue-rotate(0deg) !important;
    }
	/* --- Fix Tooltips --- */
    /* Targets the div by its unique bottom margin */
    .tippy-box {
        color: #777777 !important; 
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