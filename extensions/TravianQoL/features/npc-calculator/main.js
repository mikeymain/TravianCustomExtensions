/**
 * NPC Calculator - entry point (TravianQoL feature "npc-calculator").
 * Absorbed from the standalone NPC Calculator 3.3.1. Loads caches from
 * chrome.storage.local, cleans stale localStorage keys, then starts all
 * observers. Observers stay until reload once started.
 */
/* global NPC */

(function () {
	"use strict";

	// Stale localStorage keys left by previous versions. Removing them
	// eliminates STO-01 detection (key enumeration) on an already-flagged account.
	const STALE_LS_KEYS = ["_t4vt", "_t4na", "_t4ip", "_t4ap"];

	/** Load tribe id cache from chrome.storage.local into memory. */
	NPC.loadTribeCache = async function () {
		try {
			const res = await chrome.storage.local.get({ _t4vt: null });
			if (res._t4vt) NPC._tribeIdsMemory = res._t4vt;
		} catch {}
	};

	async function init() {
		// Remove stale localStorage keys from previous versions
		for (const key of STALE_LS_KEYS) {
			try { localStorage.removeItem(key); } catch {}
		}

		// The marketplace "Resources Needed" panel was removed (3.2.25): drop its data.
		try {
			chrome.storage.local.remove(["_t4na", "_t4ip"]).catch(() => {});
		} catch {}

		// Load the tribe cache before starting observers
		await NPC.loadTribeCache();

		if (/^\/(dorf1\.php|resources)$/.test(location.pathname)) NPC.detectServerType();
		NPC.NPCObserver.start();
	}

	let started = false;
	window.TravianQoL.register({
		id: "npc-calculator",
		label: "NPC calculator",
		description: "Troops trainable after an NPC trade and hero resource pulls on NPC and training pages. Turning it off takes effect after a reload.",
		init() {
			if (started) return;
			started = true;
			init();
		},
	});

	// Separate toggles for the parts that work outside the troop calculator.
	// Each part reads NPC.enabled, so these take effect without a reload.
	const parts = [
		{
			id: "npc-lock",
			key: "lock",
			label: "NPC value locks",
			description: "Lock buttons next to the NPC dialog inputs; Distribute remaining leaves locked values unchanged.",
			on: () => NPC.NpcLock?.setup(),
			off: () => NPC.NpcLock?.teardown(),
		},
		{
			id: "npc-slider-drag",
			key: "sliderDrag",
			label: "Draggable market sliders",
			description: "Press and drag the marketplace send-resources bars to set an amount.",
		},
		{
			id: "npc-transfer-totals",
			key: "transferTotals",
			label: "Hero transfer totals",
			description: "Needed and Selected totals in the hero resource transfer dialog.",
		},
	];
	for (const part of parts) {
		window.TravianQoL.register({
			id: part.id,
			label: part.label,
			description: part.description,
			init() {
				NPC.enabled[part.key] = true;
				part.on?.();
			},
			destroy() {
				NPC.enabled[part.key] = false;
				part.off?.();
			},
		});
	}
})();
