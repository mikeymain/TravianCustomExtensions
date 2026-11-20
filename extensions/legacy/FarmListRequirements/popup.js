// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

const INPUT_IDS = [
	"i-mins",
	"i-secs",
	"server-speed",
	"ts-level",
	"avail-troops",
];

const UNIT_NAMES = {
	1: {
		1: "Legionnaire",
		2: "Praetorian",
		3: "Imperian",
		4: "Eq. Legati",
		5: "Eq. Imperatoris",
		6: "Eq. Caesaris",
		7: "Battering Ram",
		8: "Fire Catapult",
		9: "Senator",
		10: "Settler",
	},
	2: {
		1: "Clubswinger",
		2: "Spearman",
		3: "Axeman",
		4: "Scout",
		5: "Paladin",
		6: "Teutonic Knight",
		7: "Ram",
		8: "Catapult",
		9: "Chief",
		10: "Settler",
	},
	3: {
		1: "Phalanx",
		2: "Swordsman",
		3: "Pathfinder",
		4: "Theutates Th.",
		5: "Druidrider",
		6: "Haeduan",
		7: "Ram",
		8: "Trebuchet",
		9: "Chieftain",
		10: "Settler",
	},
	4: {
		1: "Rat",
		2: "Spider",
		3: "Snake",
		4: "Bat",
		5: "Wild Boar",
		6: "Wolf",
		7: "Bear",
		8: "Crocodile",
		9: "Tiger",
		10: "Elephant",
	},
	5: {
		1: "Pikeman",
		2: "Thorned Warrior",
		3: "Guardsman",
		4: "Birds of Prey",
		5: "Axerider",
		6: "Natarian Knight",
		7: "War Elephant",
		8: "Ballista",
		9: "Natarian Emperor",
		10: "Settler",
	},
	6: {
		1: "Slave Militia",
		2: "Ash Warden",
		3: "Khopesh",
		4: "Sopdu Explorer",
		5: "Anhur Guard",
		6: "Resheph Chariot",
		7: "Ram",
		8: "Stone Catapult",
		9: "Nomarch",
		10: "Settler",
	},
	7: {
		1: "Mercenary",
		2: "Bowman",
		3: "Spotter",
		4: "Steppe Rider",
		5: "Marksman",
		6: "Marauder",
		7: "Ram",
		8: "Catapult",
		9: "Logades",
		10: "Settler",
	},
	8: {
		1: "Hoplite",
		2: "Sentinel",
		3: "Shieldsman",
		4: "Zealot",
		5: "Twinsteel Therion",
		6: "Elpida Rider",
		7: "Ram",
		8: "Catapult",
		9: "Ephor",
		10: "Settler",
	},
	9: {
		1: "Thrall",
		2: "Shield Maiden",
		3: "Berserker",
		4: "Heimdall's Eye",
		5: "Huskarl Rider",
		6: "Valkyrie's Blessing",
		7: "Ram",
		8: "Catapult",
		9: "Jarl",
		10: "Settler",
	},
};

function escapeHtml(str) {
	const div = document.createElement("div");
	div.appendChild(document.createTextNode(str));
	return div.innerHTML;
}

async function getTargetTab() {
	const tabs = await browser.tabs.query({ active: true, currentWindow: true });
	return tabs[0];
}

