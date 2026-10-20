// content.js

// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

// ==========================================
// CONSTANTS
// ==========================================
const DEBOUNCE_DELAY_MS = 100;
const STORAGE_SAVE_DELAY_MS = 300;
const TIPPY_INJECT_DELAY_MS = 0;
const TRIBE_ID_SCAN_LENGTH = 100;
const DEFAULT_OFFSET_X = 3;
const DEFAULT_OFFSET_Y = 0;

// ==========================================
// 1. TROOP DATA CONFIGURATION
// ==========================================

// Base tribes shared by all server types (carry caps identical across versions)
const BASE_TRIBES = {
	Romans: [
		{ name: "Legionnaire", cap: 50 },
		{ name: "Praetorian", cap: 20 },
		{ name: "Imperian", cap: 50 },
		{ name: "Equites Imperatoris", cap: 100 },
		{ name: "Equites Caesaris", cap: 70 },
	],
	Teutons: [
		{ name: "Clubswinger", cap: 60 },
		{ name: "Axeman", cap: 50 },
		{ name: "Paladin", cap: 110 },
		{ name: "Teutonic Knight", cap: 80 },
	],
	Gauls: [
		{ name: "Phalanx", cap: 35 },
		{ name: "Swordsman", cap: 45 },
		{ name: "Theutates Thunder", cap: 75 },
		{ name: "Druidrider", cap: 35 },
		{ name: "Haeduan", cap: 65 },
	],
};

// Extended tribes — only on rebalanced (5/6-tribe) servers
const EXTENDED_TRIBES = {
	Egyptians: [
		{ name: "Slave Militia", cap: 15 },
		{ name: "Ash Warden", cap: 50 },
		{ name: "Khopesh Warrior", cap: 45 },
		{ name: "Anhur Guard", cap: 50 },
		{ name: "Resheph Chariot", cap: 70 },
	],
	Huns: [
		{ name: "Mercenary", cap: 50 },
		{ name: "Bowman", cap: 30 },
		{ name: "Steppe Rider", cap: 75 },
		{ name: "Marksman", cap: 105 },
		{ name: "Marauder", cap: 80 },
	],
	Spartans: [
		{ name: "Hoplite", cap: 60 },
		{ name: "Shieldsman", cap: 40 },
		{ name: "Twinsteel Therion", cap: 50 },
		{ name: "Elpida Rider", cap: 110 },
		{ name: "Corinthian Crusher", cap: 80 },
	],
};

const TROOP_DATA_ORIGINAL = { ...BASE_TRIBES };
const TROOP_DATA_REBALANCED = { ...BASE_TRIBES, ...EXTENDED_TRIBES };

// Active troop data — set by detectServerType() on init
let activeTroopData = TROOP_DATA_REBALANCED;

const UNIT_CAP_MAP = new Map();
function rebuildCapMap() {
	UNIT_CAP_MAP.clear();
	for (const tribe of Object.keys(activeTroopData)) {
		activeTroopData[tribe].forEach((u) => UNIT_CAP_MAP.set(u.name, u.cap));
	}
}

// ==========================================
// 2. SERVER TYPE AUTO-DETECTION
// ==========================================

