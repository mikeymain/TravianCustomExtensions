/**
 * Travian NPC Resource Helper - Resource Parser
 */
/* global NPC */

NPC.ResourceParser = {
	getVillageStock() {
		return [1, 2, 3, 4].map((number) =>
			NPC.Utils.parseNumber(document.querySelector("#l" + number)?.textContent),
		);
	},

	getRaidIncomePerHour() {
		try {
			const stored = JSON.parse(localStorage.getItem(NPC.STORAGE_KEYS.RAID_INCOME));
			const perHour = Number(stored?.perHour);
			return perHour > 0 ? perHour : null;
		} catch (_) {
			return null;
		}
	},

	formatRaidEstimate(cost, stock = this.getVillageStock()) {
		const perHour = this.getRaidIncomePerHour();
		if (!perHour) return "Rank Tracker needs more raid history";
		const deficit = Math.max(
			0,
			cost.reduce((sum, value) => sum + value, 0) - stock.reduce((sum, value) => sum + value, 0),
		);
		if (deficit === 0) return "Enough resources now";
		const minutes = Math.ceil((deficit / perHour) * 60);
		const hours = Math.floor(minutes / 60);
		return `Raid average ${NPC.Utils.formatNumber(Math.round(perHour))}/h · enough in ${hours ? hours + "h " : ""}${minutes % 60}m`;
	},

	parseNPCDialog() {
		const data = { current: {}, desired: {}, diffs: {}, needed: {}, total: 0, remain: 0 };

		for (let i = 0; i < 4; i++) {
			const orgEl = document.querySelector(`#org${i}`);
			data.current[i] = NPC.Utils.parseNumber(orgEl?.textContent);

			const desiredInput = document.querySelector(`input[name="desired${i}"]`);
			data.desired[i] = NPC.Utils.parseNumber(desiredInput?.value);

			const diffEl = document.querySelector(`#diff${i}`);
			const diffText = diffEl?.textContent?.trim() || "0";
			data.diffs[i] = diffText;

			if (diffText.startsWith("+")) {
				data.needed[i] =
					parseInt(diffText.substring(1).replace(/\D/g, ""), 10) || 0;
			} else {
				data.needed[i] = 0;
			}

			data.total += data.current[i];
		}

		data.remain = NPC.Utils.parseNumber(
			document.querySelector("#remain")?.textContent,
		);

		return data;
	},
};