document.addEventListener("DOMContentLoaded", async () => {
	try {
		const stored = await browser.storage.local.get([
			...INPUT_IDS,
			"villageTroops",
		]);

		INPUT_IDS.forEach((id) => {
			const el = document.getElementById(id);
			if (!el) return;
			if (stored[id] !== undefined) el.value = stored[id];
			const persist = (e) => browser.storage.local.set({ [id]: e.target.value });
			el.addEventListener("input", persist);
			el.addEventListener("change", persist);
		});

		const syncBadge = document.getElementById("sync-status");
		const displayBox = document.getElementById("scanned-troops-display");

		const tab = await getTargetTab();
		let detectedVillage = null;

		if (tab?.url?.includes("travian.com")) {
			const [{ result }] = await browser.scripting.executeScript({
				target: { tabId: tab.id },
				func: () => {
					let name = null;
					const checked =
						document.querySelector(
							'tr.slot input[type="checkbox"][name="selectOne"]:checked',
						) ||
						document.querySelector(".farmListWrapper.expanded") ||
						document.querySelector(".farmListWrapper");

					if (checked) {
						const wrapper = checked.closest(".villageWrapper");
						if (wrapper) {
							const node = wrapper.querySelector(".villageName");
							if (node) name = node.textContent.trim();
						}
					}
					if (!name) {
						const sidebar =
							document.querySelector(
								"#sidebarBoxVillages .listEntry.active .name",
							) || document.querySelector(".villageList .active .name");
						if (sidebar) name = sidebar.textContent.trim();
					}
					return name;
				},
			});
			detectedVillage = result;
		}

		const troopsCache = stored.villageTroops || {};

		if (detectedVillage && troopsCache[detectedVillage]) {
			syncBadge.className = "badge sync-ok";
			syncBadge.textContent = "Cached";

			const troops = troopsCache[detectedVillage];
			const safeName = escapeHtml(detectedVillage);
			let html = `<div class="scan-label">Data for <strong class="scan-village">${safeName}</strong></div><div class="chip-container">`;
			let unitsFound = false;

			for (const [key, amount] of Object.entries(troops)) {
				if (key.includes("-")) {
					const [tId, uId] = key.split("-");
					const name = UNIT_NAMES[tId]?.[uId];
					if (!name) continue;
					html += `<div class="chip"><span>${escapeHtml(name)}</span> <strong>${amount}</strong></div>`;
					unitsFound = true;
				}
			}
			html += "</div>";
			if (!unitsFound) {
				html = '<span class="muted">No eligible combat troops found.</span>';
			}
			displayBox.innerHTML = html;
		} else if (detectedVillage) {
			syncBadge.className = "badge sync-err";
			syncBadge.textContent = "No Data";
			const safeName = escapeHtml(detectedVillage);
			displayBox.innerHTML = `<span class="muted text-warn">No cached data for ${safeName}. Visit the Troops Statistics page to sync.</span>`;
		} else if (tab?.url?.includes("travian.com")) {
			syncBadge.className = "badge sync-err";
			syncBadge.textContent = "No Village";
			displayBox.innerHTML =
				'<span class="muted">Could not detect active village.</span>';
		} else {
			syncBadge.className = "badge sync-err";
			syncBadge.textContent = "Offline";
			displayBox.innerHTML =
				'<span class="muted">Please navigate to Travian.</span>';
		}
	} catch (e) {
		console.error(e);
	}
});

async function loadPageEntries() {
	const serverSpeed =
		parseFloat(document.getElementById("server-speed").value) || 1;
	const tsLevel = parseInt(document.getElementById("ts-level").value) || 0;

	const tab = await getTargetTab();

	if (!tab?.url?.includes("build.php") || !tab?.url?.includes("tt=99")) {
		throw new Error(
			"Please run this on the Rally Point list tab (build.php?gid=16&tt=99).",
		);
	}

	const [{ result }] = await browser.scripting.executeScript({
		target: { tabId: tab.id },
		func: readConvoyData,
		args: [serverSpeed, tsLevel],
	});

	if (result.error) throw new Error(result.error);
	return result;
}