function detectTribe() {
	for (const script of document.querySelectorAll("script:not([src])")) {
		const text = script.textContent;
		const idx = text.indexOf('"village"');
		if (idx === -1) continue;

		const slice = text.substring(idx, idx + TRIBE_ID_SCAN_LENGTH);
		const match = slice.match(/["']?tribeId["']?\s*[:=]\s*([1-8])/);
		if (match) return Number(match[1]);
	}
	return null;
}

function detectServerType() {
	// Method 1: Player's own tribe is an extended tribe
	const playerTribe = detectTribe();
	if (playerTribe && playerTribe > 3) {
		return playerTribe >= 8 ? "6-tribe" : "5-tribe";
	}

	// Method 2: Scan inline scripts for tribeId references > 3
	let hasTribe8 = false;
	let hasExtended = false;
	for (const script of document.querySelectorAll("script:not([src])")) {
		for (const m of script.textContent.matchAll(
			/["']?tribeId["']?\s*[:=]\s*(\d)/g,
		)) {
			const id = Number(m[1]);
			if (id >= 8) hasTribe8 = true;
			if (id > 3) hasExtended = true;
		}
	}
	if (hasTribe8) return "6-tribe";
	if (hasExtended) return "5-tribe";

	// Method 3: Check DOM for tribe-specific CSS classes
	if (document.querySelector('[class*="tribe8"], .tribe8')) return "6-tribe";
	if (
		document.querySelector(
			'[class*="tribe6"], [class*="tribe7"], .tribe6, .tribe7',
		)
	) {
		return "5-tribe";
	}

	return "3-tribe";
}

function applyDetectedServerType() {
	const serverType = detectServerType();
	activeTroopData =
		serverType === "3-tribe" ? TROOP_DATA_ORIGINAL : TROOP_DATA_REBALANCED;
	rebuildCapMap();
	log("Server type detected:", serverType);
	return serverType;
}

// ==========================================
// 3. STORAGE HELPERS
// ==========================================
const serverID = window.location.hostname;

const StorageKeys = {
	autoUnit: () => `tlw_auto_unit_${serverID}`,
	autoEnabled: () => `tlw_auto_enabled_${serverID}`,
	tribe: () => `tlw_tribe_${serverID}`,
	debug: () => `tlw_debug_${serverID}`,
	offsetX: () => `tlw_offset_x_${serverID}`,
	offsetY: () => `tlw_offset_y_${serverID}`,
	lastUnits: () => `tlw_last_units_${serverID}`,
};

// ==========================================
// 4. GLOBAL STATE
// ==========================================
let autoUnitName = null;
let autoUnitCap = 0;
let isAutoEnabled = true;
let isDebugEnabled = false;
let currentTribe = "Teutons";
let offsetX = DEFAULT_OFFSET_X;
let offsetY = DEFAULT_OFFSET_Y;

function log(msg, ...args) {
	if (isDebugEnabled) console.log(`[TLW Debug] ${msg}`, ...args);
}

// ==========================================
// 5. INITIALIZATION
// ==========================================

async function loadSettings() {
	const keys = Object.values(StorageKeys).map((fn) => fn());
	const res = await browser.storage.local.get(keys);

	isDebugEnabled = res[StorageKeys.debug()] ?? false;
	isAutoEnabled = res[StorageKeys.autoEnabled()] ?? true;
	offsetX = res[StorageKeys.offsetX()] ?? DEFAULT_OFFSET_X;
	offsetY = res[StorageKeys.offsetY()] ?? DEFAULT_OFFSET_Y;

	applyDetectedServerType();

	const savedTribe = res[StorageKeys.tribe()];
	currentTribe =
		savedTribe && activeTroopData[savedTribe]
			? savedTribe
			: Object.keys(activeTroopData)[0];

	const savedUnit = res[StorageKeys.autoUnit()];
	if (savedUnit && UNIT_CAP_MAP.has(savedUnit)) {
		autoUnitName = savedUnit;
		autoUnitCap = UNIT_CAP_MAP.get(savedUnit);
	}

	log("Initialized on", serverID);
}

async function init() {
	await loadSettings();
	scanReportPage();
	initTippyObserver();
}

function scanReportPage() {
	if (!window.location.href.includes("/report")) return;

	sumOasisResources();

	if (isAutoEnabled && autoUnitCap > 0) {
		scanForReports();
	}
}

// Debounce MutationObserver to avoid thrashing on rapid DOM changes
let scanTimeout = null;
const observer = new MutationObserver(() => {
	if (scanTimeout) return;
	scanTimeout = setTimeout(() => {
		scanTimeout = null;
		scanReportPage();
	}, DEBOUNCE_DELAY_MS);
});
observer.observe(document.body, { childList: true, subtree: true });

browser.runtime.onMessage.addListener((msg) => {
	if (msg.type === "OPEN_CALCULATOR") {
		createOverlay(msg.selection);
	}
});

// ==========================================
// 6. OASIS RESOURCE SCANNING
// ==========================================

function parseValueFromElement(el) {
	if (!el) return 0;
	const text = el.textContent.replace(/[^\d]/g, "");
	return text ? parseInt(text, 10) : 0;
}

function sumResourceWrapper(wrapper) {
	let total = 0;
	wrapper.querySelectorAll(".inlineIcon.resources").forEach((container) => {
		const iconClass = container.querySelector("i")?.className || "";
		if (!/\b(lumber|clay|iron|crop|r[1-4])\b/.test(iconClass)) return;
		total += parseValueFromElement(container.querySelector(".value"));
	});
	return total;
}

function extractLostResources(statsTable) {
	const rows = [...statsTable.querySelectorAll("tr")].filter(
		(row) => row.querySelector("th") && !row.classList.contains("tlw-net-row"),
	);
	// The label is translated, so outside English fall back to the only row
	// whose cells show resource amounts.
	const resourceRows = rows.filter((row) => row.querySelector("td i.resources_medium"));
	const row =
		rows.find((r) => r.querySelector("th").textContent.trim() === "Resources lost") ??
		(resourceRows.length === 1 ? resourceRows[0] : null);
	if (!row) return { attackerLost: 0, defenderLost: 0 };

	const cells = row.querySelectorAll("td");
	return {
		attackerLost: parseValueFromElement(cells[0]?.querySelector(".value")),
		defenderLost: parseValueFromElement(cells[1]?.querySelector(".value")),
	};
}

function createNetResourcesRow(net, defenderLost) {
	const row = document.createElement("tr");
	row.className = "tlw-net-row";
	row.innerHTML = `
		<th>Net resources</th>
		<td><div class="inlineIcon " title=""><i class="resources_medium"></i><span class="value ">${net.toLocaleString()}</span></div></td>
		<td><div class="inlineIcon " title=""><i class="resources_medium"></i><span class="value ">${defenderLost.toLocaleString()}</span></div></td>`;
	return row;
}

function sumOasisResources() {
	const wrappers = document.querySelectorAll(".inlineIconList.resourceWrapper");
	if (wrappers.length === 0 || wrappers[0].dataset.tlwOasisSummed) return;

	let grandTotal = 0;
	wrappers.forEach((wrapper) => {
		wrapper.dataset.tlwOasisSummed = "true";
		grandTotal += sumResourceWrapper(wrapper);
	});

	if (grandTotal <= 0) return;

	// Show total after last wrapper
	const totalEl = document.createElement("span");
	totalEl.className = "tlw-oasis-sum";
	totalEl.innerHTML = `<i class="resources_small"></i> ${grandTotal.toLocaleString()}`;
	wrappers[wrappers.length - 1].after(totalEl);

	// Add net resources row to the combat statistics table
	const statsTable = document.querySelector("table.combatStatistic tbody");
	if (statsTable && !statsTable.querySelector(".tlw-net-row")) {
		const { attackerLost, defenderLost } = extractLostResources(statsTable);
		statsTable.appendChild(
			createNetResourcesRow(grandTotal - attackerLost, defenderLost),
		);
	}

	log("Oasis total:", grandTotal);
}

// ==========================================
// 7. REPORT BADGE INJECTION
// ==========================================

function extractResourceValue(icon) {
	const sibling = icon.nextElementSibling;
	let textToParse = "";
	let targetSpan = null;

	if (sibling?.classList.contains("value")) {
		targetSpan = sibling;
		textToParse = sibling.innerText;
	} else if (icon.parentElement) {
		textToParse = icon.parentElement.innerText;
	}

	if (textToParse.includes("/")) return { value: 0, targetSpan: null };

	const cleanText = textToParse.replace(/\D/g, "");
	return { value: cleanText ? parseInt(cleanText, 10) : 0, targetSpan };
}

function scanForReports() {
	document.querySelectorAll(".carry").forEach((icon) => {
		if (icon.dataset.tlwProcessed) return;

		const { value, targetSpan } = extractResourceValue(icon);
		if (value > 0) {
			log("Injecting badge for value:", value);
			injectBadge(targetSpan ?? icon, value, icon);
		}
	});
}

function createBadgeElement(count, unitName) {
	const badge = document.createElement("span");
	badge.className = "tlw-auto-badge";
	badge.innerHTML = `<span class="tlw-badge-count">${count}</span><span class="tlw-badge-unit">${unitName}</span>`;
	badge.style.transform = `translate(${offsetX}px, ${-(offsetY + 1)}px)`;
	return badge;
}

function injectBadge(anchorElement, totalResources, iconRef) {
	const count = Math.ceil(totalResources / autoUnitCap);
	const badge = createBadgeElement(count, autoUnitName);

	const isValueSpan =
		anchorElement.tagName === "SPAN" &&
		anchorElement.classList.contains("value");
	if (isValueSpan) {
		anchorElement.appendChild(badge);
	} else {
		anchorElement.after(badge);
	}

	if (iconRef) iconRef.dataset.tlwProcessed = "true";
}

// ==========================================
// 8. BADGE MANAGEMENT
// ==========================================

function updateBadgesPosition() {
	const transform = `translate(${offsetX}px, ${-(offsetY + 1)}px)`;
	document
		.querySelectorAll(".tlw-auto-badge")
		.forEach((b) => (b.style.transform = transform));
}

function refreshAllBadges() {
	// Remove all injected elements
	document
		.querySelectorAll(
			".tlw-auto-badge, .tlw-oasis-sum, .tlw-net-row, .tlw-tip-line",
		)
		.forEach((el) => el.remove());

	// Reset processing flags
	document
		.querySelectorAll(".carry[data-tlw-processed]")
		.forEach((el) => delete el.dataset.tlwProcessed);
	document
		.querySelectorAll("[data-tlw-oasis-summed]")
		.forEach((el) => delete el.dataset.tlwOasisSummed);

	if (isAutoEnabled && autoUnitCap > 0) {
		scanForReports();
	}
}

// ==========================================
// 9. TIPPY TOOLTIP INJECTION
// ==========================================

function findNextTextNode(startNode) {
	let node = startNode.nextSibling;
	while (node) {
		if (node.nodeType === Node.TEXT_NODE) return node;
		node = node.nextSibling;
	}
	return startNode;
}

function extractTippyResources(carryImg) {
	const textNode = findNextTextNode(carryImg);
	if (textNode === carryImg) return 0;

	// Strip Unicode directional marks, then take the number before "/"
	const cleaned = textNode.textContent
		.replace(/[\u202a\u202b\u202c\u200e\u200f\u202d\u202e]/g, "")
		.trim();
	const digits = cleaned.split("/")[0].replace(/[^\d]/g, "");
	return parseInt(digits, 10) || 0;
}

function injectTippyUnitCount(tippyRoot) {
	if (!isAutoEnabled || autoUnitCap <= 0 || !autoUnitName) return;
	if (tippyRoot.style.visibility !== "visible") return;

	const content = tippyRoot.querySelector(".tippy-content");
	if (!content) return;

	const carryImg = content.querySelector("img.carry");
	if (!carryImg) return;

	const resources = extractTippyResources(carryImg);
	if (resources <= 0) return;

	// Prevent duplicates on tooltip reposition
	if (content.querySelector(".tlw-tip-line")) return;

	const count = Math.ceil(resources / autoUnitCap);
	const badge = document.createElement("span");
	badge.className = "tlw-tip-line";
	badge.textContent = ` → ${count} ${autoUnitName}`;

	findNextTextNode(carryImg).after(badge);
	log("Tippy injection:", count, autoUnitName, "for", resources, "res");
}

function initTippyObserver() {
	const pendingRoots = new Map();

	function scheduleInject(root) {
		const existing = pendingRoots.get(root);
		if (existing) clearTimeout(existing);

		pendingRoots.set(
			root,
			setTimeout(() => {
				pendingRoots.delete(root);
				if (root.style.visibility === "visible") {
					injectTippyUnitCount(root);
				}
			}, TIPPY_INJECT_DELAY_MS),
		);
	}

	const tippyObserver = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			for (const node of mutation.addedNodes) {
				if (
					node.nodeType === Node.ELEMENT_NODE &&
					node.hasAttribute("data-tippy-root")
				) {
					scheduleInject(node);
				}
			}

			const isVisibleTippy =
				mutation.type === "attributes" &&
				mutation.target.hasAttribute("data-tippy-root") &&
				mutation.target.style.visibility === "visible";

			if (isVisibleTippy) {
				scheduleInject(mutation.target);
			}
		}
	});

	tippyObserver.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["style"],
	});
}

