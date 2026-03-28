/**
 * Travian NPC Resource Helper v3.1 - Entry Point
 * Initializes all modules.
 */
/* global NPC */

(function () {
	"use strict";

	function init() {
		NPC.applyServerType(NPC.detectServerType());
		NPC.HeroPageObserver.init();
		NPC.NPCObserver.start();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", init);
	} else {
		init();
	}

	// Cleanup all observers on page unload
	window.addEventListener("pagehide", () => {
		NPC.NPCObserver.stop();
	});
})();
