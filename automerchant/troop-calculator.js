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
        return troop.cost.map(c => c * count);
    },

    getNPCCurrentResources() {
        const resources = [];
        for (let i = 0; i < 4; i++) {
            const orgEl = document.querySelector(`#org${i}`);
            resources.push(NPC.Utils.parseNumber(orgEl?.textContent));
        }
        return resources;
    },

    getNPCDesiredResources() {
        const resources = [];
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            resources.push(NPC.Utils.parseNumber(input?.value));
        }
        return resources;
    },

    troopsFromDesired(troop) {
        const desired = this.getNPCDesiredResources();
        return this.maxBuildable(troop, desired);
    }
};