// ==========================================
// 10. UTILITY FUNCTIONS
// ==========================================

function parseResources(text) {
	if (!text || text.includes("/")) return 0;

	const clean = text.replace(/[,.]/g, "").trim();
	const parts = clean.split(/[\s|]+/).map((num) => parseInt(num, 10));
	const numbers = parts.filter((n) => !isNaN(n) && n > 0);

	return numbers.length > 0 ? numbers[numbers.length - 1] : 0;
}

function makeDraggable(el, handle) {
	let isDragging = false;
	let startX, startY, initialLeft, initialTop;

	handle.addEventListener("mousedown", (e) => {
		e.preventDefault();
		isDragging = true;

		const rect = el.getBoundingClientRect();
		el.style.transform = "none";
		el.style.left = rect.left + "px";
		el.style.top = rect.top + "px";
		el.style.bottom = "auto";
		el.style.right = "auto";

		startX = e.clientX;
		startY = e.clientY;
		initialLeft = rect.left;
		initialTop = rect.top;
		handle.style.cursor = "grabbing";

		document.addEventListener("mousemove", onMouseMove);
		document.addEventListener("mouseup", onMouseUp);
	});

	function onMouseMove(e) {
		if (!isDragging) return;
		el.style.left = `${initialLeft + (e.clientX - startX)}px`;
		el.style.top = `${initialTop + (e.clientY - startY)}px`;
	}

	function onMouseUp() {
		isDragging = false;
		handle.style.cursor = "move";
		document.removeEventListener("mousemove", onMouseMove);
		document.removeEventListener("mouseup", onMouseUp);
	}
}

