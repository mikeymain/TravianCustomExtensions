// content.js

// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

// ==========================================
// CONSTANTS
// ==========================================
const STORAGE_PREFIX = "tlw";
const DEFAULT_OFFSETS = { x: 0, y: 0 };
const UNICODE_BIDI_MARKS = /[\u202a\u202b\u202c\u200e\u200f\u202d\u202e]/g;

const TROOP_DATA = {
	Teutons: [
		{ name: "Clubswinger", cap: 60 },
		{ name: "Axeman", cap: 50 },
		{ name: "Paladin", cap: 110 },
		{ name: "Teutonic Knight", cap: 80 },
	],
	Romans: [
		{ name: "Legionnaire", cap: 50 },
		{ name: "Praetorian", cap: 20 },
		{ name: "Imperian", cap: 50 },
		{ name: "Equites Imperatoris", cap: 100 },
		{ name: "Equites Caesaris", cap: 70 },
	],
	Gauls: [
		{ name: "Phalanx", cap: 35 },
		{ name: "Swordsman", cap: 45 },
		{ name: "Theutates Thunder", cap: 75 },
		{ name: "Druiderider", cap: 35 },
		{ name: "Haeduan", cap: 65 },
	],
	Egyptians: [
		{ name: "Slave Militia", cap: 60 },
		{ name: "Ash Warden", cap: 50 },
		{ name: "Khopesh", cap: 50 },
		{ name: "Sopdu Explorer", cap: 75 },
		{ name: "Anhur Guard", cap: 50 },
		{ name: "Resheph Chariot", cap: 70 },
	],
	Huns: [
		{ name: "Mercenary", cap: 50 },
		{ name: "Bowman", cap: 30 },
		{ name: "Steppe Rider", cap: 75 },
		{ name: "Marksman", cap: 45 },
		{ name: "Marauder", cap: 100 },
	],
	Spartans: [
		{ name: "Hoplite", cap: 50 },
		{ name: "Sentinel", cap: 40 },
		{ name: "Shieldsman", cap: 50 },
		{ name: "Elpida Rider", cap: 60 },
		{ name: "Twin Euphy", cap: 80 },
	],
};

// ==========================================
// STATE MANAGEMENT
// ==========================================
const state = {
	serverID: window.location.hostname,
	autoUnitName: null,
	autoUnitCap: 0,
	isAutoEnabled: true,
	isDebugEnabled: false,
	currentTribe: "Teutons",
	offsetX: DEFAULT_OFFSETS.x,
	offsetY: DEFAULT_OFFSETS.y,
};

// ==========================================
// STORAGE UTILITIES
// ==========================================
const storage = {
	getKey(name) {
		return `${STORAGE_PREFIX}_${name}_${state.serverID}`;
	},

	async get(keys) {
		const storageKeys = keys.map((k) => this.getKey(k));
		const result = await browser.storage.local.get(storageKeys);
		// Map back to simple keys
		const mapped = {};
		keys.forEach((key, i) => {
			mapped[key] = result[storageKeys[i]];
		});
		return mapped;
	},

	async set(data) {
		const storageData = {};
		Object.entries(data).forEach(([key, value]) => {
			storageData[this.getKey(key)] = value;
		});
		await browser.storage.local.set(storageData);
	},
};

// ==========================================
// LOGGING
// ==========================================
function log(msg, ...args) {
	if (state.isDebugEnabled) {
		console.log(`[TLW Debug] ${msg}`, ...args);
	}
}

// ==========================================
// TROOP UTILITIES
// ==========================================
function findUnitByName(unitName) {
	for (const tribe of Object.values(TROOP_DATA)) {
		const unit = tribe.find((u) => u.name === unitName);
		if (unit) return unit;
	}
	return null;
}

function calculateUnitsNeeded(resources, carryCapacity) {
	return Math.ceil(resources / carryCapacity);
}

