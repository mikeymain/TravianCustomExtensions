// content.js

// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

// ==========================================
// 1. TROOP DATA CONFIGURATION
// ==========================================
const TROOP_DATA = {
	Teutons: [
		{ name: "Clubswinger", cap: 60 },
		{ name: "Spearman", cap: 40 },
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
// 2. GLOBAL STATE & SETTINGS
// ==========================================
const serverID = window.location.hostname;

let autoUnitName = null;
let autoUnitCap = 0;
let isAutoEnabled = true;
let isDebugEnabled = false;
let currentTribe = "Teutons";
let offsetX = 3;
let offsetY = 0;

function log(msg, ...args) {
	if (isDebugEnabled) console.log(`[TLW Debug] ${msg}`, ...args);
}

// ==========================================
// 3. INITIALIZATION
// ==========================================
function init() {
	const keys = [
		`tlw_auto_unit_${serverID}`,
		`tlw_auto_enabled_${serverID}`,
		`tlw_tribe_${serverID}`,
		`tlw_debug_${serverID}`,
		`tlw_offset_x_${serverID}`,
		`tlw_offset_y_${serverID}`,
	];

	browser.storage.local.get(keys).then((res) => {
		isDebugEnabled = res[`tlw_debug_${serverID}`] || false;
		if (res[`tlw_auto_enabled_${serverID}`] !== undefined) {
			isAutoEnabled = res[`tlw_auto_enabled_${serverID}`];
		} else {
			isAutoEnabled = true;
		}
		offsetX = res[`tlw_offset_x_${serverID}`] || 0;
		offsetY = res[`tlw_offset_y_${serverID}`] || 0;

		const savedTribe = res[`tlw_tribe_${serverID}`];
		if (savedTribe && TROOP_DATA[savedTribe]) {
			currentTribe = savedTribe;
		}

		const savedUnit = res[`tlw_auto_unit_${serverID}`];
		if (savedUnit) {
			let found = false;
			for (const t in TROOP_DATA) {
				const u = TROOP_DATA[t].find((x) => x.name === savedUnit);
				if (u) {
					autoUnitName = u.name;
					autoUnitCap = u.cap;
					found = true;
					break;
				}
			}
		}
		log("Initialized on", serverID);
		scanReportPage();
		initTippyObserver();
	});
}

function scanReportPage() {
	if (!window.location.href.includes("/report")) return;
	sumOasisResources();
	if (isAutoEnabled && autoUnitCap > 0) {
		scanForReports();
	}
}

const observer = new MutationObserver((mutations) => {
	scanReportPage();
});
observer.observe(document.body, { childList: true, subtree: true });

browser.runtime.onMessage.addListener((msg) => {
	if (msg.type === "OPEN_CALCULATOR") {
		createOverlay(msg.selection);
	}
});

// ==========================================
// 4. OASIS RESOURCE SUM
// ==========================================
function sumOasisResources() {
	const wrappers = document.querySelectorAll(".inlineIconList.resourceWrapper");
	if (wrappers.length === 0 || wrappers[0].dataset.tlwOasisSummed) return;

	let grandTotal = 0;

	wrappers.forEach((wrapper) => {
		wrapper.dataset.tlwOasisSummed = "true";
		const resContainers = wrapper.querySelectorAll(".inlineIcon.resources");
		resContainers.forEach((container) => {
			const valSpan = container.querySelector(".value");
			if (!valSpan) return;
			const text = valSpan.textContent.replace(/[^\d]/g, "");
			if (text) grandTotal += parseInt(text, 10);
		});
	});

	if (grandTotal <= 0) return;

	const lastWrapper = wrappers[wrappers.length - 1];
	const totalEl = document.createElement("span");
	totalEl.className = "tlw-oasis-sum";
	totalEl.innerHTML = `<i class="resources_small"></i> ${grandTotal.toLocaleString()}`;
	lastWrapper.after(totalEl);

	// Add net resources row to the statistics table
	const statsTable = document.querySelector("table.combatStatistic tbody");
	if (statsTable && !statsTable.querySelector(".tlw-net-row")) {
		const rows = statsTable.querySelectorAll("tr");
		let attackerLost = 0;
		let defenderLost = 0;
		for (const row of rows) {
			const th = row.querySelector("th");
			if (th && th.textContent.trim() === "Resources lost") {
				const cells = row.querySelectorAll("td");
				const atkVal = cells[0]?.querySelector(".value");
				if (atkVal) {
					const text = atkVal.textContent.replace(/[^\d]/g, "");
					if (text) attackerLost = parseInt(text, 10);
				}
				const defVal = cells[1]?.querySelector(".value");
				if (defVal) {
					const text = defVal.textContent.replace(/[^\d]/g, "");
					if (text) defenderLost = parseInt(text, 10);
				}
				break;
			}
		}

		const net = grandTotal - attackerLost;
		const netRow = document.createElement("tr");
		netRow.className = "tlw-net-row";
		netRow.innerHTML = `
			<th>Net resources</th>
			<td><div class="inlineIcon " title=""><i class="resources_medium"></i><span class="value ">${net.toLocaleString()}</span></div></td>
			<td><div class="inlineIcon " title=""><i class="resources_medium"></i><span class="value ">${defenderLost.toLocaleString()}</span></div></td>`;
		statsTable.appendChild(netRow);
	}

	log("Oasis total:", grandTotal);
}

// ==========================================
// 5. SCAN LOGIC (No tooltips, pure text)
// ==========================================
function scanForReports() {
	const carryIcons = document.querySelectorAll(".carry");

	carryIcons.forEach((icon) => {
		if (icon.dataset.tlwProcessed) return;

		let resourceVal = 0;
		let textToParse = "";
		let targetSpan = null;

		const sibling = icon.nextElementSibling;

		if (sibling && sibling.classList.contains("value")) {
			targetSpan = sibling;
			textToParse = sibling.innerText;
		} else if (icon.parentElement) {
			textToParse = icon.parentElement.innerText;
		}

		if (!textToParse.includes("/")) {
			const clean = textToParse.replace(/\D/g, "");
			if (clean) {
				resourceVal = parseInt(clean, 10);
			}
		}

		if (resourceVal > 0) {
			log("Injecting badge for value:", resourceVal);

			// If we found a span, inject inside/after it. Otherwise, after icon.
			const anchor = targetSpan ? targetSpan : icon;
			injectBadge(anchor, resourceVal, icon);
		}
	});
}

function injectBadge(anchorElement, totalResources, iconRef) {
	const count = Math.ceil(totalResources / autoUnitCap);

	// Create Badge
	const badge = document.createElement("span");
	badge.className = "tlw-auto-badge";

	// Simple content (Number + Name)
	badge.innerHTML = `<span style="margin-left:5px; color:#333333;">${count}</span><span style="margin-left:4px; color:#333333;">${autoUnitName}</span>`;

	// Styling
	badge.style.color = "#333333";
	badge.style.fontSize = "13px";
	badge.style.fontFamily = "Arial, Helvetica, sans-serif";
	badge.style.fontWeight = "normal";
	badge.style.cursor = "default"; // Changed from help to default since no tooltip
	badge.style.whiteSpace = "nowrap";

	// Layout: Inline-Flex keeps it aligned next to the number
	badge.style.display = "inline-flex";
	badge.style.alignItems = "center";

	// Positioning
	badge.style.transform = `translate(${offsetX}px, ${-(offsetY + 1)}px)`;

	// If anchoring to a span, append inside. If anchoring to icon, insert after.
	if (
		anchorElement.tagName === "SPAN" &&
		anchorElement.classList.contains("value")
	) {
		anchorElement.appendChild(badge);
	} else {
		anchorElement.after(badge);
	}

	// Mark icon as processed
	if (iconRef) iconRef.dataset.tlwProcessed = "true";
}

// ==========================================
// 6. HELPER FUNCTIONS
// ==========================================

function updateBadgesPosition() {
	const badges = document.querySelectorAll(".tlw-auto-badge");
	badges.forEach((b) => {
		b.style.transform = `translate(${offsetX}px, ${-(offsetY + 1)}px)`;
	});
}

function refreshAllBadges() {
	document.querySelectorAll(".tlw-auto-badge").forEach((b) => b.remove());
	document.querySelectorAll(".tlw-oasis-sum").forEach((b) => b.remove());
	document.querySelectorAll(".tlw-net-row").forEach((b) => b.remove());
	document.querySelectorAll(".tlw-tip-line").forEach((el) => el.remove());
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

function parseResources(text) {
	if (text.includes("/")) return 0;
	const clean = text.replace(/[,.]/g, "").trim();
	const parts = clean.split(/[\s|]+/).map((num) => parseInt(num, 10));
	const numbers = parts.filter((n) => !isNaN(n));
	if (numbers.length === 0) return 0;
	return numbers[numbers.length - 1];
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
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		el.style.left = `${initialLeft + dx}px`;
		el.style.top = `${initialTop + dy}px`;
	}
	function onMouseUp() {
		isDragging = false;
		handle.style.cursor = "move";
		document.removeEventListener("mousemove", onMouseMove);
		document.removeEventListener("mouseup", onMouseUp);
	}
}

// ==========================================
// 6b. TIPPY OASIS TOOLTIP INJECTION
// ==========================================
function injectTippyUnitCount(tippyRoot) {
	if (autoUnitCap <= 0 || !autoUnitName) return;
	if (tippyRoot.dataset.tlwTip) return;

	// Only process visible tooltips
	if (tippyRoot.style.visibility !== "visible") return;

	const content = tippyRoot.querySelector(".tippy-content");
	if (!content) return;

	// Find the carry img and extract the text node after it
	const carryImg = content.querySelector("img.carry");
	if (!carryImg) return;

	// The text node immediately after the img contains e.g. " ‭‭3200‬/‭0‬‬"
	let rawText = "";
	let node = carryImg.nextSibling;
	while (node) {
		if (node.nodeType === Node.TEXT_NODE) {
			rawText += node.textContent;
			break;
		}
		node = node.nextSibling;
	}

	// Strip Unicode directional marks and whitespace, then split on /
	const cleaned = rawText.replace(/[\u202a\u202b\u202c\u200e\u200f\u202d\u202e]/g, "").trim();
	const firstPart = cleaned.split("/")[0].replace(/[^\d]/g, "");
	const resources = parseInt(firstPart, 10);
	if (!resources || resources <= 0) return;

	const count = Math.ceil(resources / autoUnitCap);
	const line = document.createElement("div");
	line.className = "tlw-tip-line";
	line.textContent = `${count} ${autoUnitName} needed`;
	content.appendChild(line);

	tippyRoot.dataset.tlwTip = "true";
	log("Tippy injection:", count, autoUnitName, "for", resources, "res");
}

function initTippyObserver() {
	const tippyObserver = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			// New tippy roots added
			for (const node of mutation.addedNodes) {
				if (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute("data-tippy-root")) {
					injectTippyUnitCount(node);
				}
			}
			// Existing tippy roots becoming visible (style attribute change)
			if (
				mutation.type === "attributes" &&
				mutation.target.hasAttribute("data-tippy-root") &&
				mutation.target.style.visibility === "visible" &&
				!(mutation.oldValue || "").includes("visibility: visible")
			) {
				// Only reset guard when transitioning to visible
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
// 7. UI OVERLAY
// ==========================================
function createOverlay(selectionText) {
	const existing = document.getElementById("tlw-overlay");
	if (existing) existing.remove();

	const totalRes = parseResources(selectionText);

	const overlay = document.createElement("div");
	overlay.id = "tlw-overlay";

	const header = document.createElement("div");
	header.className = "tlw-header";
	header.innerHTML = `<span>Loot Wizard</span><div style="display:flex;gap:10px;"><span class="tlw-btn-icon">⚙️</span><span class="tlw-close">&times;</span></div>`;

	const body = document.createElement("div");
	body.className = "tlw-body";

	const calcView = document.createElement("div");
	calcView.id = "tlw-view-calc";

	const settingsView = document.createElement("div");
	settingsView.id = "tlw-view-settings";
	settingsView.style.display = "none";

	// Calculator View
	const resRow = document.createElement("div");
	resRow.className = "tlw-group";
	resRow.innerHTML = `<label>Resources:</label><input type="number" id="tlw-res-input" value="${totalRes}">`;

	const tribeRow = document.createElement("div");
	tribeRow.className = "tlw-group";
	let tribeOpts = "";
	Object.keys(TROOP_DATA).forEach((t) => {
		const sel = t === currentTribe ? "selected" : "";
		tribeOpts += `<option value="${t}" ${sel}>${t}</option>`;
	});
	tribeRow.innerHTML = `<label>My Tribe:</label><select id="tlw-tribe-select">${tribeOpts}</select>`;

	const unitContainer = document.createElement("div");
	unitContainer.className = "tlw-units";

	const resultContainer = document.createElement("div");
	resultContainer.className = "tlw-results";

	const debugRow = document.createElement("div");
	debugRow.id = "tlw-debug-row";
	debugRow.style.cssText =
		"margin-top:10px; padding:5px; background:#f9f9f9; border:1px dashed #ccc; font-size:10px; color:#555; font-family:monospace; word-break:break-all;";
	debugRow.innerText = `Raw: "${selectionText}"`;
	if (!isDebugEnabled) debugRow.style.display = "none";

	calcView.append(
		resRow,
		tribeRow,
		document.createElement("hr"),
		unitContainer,
		document.createElement("hr"),
		resultContainer,
		debugRow,
	);

	// Settings View
	settingsView.innerHTML = `<div style="font-weight:bold; margin-bottom:10px;">Settings (${serverID})</div>`;

	const autoRow = document.createElement("div");
	autoRow.className = "tlw-group";
	autoRow.style.justifyContent = "flex-start";
	autoRow.innerHTML = `<input type="checkbox" id="tlw-auto-chk" ${isAutoEnabled ? "checked" : ""}><label for="tlw-auto-chk" style="margin-left:5px;">Show on Reports</label>`;

	const debugOptionRow = document.createElement("div");
	debugOptionRow.className = "tlw-group";
	debugOptionRow.style.justifyContent = "flex-start";
	debugOptionRow.innerHTML = `<input type="checkbox" id="tlw-debug-chk" ${isDebugEnabled ? "checked" : ""}><label for="tlw-debug-chk" style="margin-left:5px;">Enable Debug Mode</label>`;

	const defUnitRow = document.createElement("div");
	defUnitRow.className = "tlw-group";
	defUnitRow.innerHTML = `<label>Default Unit:</label><select id="tlw-auto-unit"></select>`;

	const posRow = document.createElement("div");
	posRow.className = "tlw-group";
	posRow.innerHTML = `
        <label>Pos Offset (X/Y):</label>
        <div style="display:flex; gap:5px; width:60%;">
            <input type="number" id="tlw-off-x" value="${offsetX}" placeholder="X" style="width:50%">
            <input type="number" id="tlw-off-y" value="${offsetY}" placeholder="Y" style="width:50%">
        </div>
    `;

	const doneBtn = document.createElement("button");
	doneBtn.className = "tlw-btn-save";
	doneBtn.innerText = "Done";

	settingsView.append(
		autoRow,
		debugOptionRow,
		defUnitRow,
		posRow,
		document.createElement("br"),
		doneBtn,
	);

	body.append(calcView, settingsView);
	overlay.append(header, body);
	document.body.appendChild(overlay);

	makeDraggable(overlay, header);

	// Bindings
	const resInput = document.getElementById("tlw-res-input");
	const tribeSelect = document.getElementById("tlw-tribe-select");
	const autoUnitSelect = document.getElementById("tlw-auto-unit");
	const settingsIcon = header.querySelector(".tlw-btn-icon");
	const closeIcon = header.querySelector(".tlw-close");

	const offXInput = document.getElementById("tlw-off-x");
	const offYInput = document.getElementById("tlw-off-y");
	const autoChk = document.getElementById("tlw-auto-chk");
	const debugChk = document.getElementById("tlw-debug-chk");

	closeIcon.onclick = () => overlay.remove();

	settingsIcon.onclick = () => {
		if (calcView.style.display === "none") {
			calcView.style.display = "block";
			settingsView.style.display = "none";
		} else {
			calcView.style.display = "none";
			settingsView.style.display = "block";
			populateAutoUnit(tribeSelect.value);
		}
	};

	tribeSelect.onchange = () => {
		currentTribe = tribeSelect.value;
		const obj = {};
		obj[`tlw_tribe_${serverID}`] = currentTribe;
		browser.storage.local.set(obj);
		renderUnits(currentTribe);
		calculate();
	};

	resInput.oninput = calculate;

	// Realtime Settings
	const applySettings = () => {
		const enabled = autoChk.checked;
		const debugOn = debugChk.checked;
		const uName = autoUnitSelect.value;
		const offX = parseInt(offXInput.value) || 0;
		const offY = parseInt(offYInput.value) || 0;

		const saveObj = {};
		saveObj[`tlw_auto_enabled_${serverID}`] = enabled;
		saveObj[`tlw_debug_${serverID}`] = debugOn;
		saveObj[`tlw_auto_unit_${serverID}`] = uName;
		saveObj[`tlw_offset_x_${serverID}`] = offX;
		saveObj[`tlw_offset_y_${serverID}`] = offY;
		browser.storage.local.set(saveObj);

		isAutoEnabled = enabled;
		isDebugEnabled = debugOn;
		autoUnitName = uName;

		if (offsetX !== offX || offsetY !== offY) {
			offsetX = offX;
			offsetY = offY;
			updateBadgesPosition();
		}

		for (const t in TROOP_DATA) {
			const u = TROOP_DATA[t].find((x) => x.name === uName);
			if (u) {
				if (autoUnitCap !== u.cap) {
					autoUnitCap = u.cap;
					refreshAllBadges();
				}
				break;
			}
		}

		const dbg = document.getElementById("tlw-debug-row");
		if (dbg) dbg.style.display = isDebugEnabled ? "block" : "none";

		if (!enabled) {
			refreshAllBadges();
		} else {
			scanForReports();
		}
	};

	offXInput.oninput = applySettings;
	offYInput.oninput = applySettings;
	autoChk.onchange = applySettings;
	debugChk.onchange = applySettings;
	autoUnitSelect.onchange = applySettings;

	doneBtn.onclick = () => {
		settingsIcon.click();
	};

	function populateAutoUnit(tribe) {
		autoUnitSelect.innerHTML = "";
		TROOP_DATA[tribe].forEach((u) => {
			const opt = document.createElement("option");
			opt.value = u.name;
			opt.innerText = `${u.name} (${u.cap})`;
			if (u.name === autoUnitName) opt.selected = true;
			autoUnitSelect.appendChild(opt);
		});
	}

	function renderUnits(tribe) {
		unitContainer.innerHTML =
			'<div style="font-weight:bold; margin-bottom:5px;">Select Units:</div>';

		browser.storage.local.get([`tlw_last_units_${serverID}`]).then((res) => {
			const lastUnits = res[`tlw_last_units_${serverID}`] || [];

			TROOP_DATA[tribe].forEach((u) => {
				const label = document.createElement("label");
				label.className = "tlw-unit-row";
				const chk = document.createElement("input");
				chk.type = "checkbox";
				chk.value = u.name;
				chk.dataset.cap = u.cap;

				if (lastUnits.includes(u.name)) chk.checked = true;
				else if (
					!lastUnits.some((lu) =>
						TROOP_DATA[tribe].find((tu) => tu.name === lu),
					)
				)
					chk.checked = true;

				chk.onchange = () => {
					saveSelection();
					calculate();
				};

				label.append(chk, document.createTextNode(` ${u.name} (${u.cap})`));
				unitContainer.appendChild(label);
			});
			calculate();
		});
	}

	function saveSelection() {
		const checked = Array.from(
			unitContainer.querySelectorAll("input:checked"),
		).map((c) => c.value);
		const obj = {};
		obj[`tlw_last_units_${serverID}`] = checked;
		browser.storage.local.set(obj);
	}

	function calculate() {
		const amount = parseInt(resInput.value) || 0;
		resultContainer.innerHTML = "";
		const checks = Array.from(unitContainer.querySelectorAll("input:checked"));

		if (checks.length === 0) {
			resultContainer.innerHTML = '<div class="tlw-empty">Select units</div>';
			return;
		}

		const table = document.createElement("table");
		table.className = "tlw-table";
		table.innerHTML = `<tr><th>Unit</th><th>Need</th></tr>`;

		let totalCap = 0;

		checks.forEach((c) => {
			const cap = parseInt(c.dataset.cap);
			totalCap += cap;
			const need = Math.ceil(amount / cap);
			table.innerHTML += `<tr><td>${c.value}</td><td style="font-weight:bold;color:#71d000;">${need}</td></tr>`;
		});

		if (checks.length > 1) {
			const mixedEach = Math.ceil(amount / totalCap);
			const totalMixed = mixedEach * checks.length;
			table.innerHTML += `<tr style="background:#f0f0f0;border-top:2px solid #ccc">
                <td><strong>Mixed (1:1)</strong></td>
                <td style="font-weight:bold;color:#d00;">${mixedEach} ea <span style="font-size:0.8em">(${totalMixed})</span></td>
            </tr>`;
		}
		resultContainer.appendChild(table);
	}

	renderUnits(currentTribe);
}

init();
