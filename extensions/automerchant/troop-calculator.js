/**
 * Travian NPC Resource Helper - Troop Calculator
 */
/* global NPC */

NPC.TroopCalculator = {
	selectedTroop: null,
	troopCount: 0,

	maxBuildable(troop, resources) {
		let max = Infinity;
		for (let i = 0; i < 4; i++) {
			if (troop.cost[i] > 0) {
				max = Math.min(max, Math.floor(resources[i] / troop.cost[i]));
			}
		}
		return max === Infinity ? 0 : max;
	},

	resourcesForTroops(troop, count) {
		return troop.cost.map((c) => c * count);
	},

	getNPCDesiredResources() {
		return NPC.Utils.getDesiredValues();
	},

};