// ==========================================
// TEXT PARSING
// ==========================================
function parseResourceText(text) {
	if (text.includes("/")) return 0;

	const clean = text.replace(/[,.]/g, "").trim();
	const numbers = clean
		.split(/[\s|]+/)
		.map((num) => parseInt(num, 10))
		.filter((n) => !isNaN(n));

	return numbers.length > 0 ? numbers[numbers.length - 1] : 0;
}

function extractNumberFromElement(element) {
	const text = element?.textContent?.replace(/[^\d]/g, "") ?? "";
	return text ? parseInt(text, 10) : 0;
}

function cleanUnicodeBidiMarks(text) {
	return text.replace(UNICODE_BIDI_MARKS, "").trim();
}

// ==========================================
// INITIALIZATION
// ==========================================
async function init() {
	try {
		const saved = await storage.get([
			"auto_unit",
			"auto_enabled",
			"tribe",
			"debug",
			"offset_x",
			"offset_y",
		]);

		state.isDebugEnabled = saved.debug || false;
		state.isAutoEnabled = saved.auto_enabled ?? true;
		state.offsetX = saved.offset_x || DEFAULT_OFFSETS.x;
		state.offsetY = saved.offset_y || DEFAULT_OFFSETS.y;

		if (saved.tribe && TROOP_DATA[saved.tribe]) {
			state.currentTribe = saved.tribe;
		}

		if (saved.auto_unit) {
			const unit = findUnitByName(saved.auto_unit);
			if (unit) {
				state.autoUnitName = unit.name;
				state.autoUnitCap = unit.cap;
			}
		}

		log("Initialized on", state.serverID);
		scanReportPage();
		initTippyObserver();
	} catch (error) {
		console.error("[TLW] Initialization failed:", error);
	}
}

function isReportPage() {
	return window.location.href.includes("/report");
}

function scanReportPage() {
	if (!isReportPage()) return;

	sumOasisResources();

	if (state.isAutoEnabled && state.autoUnitCap > 0) {
		scanForReports();
	}
}

// ==========================================
// PAGE OBSERVERS
// ==========================================
const reportObserver = new MutationObserver(() => {
	scanReportPage();
});
reportObserver.observe(document.body, { childList: true, subtree: true });

browser.runtime.onMessage.addListener((msg) => {
	if (msg.type === "OPEN_CALCULATOR") {
		createOverlay(msg.selection);
	}
});

// ==========================================
// OASIS RESOURCE CALCULATIONS
// ==========================================
function sumOasisResources() {
	const wrappers = document.querySelectorAll(".inlineIconList.resourceWrapper");
	if (wrappers.length === 0 || wrappers[0]?.dataset.tlwOasisSummed) return;

	const grandTotal = calculateTotalResources(wrappers);
	if (grandTotal <= 0) return;

	displayOasisTotal(wrappers[wrappers.length - 1], grandTotal);
	addNetResourcesRow(grandTotal);

	log("Oasis total:", grandTotal);
}

function calculateTotalResources(wrappers) {
	let total = 0;

	wrappers.forEach((wrapper) => {
		wrapper.dataset.tlwOasisSummed = "true";
		const containers = wrapper.querySelectorAll(".inlineIcon.resources");

		containers.forEach((container) => {
			total += extractNumberFromElement(container.querySelector(".value"));
		});
	});

	return total;
}

function displayOasisTotal(lastWrapper, total) {
	const totalEl = document.createElement("span");
	totalEl.className = "tlw-oasis-sum";
	totalEl.innerHTML = `<i class="resources_small"></i> ${total.toLocaleString()}`;
	lastWrapper.after(totalEl);
}

function addNetResourcesRow(grandTotal) {
	const statsTable = document.querySelector("table.combatStatistic tbody");
	if (!statsTable || statsTable.querySelector(".tlw-net-row")) return;

	const { attackerLost, defenderLost } = extractCombatLosses(statsTable);
	const net = grandTotal - attackerLost;

	const netRow = document.createElement("tr");
	netRow.className = "tlw-net-row";
	netRow.innerHTML = `
		<th>Net resources</th>
		<td><div class="inlineIcon" title=""><i class="resources_medium"></i><span class="value">${net.toLocaleString()}</span></div></td>
		<td><div class="inlineIcon" title=""><i class="resources_medium"></i><span class="value">${defenderLost.toLocaleString()}</span></div></td>`;
	statsTable.appendChild(netRow);
}