function createCheckboxRow(id, label, isChecked) {
	const row = document.createElement("div");
	row.className = "tlw-group tlw-group--start";
	row.innerHTML = `<input type="checkbox" id="${id}" ${isChecked ? "checked" : ""}><label for="${id}" class="tlw-chk-label">${label}</label>`;
	return row;
}

function createTribeSelectOptions() {
	return Object.keys(activeTroopData)
		.map(
			(tribe) =>
				`<option value="${tribe}" ${tribe === currentTribe ? "selected" : ""}>${tribe}</option>`,
		)
		.join("");
}

function createDebouncer() {
	let timeout = null;
	const debounced = (callback) => {
		clearTimeout(timeout);
		timeout = setTimeout(callback, STORAGE_SAVE_DELAY_MS);
	};
	debounced.cancel = () => clearTimeout(timeout);
	return debounced;
}

// ==========================================
// 11. OVERLAY — DOM BUILDERS
// ==========================================

function buildCalcView(totalRes, selectionText) {
	const view = document.createElement("div");
	view.id = "tlw-view-calc";

	const resRow = document.createElement("div");
	resRow.className = "tlw-group";
	resRow.innerHTML = `<label>Resources:</label><input type="number" id="tlw-res-input" value="${totalRes}">`;

	const tribeRow = document.createElement("div");
	tribeRow.className = "tlw-group";
	tribeRow.innerHTML = `<label>My Tribe:</label><select id="tlw-tribe-select">${createTribeSelectOptions()}</select>`;

	const unitContainer = document.createElement("div");
	unitContainer.className = "tlw-units";

	const resultContainer = document.createElement("div");
	resultContainer.className = "tlw-results";

	const debugRow = document.createElement("div");
	debugRow.id = "tlw-debug-row";
	debugRow.className = "tlw-debug-row";
	debugRow.innerText = `Raw: "${selectionText}"`;
	debugRow.style.display = isDebugEnabled ? "block" : "none";

	view.append(
		resRow,
		tribeRow,
		document.createElement("hr"),
		unitContainer,
		document.createElement("hr"),
		resultContainer,
		debugRow,
	);

	return view;
}