function readConvoyData(serverSpeed, tsLevel) {
	const SPEEDS = {
		1: { 1: 6, 2: 5, 3: 7, 4: 16, 5: 14, 6: 10, 7: 4, 8: 3, 9: 4, 10: 5 },
		2: { 1: 7, 2: 7, 3: 6, 4: 9, 5: 10, 6: 9, 7: 4, 8: 3, 9: 4, 10: 5 },
		3: { 1: 7, 2: 6, 3: 17, 4: 19, 5: 16, 6: 13, 7: 4, 8: 3, 9: 5, 10: 5 },
		4: {
			1: 20, 2: 20, 3: 20, 4: 20, 5: 20,
			6: 20, 7: 20, 8: 20, 9: 20, 10: 20,
		},
		5: { 1: 6, 2: 5, 3: 5, 4: 16, 5: 14, 6: 10, 7: 4, 8: 3, 9: 5, 10: 5 },
		6: { 1: 7, 2: 6, 3: 7, 4: 16, 5: 15, 6: 10, 7: 4, 8: 3, 9: 4, 10: 5 },
		7: { 1: 6, 2: 6, 3: 19, 4: 19, 5: 15, 6: 14, 7: 4, 8: 3, 9: 5, 10: 5 },
		8: { 1: 6, 2: 9, 3: 8, 4: 16, 5: 6, 6: 16, 7: 4, 8: 3, 9: 5, 10: 5 },
		9: { 1: 7, 2: 7, 3: 5, 4: 9, 5: 12, 6: 9, 7: 4, 8: 3, 9: 5, 10: 5 },
	};

	const slots = Array.from(document.querySelectorAll("tr.slot")).filter(
		(row) => {
			const cb = row.querySelector(
				'input[type="checkbox"][name="selectOne"]',
			);
			return cb && !row.classList.contains("disabled");
		},
	);

	if (slots.length === 0) return { error: "No active entries found." };

	const selected = slots.filter(
		(row) =>
			row.querySelector('input[type="checkbox"][name="selectOne"]').checked,
	);
	const rows = selected.length > 0 ? selected : slots;

	const villages = {};
	let skippedUnits = 0;
	const tsBonus = 1 + tsLevel * 0.2;

	rows.forEach((row) => {
		const distEl = row.querySelector(".distance span");
		if (!distEl) return;

		const distance = parseFloat(
			distEl.textContent
				.trim()
				.replace(/[^0-9.,]/g, "")
				.replace(",", "."),
		);

		let convoySize = 0;
		let slowest = 999;
		const unitMap = {};

		row.querySelectorAll(".troops > div > span").forEach((span) => {
			const icon = span.querySelector("i.unit_small");
			const valueEl = span.querySelector(".value");

			if (icon && valueEl) {
				const num = parseInt(valueEl.textContent.replace(/\D/g, ""), 10);
				if (num > 0) {
					const tribeMatch = icon.className.match(/tribe(\d+)/);
					const unitMatch = icon.className.match(/t(\d+)/);
					// Unknown icons are left out (and reported) rather than counted as Legionnaires.
					if (!tribeMatch || !unitMatch) {
						skippedUnits += num;
						return;
					}
					convoySize += num;

					const tId = parseInt(tribeMatch[1], 10);
					const uId = parseInt(unitMatch[1], 10);
					const spd = SPEEDS[tId]?.[uId] ?? 14;
					if (spd < slowest) slowest = spd;

					const key = tId + "-" + uId;
					unitMap[key] = (unitMap[key] || 0) + num;
				}
			}
		});

		if (convoySize === 0 || isNaN(distance)) return;
		if (slowest === 999) slowest = 14;

		const realSpeed = slowest * serverSpeed;
		const wrapper = row.closest(".villageWrapper");
		const vName = wrapper
			? wrapper.querySelector(".villageName").textContent.trim()
			: "Unknown";

		const hours =
			distance <= 20
				? distance / realSpeed
				: 20 / realSpeed + (distance - 20) / (realSpeed * tsBonus);
		const rttSeconds = Math.round(hours * 3600) * 2;

		if (!villages[vName]) {
			villages[vName] = { targets: [], maxRttSeconds: 0, selectedCount: 0 };
		}

		villages[vName].targets.push({
			rtt: rttSeconds,
			units: unitMap,
			totalConvoy: convoySize,
		});
		villages[vName].selectedCount++;
		villages[vName].maxRttSeconds = Math.max(villages[vName].maxRttSeconds, rttSeconds);
	});

	if (Object.keys(villages).length === 0) {
		return { error: "Could not parse entries." };
	}
	return { villages, skippedUnits };
}

// A note above the results when some troop icons weren't recognised.
function skippedUnitsNote(data) {
	return data.skippedUnits > 0
		? `<div class="muted text-warn">${data.skippedUnits} troops with an unrecognised unit icon were left out.</div>`
		: "";
}