function extractCombatLosses(statsTable) {
	const rows = statsTable.querySelectorAll("tr");
	let attackerLost = 0;
	let defenderLost = 0;

	for (const row of rows) {
		const th = row.querySelector("th");
		if (th?.textContent.trim() === "Resources lost") {
			const cells = row.querySelectorAll("td");
			attackerLost = extractNumberFromElement(
				cells[0]?.querySelector(".value"),
			);
			defenderLost = extractNumberFromElement(
				cells[1]?.querySelector(".value"),
			);
			break;
		}
	}

	return { attackerLost, defenderLost };
}

// ==========================================
// REPORT BADGE INJECTION
// ==========================================
function scanForReports() {
	const carryIcons = document.querySelectorAll(".carry");

	carryIcons.forEach((icon) => {
		if (icon.dataset.tlwProcessed) return;

		const { resourceVal, targetSpan } = extractResourceValue(icon);

		if (resourceVal > 0) {
			log("Injecting badge for value:", resourceVal);
			const anchor = targetSpan || icon;
			injectBadge(anchor, resourceVal, icon);
		}
	});
}

function extractResourceValue(icon) {
	const sibling = icon.nextElementSibling;
	let resourceVal = 0;
	let targetSpan = null;
	let textToParse = "";

	if (sibling?.classList.contains("value")) {
		targetSpan = sibling;
		textToParse = sibling.innerText;
	} else {
		textToParse = icon.parentElement?.innerText ?? "";
	}

	if (!textToParse.includes("/")) {
		const clean = textToParse.replace(/\D/g, "");
		if (clean) {
			resourceVal = parseInt(clean, 10);
		}
	}

	return { resourceVal, targetSpan };
}

function injectBadge(anchorElement, totalResources, iconRef) {
	const count = calculateUnitsNeeded(totalResources, state.autoUnitCap);

	const badge = document.createElement("span");
	badge.className = "tlw-auto-badge";
	badge.innerHTML = `<span class="tlw-badge-count">${count}</span><span class="tlw-badge-unit">${state.autoUnitName}</span>`;
	badge.style.transform = `translate(${state.offsetX}px, ${-(state.offsetY + 1)}px)`;

	// Append inside value span, or after icon
	if (
		anchorElement.tagName === "SPAN" &&
		anchorElement.classList.contains("value")
	) {
		anchorElement.appendChild(badge);
	} else {
		anchorElement.after(badge);
	}

	if (iconRef) {
		iconRef.dataset.tlwProcessed = "true";
	}
}

// ==========================================
// BADGE MANAGEMENT
// ==========================================
function updateBadgesPosition() {
	document.querySelectorAll(".tlw-auto-badge").forEach((badge) => {
		badge.style.transform = `translate(${state.offsetX}px, ${-(state.offsetY + 1)}px)`;
	});
}

function refreshAllBadges() {
	// Remove all injected elements
	const selectors = [
		".tlw-auto-badge",
		".tlw-oasis-sum",
		".tlw-net-row",
		".tlw-tip-line",
	];

	selectors.forEach((selector) => {
		document.querySelectorAll(selector).forEach((el) => el.remove());
	});

	// Reset processed flags
	document
		.querySelectorAll(".carry[data-tlw-processed]")
		.forEach((el) => delete el.dataset.tlwProcessed);
	document
		.querySelectorAll("[data-tlw-oasis-summed]")
		.forEach((el) => delete el.dataset.tlwOasisSummed);

	if (state.isAutoEnabled && state.autoUnitCap > 0) {
		scanForReports();
	}
}