function buildSettingsView() {
	const view = document.createElement("div");
	view.id = "tlw-view-settings";
	view.style.display = "none";
	view.innerHTML = `<div class="tlw-settings-title">Settings (${serverID})</div>`;

	const posRow = document.createElement("div");
	posRow.className = "tlw-group";
	posRow.innerHTML = `
		<label>Pos Offset (X/Y):</label>
		<div class="tlw-pos-inputs">
			<input type="number" id="tlw-off-x" value="${offsetX}" placeholder="X">
			<input type="number" id="tlw-off-y" value="${offsetY}" placeholder="Y">
		</div>
	`;

	const defUnitRow = document.createElement("div");
	defUnitRow.className = "tlw-group";
	defUnitRow.innerHTML = `<label>Default Unit:</label><select id="tlw-auto-unit"></select>`;

	const doneBtn = document.createElement("button");
	doneBtn.className = "tlw-btn-save";
	doneBtn.innerText = "Done";

	view.append(
		createCheckboxRow("tlw-auto-chk", "Show on Reports", isAutoEnabled),
		createCheckboxRow("tlw-debug-chk", "Enable Debug Mode", isDebugEnabled),
		defUnitRow,
		posRow,
		document.createElement("br"),
		doneBtn,
	);

	return view;
}

// ==========================================
// 12. OVERLAY — UNIT LIST & CALCULATOR
// ==========================================

