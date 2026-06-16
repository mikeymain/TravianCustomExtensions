/**
 * Travian NPC Resource Helper - Troop Calculator
 */
/* global NPC */

NPC.TroopCalculator = {
	selectedTroop: null,

	resourcesForTroops(troop, count) {
		return troop.cost.map((c) => c * count);
	},
};