// ==========================================
// DRAG FUNCTIONALITY
// ==========================================
function makeDraggable(element, handle) {
	let isDragging = false;
	let startPos = { x: 0, y: 0 };
	let initialPos = { left: 0, top: 0 };

	const onMouseDown = (e) => {
		e.preventDefault();
		isDragging = true;

		const rect = element.getBoundingClientRect();
		element.style.transform = "none";
		element.style.left = `${rect.left}px`;
		element.style.top = `${rect.top}px`;
		element.style.bottom = "auto";
		element.style.right = "auto";

		startPos = { x: e.clientX, y: e.clientY };
		initialPos = { left: rect.left, top: rect.top };
		handle.style.cursor = "grabbing";

		document.addEventListener("mousemove", onMouseMove);
		document.addEventListener("mouseup", onMouseUp);
	};

	const onMouseMove = (e) => {
		if (!isDragging) return;

		const dx = e.clientX - startPos.x;
		const dy = e.clientY - startPos.y;
		element.style.left = `${initialPos.left + dx}px`;
		element.style.top = `${initialPos.top + dy}px`;
	};

	const onMouseUp = () => {
		isDragging = false;
		handle.style.cursor = "move";
		document.removeEventListener("mousemove", onMouseMove);
		document.removeEventListener("mouseup", onMouseUp);
	};

	handle.addEventListener("mousedown", onMouseDown);
}

// ==========================================
// TIPPY TOOLTIP INJECTION
// ==========================================
function injectTippyUnitCount(tippyRoot) {
	if (state.autoUnitCap <= 0 || !state.autoUnitName) return;
	if (tippyRoot.dataset.tlwTip) return;
	if (tippyRoot.style.visibility !== "visible") return;

	const content = tippyRoot.querySelector(".tippy-content");
	if (!content) return;

	const resources = extractOasisResources(content);
	if (!resources) return;

	const count = calculateUnitsNeeded(resources, state.autoUnitCap);
	const line = document.createElement("div");
	line.className = "tlw-tip-line";
	line.textContent = `${count} ${state.autoUnitName} needed`;
	content.appendChild(line);

	tippyRoot.dataset.tlwTip = "true";
	log("Tippy injection:", count, state.autoUnitName, "for", resources, "res");
}

function extractOasisResources(content) {
	const carryImg = content.querySelector("img.carry");
	if (!carryImg) return 0;

	// Find adjacent text node
	let rawText = "";
	let node = carryImg.nextSibling;

	while (node) {
		if (node.nodeType === Node.TEXT_NODE) {
			rawText = node.textContent;
			break;
		}
		node = node.nextSibling;
	}

	const cleaned = cleanUnicodeBidiMarks(rawText);
	const firstPart = cleaned.split("/")[0].replace(/[^\d]/g, "");
	const resources = parseInt(firstPart, 10);

	return resources && resources > 0 ? resources : 0;
}

function initTippyObserver() {
	const tippyObserver = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			// Handle newly added tippy roots
			for (const node of mutation.addedNodes) {
				if (
					node.nodeType === Node.ELEMENT_NODE &&
					node.hasAttribute("data-tippy-root")
				) {
					injectTippyUnitCount(node);
				}
			}

			// Handle visibility changes (only inject on transition to visible)
			if (
				mutation.type === "attributes" &&
				mutation.target.hasAttribute("data-tippy-root") &&
				mutation.target.style.visibility === "visible" &&
				!(mutation.oldValue || "").includes("visibility: visible")
			) {
				delete mutation.target.dataset.tlwTip;
				injectTippyUnitCount(mutation.target);
			}
		}
	});

	tippyObserver.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["style"],
		attributeOldValue: true,
	});
}

// ==========================================
// OVERLAY UI
// ==========================================
function createOverlay(selectionText) {
	document.getElementById("tlw-overlay")?.remove();

	const totalRes = parseResourceText(selectionText);
	const overlay = buildOverlayStructure(selectionText, totalRes);

	document.body.appendChild(overlay);

	const ui = initializeOverlayUI(overlay, totalRes);
	setupEventHandlers(ui);

	ui.renderUnits(state.currentTribe);
}