function formatTime(seconds) {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = Math.floor(seconds % 60);
	return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

document
	.getElementById("calc-troops-btn")
	.addEventListener("click", async () => {
		try {
			const intervalSeconds =
				parseInt(document.getElementById("i-mins").value || 0) * 60 +
				parseInt(document.getElementById("i-secs").value || 0);
			if (!(intervalSeconds > 0))
				return alert("Please enter a valid interval.");

			const data = await loadPageEntries();
			const container = document.getElementById("village-results-container");
			container.innerHTML = skippedUnitsNote(data);

			for (const [vName, vData] of Object.entries(data.villages)) {
				let totalTroops = 0;
				const unitBreakdown = {};

				vData.targets.forEach((t) => {
					const waves = Math.floor(t.rtt / intervalSeconds) + 1;
					for (const [unitKey, count] of Object.entries(t.units)) {
						const needed = waves * count;
						unitBreakdown[unitKey] =
							(unitBreakdown[unitKey] || 0) + needed;
						totalTroops += needed;
					}
				});

				const breakdownHtml = Object.entries(unitBreakdown)
					.map(([key, amount]) => {
						const [tId, uId] = key.split("-");
						const name = UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
						return `<div class="chip"><span>${escapeHtml(name)}</span> <strong>${amount}</strong></div>`;
					})
					.join("");

				const safeName = escapeHtml(vName);
				container.innerHTML += `
				<div class="res-village">
					<div class="res-header">${safeName} <span class="muted">(${vData.selectedCount} targets)</span></div>
					<div class="chip-container">${breakdownHtml}</div>
					<div class="res-total">Total Needed: <span>${totalTroops}</span></div>
				</div>`;
			}
		} catch (e) {
			alert(e.message);
		}
	});

document
	.getElementById("calc-interval-btn")
	.addEventListener("click", async () => {
		try {
			const fallbackTroops =
				parseInt(document.getElementById("avail-troops").value) || 0;
			const data = await loadPageEntries();
			const stored = await browser.storage.local.get("villageTroops");
			const troopsCache = stored.villageTroops || {};

			const container = document.getElementById("village-results-container");
			container.innerHTML = skippedUnitsNote(data);

			for (const [vName, vData] of Object.entries(data.villages)) {
				const getAvail = (unitKey) => {
					if (
						troopsCache[vName] &&
						typeof troopsCache[vName] === "object" &&
						troopsCache[vName][unitKey] !== undefined
					) {
						return troopsCache[vName][unitKey];
					}
					// The scanner stores only units present, so a scanned village has 0 of the rest.
					if (troopsCache[vName] && typeof troopsCache[vName] === "object") return 0;
					if (typeof troopsCache[vName] === "number") {
						return troopsCache[vName];
					}
					return fallbackTroops;
				};

				const minRequired = {};
				vData.targets.forEach((t) => {
					for (const [unitKey, count] of Object.entries(t.units)) {
						minRequired[unitKey] =
							(minRequired[unitKey] || 0) + count;
					}
				});

				let hasEnough = true;
				let shortUnit = "";
				for (const [unitKey, req] of Object.entries(minRequired)) {
					if (getAvail(unitKey) < req) {
						hasEnough = false;
						const [tId, uId] = unitKey.split("-");
						shortUnit = UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
						break;
					}
				}

				const safeName = escapeHtml(vName);

				if (!hasEnough) {
					container.innerHTML += `
					<div class="res-village">
						<div class="res-header">${safeName}</div>
						<div class="muted text-warn">Need more ${escapeHtml(shortUnit)} just for 1 wave.</div>
					</div>`;
					continue;
				}

				let low = 1;
				let high = Math.ceil(vData.maxRttSeconds) + 1;
				let bestInterval = high;

				while (low <= high) {
					const mid = Math.floor((low + high) / 2);
					let isValid = true;
					const reqForMid = {};

					vData.targets.forEach((t) => {
						const waves = Math.floor(t.rtt / mid) + 1;
						for (const [unitKey, count] of Object.entries(t.units)) {
							reqForMid[unitKey] =
								(reqForMid[unitKey] || 0) + waves * count;
						}
					});

					for (const [unitKey, req] of Object.entries(reqForMid)) {
						if (req > getAvail(unitKey)) {
							isValid = false;
							break;
						}
					}

					if (isValid) {
						bestInterval = mid;
						high = mid - 1;
					} else {
						low = mid + 1;
					}
				}

				let bottleneckName = "Unknown";
				let highestRatio = 0;
				const reqAtBest = {};

				vData.targets.forEach((t) => {
					const waves = Math.floor(t.rtt / bestInterval) + 1;
					for (const [unitKey, count] of Object.entries(t.units)) {
						reqAtBest[unitKey] =
							(reqAtBest[unitKey] || 0) + waves * count;
					}
				});

				for (const [unitKey, req] of Object.entries(reqAtBest)) {
					const avail = getAvail(unitKey);
					if (avail > 0) {
						const ratio = req / avail;
						if (ratio > highestRatio) {
							highestRatio = ratio;
							const [tId, uId] = unitKey.split("-");
							bottleneckName =
								UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
						}
					}
				}

				container.innerHTML += `
				<div class="res-village">
					<div class="res-header">${safeName} <span class="muted">(Multi-Unit Cap)</span></div>
					<div class="optimal-timer">Optimal Timer: <span class="text-success">${formatTime(bestInterval)}</span></div>
					<div class="muted">Bottleneck Unit: <strong class="text-warn">${escapeHtml(bottleneckName)}</strong></div>
				</div>`;
			}
		} catch (e) {
			alert(e.message);
		}
	});