function populateAutoUnit(selectEl, tribe) {
	selectEl.innerHTML = "";
	activeTroopData[tribe].forEach((u) => {
		const opt = document.createElement("option");
		opt.value = u.name;
		opt.innerText = `${u.name} (${u.cap})`;
		if (u.name === autoUnitName) opt.selected = true;
		selectEl.appendChild(opt);
	});
}

function shouldCheckByDefault(unitName, lastUnits, tribe) {
	if (lastUnits.includes(unitName)) return true;

	// If no previously saved units match this tribe, default all to checked
	const hasValidLastUnits = lastUnits.some((saved) =>
		activeTroopData[tribe].find((u) => u.name === saved),
	);
	return !hasValidLastUnits;
}

function renderUnits(unitContainer, tribe, onCalculate) {
	unitContainer.innerHTML =
		'<div class="tlw-units-heading">Select Units:</div>';

	browser.storage.local.get([StorageKeys.lastUnits()]).then((res) => {
		const lastUnits = res[StorageKeys.lastUnits()] ?? [];

		activeTroopData[tribe].forEach((unit) => {
			const label = document.createElement("label");
			label.className = "tlw-unit-row";

			const checkbox = document.createElement("input");
			checkbox.type = "checkbox";
			checkbox.value = unit.name;
			checkbox.dataset.cap = unit.cap;
			checkbox.checked = shouldCheckByDefault(unit.name, lastUnits, tribe);
			checkbox.onchange = () => {
				const checked = Array.from(
					unitContainer.querySelectorAll("input:checked"),
				).map((input) => input.value);
				browser.storage.local.set({ [StorageKeys.lastUnits()]: checked });
				onCalculate();
			};

			label.append(checkbox, ` ${unit.name} (${unit.cap})`);
			unitContainer.appendChild(label);
		});

		onCalculate();
	});
}

function calculate(resInput, unitContainer, resultContainer) {
	const amount = parseInt(resInput.value) || 0;
	resultContainer.innerHTML = "";

	const checks = Array.from(unitContainer.querySelectorAll("input:checked"));
	if (checks.length === 0) {
		resultContainer.innerHTML = '<div class="tlw-empty">Select units</div>';
		return;
	}

	const table = document.createElement("table");
	table.className = "tlw-table";

	const thead = document.createElement("tr");
	thead.innerHTML = `<th>Unit</th><th>Need</th>`;
	table.appendChild(thead);

	let totalCap = 0;

	checks.forEach((c) => {
		const cap = parseInt(c.dataset.cap);
		totalCap += cap;

		const row = document.createElement("tr");
		row.innerHTML = `<td>${c.value}</td><td class="tlw-result-count">${Math.ceil(amount / cap)}</td>`;
		table.appendChild(row);
	});

	if (checks.length > 1) {
		const mixedEach = Math.ceil(amount / totalCap);
		const mixedRow = document.createElement("tr");
		mixedRow.className = "tlw-mixed-row";
		mixedRow.innerHTML = `
			<td><strong>Mixed (1:1)</strong></td>
			<td class="tlw-mixed-count">${mixedEach} ea <span class="tlw-mixed-total">(${mixedEach * checks.length})</span></td>
		`;
		table.appendChild(mixedRow);
	}

	resultContainer.appendChild(table);
}

// ==========================================
// 13. OVERLAY — EVENT WIRING
// ==========================================