function buildOverlayStructure(selectionText, totalRes) {
	const overlay = document.createElement("div");
	overlay.id = "tlw-overlay";

	const header = createHeader();
	const body = createBody(selectionText, totalRes);

	overlay.append(header, body);
	makeDraggable(overlay, header);

	return overlay;
}

function createHeader() {
	const header = document.createElement("div");
	header.className = "tlw-header";
	header.innerHTML = `<span>Loot Wizard</span><div class="tlw-header-actions"><span class="tlw-btn-icon">⚙️</span><span class="tlw-close">&times;</span></div>`;
	return header;
}

function createBody(selectionText, totalRes) {
	const body = document.createElement("div");
	body.className = "tlw-body";

	const calcView = createCalculatorView(selectionText, totalRes);
	const settingsView = createSettingsView();

	body.append(calcView, settingsView);
	return body;
}

function createCalculatorView(selectionText, totalRes) {
	const calcView = document.createElement("div");
	calcView.id = "tlw-view-calc";

	const resRow = document.createElement("div");
	resRow.className = "tlw-group";
	resRow.innerHTML = `<label>Resources:</label><input type="number" id="tlw-res-input" value="${totalRes}">`;

	const tribeRow = createTribeSelector();
	const unitContainer = document.createElement("div");
	unitContainer.className = "tlw-units";
	const resultContainer = document.createElement("div");
	resultContainer.className = "tlw-results";
	const debugRow = createDebugRow(selectionText);

	calcView.append(
		resRow,
		tribeRow,
		document.createElement("hr"),
		unitContainer,
		document.createElement("hr"),
		resultContainer,
		debugRow,
	);

	return calcView;
}

function createTribeSelector() {
	const tribeRow = document.createElement("div");
	tribeRow.className = "tlw-group";

	const options = Object.keys(TROOP_DATA)
		.map((tribe) => {
			const selected = tribe === state.currentTribe ? "selected" : "";
			return `<option value="${tribe}" ${selected}>${tribe}</option>`;
		})
		.join("");

	tribeRow.innerHTML = `<label>My Tribe:</label><select id="tlw-tribe-select">${options}</select>`;
	return tribeRow;
}

function createDebugRow(selectionText) {
	const debugRow = document.createElement("div");
	debugRow.id = "tlw-debug-row";
	debugRow.className = "tlw-debug-row";
	debugRow.innerText = `Raw: "${selectionText}"`;
	debugRow.style.display = state.isDebugEnabled ? "block" : "none";
	return debugRow;
}

function createSettingsView() {
	const settingsView = document.createElement("div");
	settingsView.id = "tlw-view-settings";
	settingsView.style.display = "none";
	settingsView.innerHTML = `<div class="tlw-settings-title">Settings (${state.serverID})</div>`;

	const autoRow = createCheckboxRow(
		"tlw-auto-chk",
		"Show on Reports",
		state.isAutoEnabled,
	);
	const debugRow = createCheckboxRow(
		"tlw-debug-chk",
		"Enable Debug Mode",
		state.isDebugEnabled,
	);
	const defUnitRow = createSelectRow("Default Unit:", "tlw-auto-unit");
	const posRow = createPositionOffsetRow();
	const doneBtn = createDoneButton();

	settingsView.append(
		autoRow,
		debugRow,
		defUnitRow,
		posRow,
		document.createElement("br"),
		doneBtn,
	);
	return settingsView;
}

function createCheckboxRow(id, label, checked) {
	const row = document.createElement("div");
	row.className = "tlw-group tlw-group--start";
	row.innerHTML = `<input type="checkbox" id="${id}" ${checked ? "checked" : ""}><label for="${id}" class="tlw-chk-label">${label}</label>`;
	return row;
}

function createSelectRow(label, id) {
	const row = document.createElement("div");
	row.className = "tlw-group";
	row.innerHTML = `<label>${label}</label><select id="${id}"></select>`;
	return row;
}

