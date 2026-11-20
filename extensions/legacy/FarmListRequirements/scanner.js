// Passively reads troop data from the already-loaded Troops Statistics page
(function () {
	// Chrome/Firefox cross-browser shim
	const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

	if (!window.location.href.includes("/village/statistics/troops")) return;

	browser.storage.local.get("villageTroops").then((data) => {
		const cache = data.villageTroops || {};
		let updated = false;

		function toUnitKey(raw) {
			if (raw < 1 || raw > 90) return null;
			const tribe = Math.ceil(raw / 10);
			const unit = ((raw - 1) % 10) + 1;
			return `${tribe}-${unit}`;
		}

		const headers = document.querySelectorAll("thead .unit img");
		const colMap = [];

		headers.forEach((img, index) => {
			const match = img.className.match(/u(\d+)/);
			if (match) {
				const key = toUnitKey(parseInt(match[1], 10));
				if (key) colMap[index] = key;
			}
		});

		const rows = document.querySelectorAll("tbody tr");
		rows.forEach((row) => {
			const nameNode = row.querySelector("td.villageName");
			if (!nameNode) return;

			const vName = nameNode.textContent.trim();
			cache[vName] = {};
			// Save even when every count is 0, so troops that are gone don't stay
			// cached — but only if the unit columns were recognised.
			if (colMap.length > 0) updated = true;

			const cells = row.querySelectorAll("td:not(.villageName)");
			cells.forEach((cell, index) => {
				if (!colMap[index]) return;
				const num = parseInt(cell.textContent.replace(/\D/g, ""), 10);
				if (!isNaN(num) && num > 0) {
					cache[vName][colMap[index]] = num;
					updated = true;
				}
			});
		});

		if (updated) {
			browser.storage.local.set({ villageTroops: cache });
		}
	});
})();