function wireOverlayEvents(els) {
	const {
		overlay,
		calcView,
		settingsView,
		settingsIcon,
		closeIcon,
		resInput,
		tribeSelect,
		autoUnitSelect,
		unitContainer,
		resultContainer,
		offXInput,
		offYInput,
		autoChk,
		debugChk,
		doneBtn,
	} = els;

	const doCalc = () => calculate(resInput, unitContainer, resultContainer);
	const debouncedSave = createDebouncer();

	closeIcon.onclick = () => overlay.remove();
	resInput.oninput = doCalc;
	doneBtn.onclick = () => settingsIcon.click();

	// Toggle settings panel
	settingsIcon.onclick = () => {
		const isShowingCalc = calcView.style.display !== "none";
		calcView.style.display = isShowingCalc ? "none" : "block";
		settingsView.style.display = isShowingCalc ? "block" : "none";
		if (isShowingCalc) populateAutoUnit(autoUnitSelect, tribeSelect.value);
	};

	// Tribe change — re-render units and recalculate
	tribeSelect.onchange = () => {
		currentTribe = tribeSelect.value;
		browser.storage.local.set({ [StorageKeys.tribe()]: currentTribe });
		renderUnits(unitContainer, currentTribe, doCalc);
		doCalc();
	};

	// Settings controls
	const applySettings = (shouldDebounce = false) => {
		const enabled = autoChk.checked;
		const debugOn = debugChk.checked;
		const unitName = autoUnitSelect.value;
		const newOffsetX = parseInt(offXInput.value, 10) || 0;
		const newOffsetY = parseInt(offYInput.value, 10) || 0;

		const saveObj = {
			[StorageKeys.autoEnabled()]: enabled,
			[StorageKeys.debug()]: debugOn,
			[StorageKeys.autoUnit()]: unitName,
			[StorageKeys.offsetX()]: newOffsetX,
			[StorageKeys.offsetY()]: newOffsetY,
		};
		if (shouldDebounce) {
			debouncedSave(() => browser.storage.local.set(saveObj));
		} else {
			// A pending debounced save holds older values; this save supersedes it.
			debouncedSave.cancel();
			browser.storage.local.set(saveObj);
		}

		const unitChanged = autoUnitName !== unitName;
		isAutoEnabled = enabled;
		isDebugEnabled = debugOn;
		autoUnitName = unitName;

		if (offsetX !== newOffsetX || offsetY !== newOffsetY) {
			offsetX = newOffsetX;
			offsetY = newOffsetY;
			updateBadgesPosition();
		}

		const newCap = UNIT_CAP_MAP.get(unitName);
		// Badges show the unit name too, so redraw for a same-capacity unit.
		if (newCap && (autoUnitCap !== newCap || unitChanged)) {
			autoUnitCap = newCap;
			refreshAllBadges();
		}

		const dbg = document.getElementById("tlw-debug-row");
		if (dbg) dbg.style.display = isDebugEnabled ? "block" : "none";

		if (!enabled) {
			refreshAllBadges();
		} else {
			scanForReports();
		}
	};

	offXInput.oninput = () => applySettings(true);
	offYInput.oninput = () => applySettings(true);
	autoChk.onchange = () => applySettings(false);
	debugChk.onchange = () => applySettings(false);
	autoUnitSelect.onchange = () => applySettings(false);

	return doCalc;
}

// ==========================================
// 14. OVERLAY — MAIN ENTRY
// ==========================================

function createOverlay(selectionText) {
	const existing = document.getElementById("tlw-overlay");
	if (existing) existing.remove();

	const totalRes = parseResources(selectionText);

	// Build DOM
	const overlay = document.createElement("div");
	overlay.id = "tlw-overlay";

	const header = document.createElement("div");
	header.className = "tlw-header";
	header.innerHTML = `<span>Loot Wizard</span><div class="tlw-header-actions"><span class="tlw-btn-icon">⚙️</span><span class="tlw-close">&times;</span></div>`;

	const body = document.createElement("div");
	body.className = "tlw-body";

	const calcView = buildCalcView(totalRes, selectionText);
	const settingsView = buildSettingsView();

	body.append(calcView, settingsView);
	overlay.append(header, body);
	document.body.appendChild(overlay);

	makeDraggable(overlay, header);

	// Gather element references and wire events
	const els = {
		overlay,
		calcView,
		settingsView,
		settingsIcon: header.querySelector(".tlw-btn-icon"),
		closeIcon: header.querySelector(".tlw-close"),
		resInput: document.getElementById("tlw-res-input"),
		tribeSelect: document.getElementById("tlw-tribe-select"),
		autoUnitSelect: document.getElementById("tlw-auto-unit"),
		unitContainer: calcView.querySelector(".tlw-units"),
		resultContainer: calcView.querySelector(".tlw-results"),
		offXInput: document.getElementById("tlw-off-x"),
		offYInput: document.getElementById("tlw-off-y"),
		autoChk: document.getElementById("tlw-auto-chk"),
		debugChk: document.getElementById("tlw-debug-chk"),
		doneBtn: settingsView.querySelector(".tlw-btn-save"),
	};

	const doCalc = wireOverlayEvents(els);
	renderUnits(els.unitContainer, currentTribe, doCalc);
}

init();