function createPositionOffsetRow() {
	const row = document.createElement("div");
	row.className = "tlw-group";
	row.innerHTML = `
		<label>Pos Offset (X/Y):</label>
		<div class="tlw-pos-inputs">
			<input type="number" id="tlw-off-x" value="${state.offsetX}" placeholder="X">
			<input type="number" id="tlw-off-y" value="${state.offsetY}" placeholder="Y">
		</div>`;
	return row;
}

function createDoneButton() {
	const btn = document.createElement("button");
	btn.className = "tlw-btn-save";
	btn.innerText = "Done";
	return btn;
}

function initializeOverlayUI(overlay, totalRes) {
	// Get all UI elements
	const elements = {
		calcView: overlay.querySelector("#tlw-view-calc"),
		settingsView: overlay.querySelector("#tlw-view-settings"),
		resInput: overlay.querySelector("#tlw-res-input"),
		tribeSelect: overlay.querySelector("#tlw-tribe-select"),
		autoUnitSelect: overlay.querySelector("#tlw-auto-unit"),
		settingsIcon: overlay.querySelector(".tlw-btn-icon"),
		closeIcon: overlay.querySelector(".tlw-close"),
		offXInput: overlay.querySelector("#tlw-off-x"),
		offYInput: overlay.querySelector("#tlw-off-y"),
		autoChk: overlay.querySelector("#tlw-auto-chk"),
		debugChk: overlay.querySelector("#tlw-debug-chk"),
		doneBtn: overlay.querySelector(".tlw-btn-save"),
		unitContainer: overlay.querySelector(".tlw-units"),
		resultContainer: overlay.querySelector(".tlw-results"),
		overlay,
	};

	// Create UI controller methods
	return {
		elements,

		toggleView() {
			const showCalc = elements.settingsView.style.display !== "none";
			elements.calcView.style.display = showCalc ? "block" : "none";
			elements.settingsView.style.display = showCalc ? "none" : "block";
			if (!showCalc) {
				this.populateAutoUnit(state.currentTribe);
			}
		},

		populateAutoUnit(tribe) {
			elements.autoUnitSelect.innerHTML = "";
			TROOP_DATA[tribe].forEach((unit) => {
				const opt = document.createElement("option");
				opt.value = unit.name;
				opt.innerText = `${unit.name} (${unit.cap})`;
				opt.selected = unit.name === state.autoUnitName;
				elements.autoUnitSelect.appendChild(opt);
			});
		},

		async renderUnits(tribe) {
			elements.unitContainer.innerHTML =
				'<div class="tlw-units-heading">Select Units:</div>';

			const saved = await storage.get(["last_units"]);
			const lastUnits = saved.last_units || [];

			TROOP_DATA[tribe].forEach((unit) => {
				const label = document.createElement("label");
				label.className = "tlw-unit-row";

				const checkbox = document.createElement("input");
				checkbox.type = "checkbox";
				checkbox.value = unit.name;
				checkbox.dataset.cap = unit.cap;
				checkbox.checked = this.shouldCheckUnit(unit, lastUnits, tribe);
				checkbox.onchange = () => {
					this.saveSelection();
					this.calculate();
				};

				label.append(
					checkbox,
					document.createTextNode(` ${unit.name} (${unit.cap})`),
				);
				elements.unitContainer.appendChild(label);
			});

			this.calculate();
		},

		shouldCheckUnit(unit, lastUnits, tribe) {
			// Check if unit was previously selected
			if (lastUnits.includes(unit.name)) return true;

			// If no valid units from this tribe are selected, check all
			const hasValidSelection = lastUnits.some((name) =>
				TROOP_DATA[tribe].some((u) => u.name === name),
			);
			return !hasValidSelection;
		},

		async saveSelection() {
			const checked = Array.from(
				elements.unitContainer.querySelectorAll("input:checked"),
			).map((c) => c.value);
			await storage.set({ last_units: checked });
		},

		calculate() {
			const amount = parseInt(elements.resInput.value) || 0;
			elements.resultContainer.innerHTML = "";

			const checkedInputs = Array.from(
				elements.unitContainer.querySelectorAll("input:checked"),
			);

			if (checkedInputs.length === 0) {
				elements.resultContainer.innerHTML =
					'<div class="tlw-empty">Select units</div>';
				return;
			}

			const table = this.buildResultsTable(amount, checkedInputs);
			elements.resultContainer.appendChild(table);
		},

		buildResultsTable(amount, checkedInputs) {
			const table = document.createElement("table");
			table.className = "tlw-table";
			table.innerHTML = "<tr><th>Unit</th><th>Need</th></tr>";

			let totalCap = 0;

			// Individual unit rows
			checkedInputs.forEach((input) => {
				const cap = parseInt(input.dataset.cap);
				totalCap += cap;
				const need = calculateUnitsNeeded(amount, cap);
				table.innerHTML += `<tr><td>${input.value}</td><td class="tlw-result-count">${need}</td></tr>`;
			});

			// Mixed composition row
			if (checkedInputs.length > 1) {
				const mixedEach = calculateUnitsNeeded(amount, totalCap);
				const totalMixed = mixedEach * checkedInputs.length;
				table.innerHTML += `<tr class="tlw-mixed-row">
					<td><strong>Mixed (1:1)</strong></td>
					<td class="tlw-mixed-count">${mixedEach} ea <span class="tlw-mixed-total">(${totalMixed})</span></td>
				</tr>`;
			}

			return table;
		},

		async applySettings() {
			const newSettings = {
				auto_enabled: elements.autoChk.checked,
				debug: elements.debugChk.checked,
				auto_unit: elements.autoUnitSelect.value,
				offset_x: parseInt(elements.offXInput.value) || 0,
				offset_y: parseInt(elements.offYInput.value) || 0,
			};

			await storage.set(newSettings);

			// Update global state
			const offsetChanged =
				state.offsetX !== newSettings.offset_x ||
				state.offsetY !== newSettings.offset_y;

			state.isAutoEnabled = newSettings.auto_enabled;
			state.isDebugEnabled = newSettings.debug;
			state.autoUnitName = newSettings.auto_unit;
			state.offsetX = newSettings.offset_x;
			state.offsetY = newSettings.offset_y;

			if (offsetChanged) {
				updateBadgesPosition();
			}

			// Update auto unit capacity
			const unit = findUnitByName(newSettings.auto_unit);
			if (unit && state.autoUnitCap !== unit.cap) {
				state.autoUnitCap = unit.cap;
				refreshAllBadges();
			}

			// Toggle debug row visibility
			const debugRow = document.getElementById("tlw-debug-row");
			if (debugRow) {
				debugRow.style.display = state.isDebugEnabled ? "block" : "none";
			}

			// Refresh badges based on enabled state
			if (!state.isAutoEnabled) {
				refreshAllBadges();
			} else {
				scanForReports();
			}
		},
	};
}

function setupEventHandlers(ui) {
	const { elements } = ui;

	elements.closeIcon.onclick = () => elements.overlay.remove();
	elements.settingsIcon.onclick = () => ui.toggleView();
	elements.doneBtn.onclick = () => ui.toggleView();

	elements.tribeSelect.onchange = async () => {
		state.currentTribe = elements.tribeSelect.value;
		await storage.set({ tribe: state.currentTribe });
		ui.renderUnits(state.currentTribe);
		ui.calculate();
	};

	elements.resInput.oninput = () => ui.calculate();

	// Settings changes apply in real-time
	elements.offXInput.oninput = () => ui.applySettings();
	elements.offYInput.oninput = () => ui.applySettings();
	elements.autoChk.onchange = () => ui.applySettings();
	elements.debugChk.onchange = () => ui.applySettings();
	elements.autoUnitSelect.onchange = () => ui.applySettings();
}

// Start the extension
init();
