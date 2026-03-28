// gettertools_content.js

// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

let statusDiv = null;

// --- INLINE FILTERS (injected into the native GetterTools form) ---

function injectFilters() {
	const formTable = document.querySelector(
		'form[action="#result"] table.noback',
	);
	if (!formTable || document.getElementById("gt-ext-filters-injected")) return;

	// Center-align all native number/text inputs in the form
	formTable
		.querySelectorAll('input[type="number"], input[type="text"]')
		.forEach((inp) => {
			inp.style.textAlign = "center";
		});

	const tbody = formTable.querySelector("tbody") || formTable;
	const rows = tbody.querySelectorAll("tr");

	// Helper: find a row by its label td text
	function findRow(text) {
		for (const row of rows) {
			const td = row.querySelector("td");
			if (
				td &&
				td.innerText.trim().toLowerCase().includes(text.toLowerCase())
			) {
				return row;
			}
		}
		return null;
	}

	// --- 0) Replace two coordinate inputs with a single paste-friendly input ---
	const startRow = findRow("Starting village:");
	if (startRow) {
		const coordTd = startRow.querySelectorAll("td")[1];
		if (coordTd) {
			const xyX = document.getElementById("xyX");
			const xyY = document.getElementById("xyY");
			const initX = xyX ? xyX.value : "0";
			const initY = xyY ? xyY.value : "0";

			// Hide the original cityInput span
			const citySpan = coordTd.querySelector(".cityInput");
			if (citySpan) citySpan.style.display = "none";

			// Create a single combined input
			const comboInput = document.createElement("input");
			comboInput.type = "text";
			comboInput.id = "gt-ext-coords";
			comboInput.value = initX + "|" + initY;
			comboInput.placeholder = "e.g. -15|42";
			comboInput.size = 12;
			Object.assign(comboInput.style, {
				fontSize: "16.8px",
				fontFamily: "Arial, Verdana",
				padding: "3px 6px",
				border: "1px solid #ccc",
				background: "#eef",
				width: "75px",
				textAlign: "center",
			});

			// Sync back to the hidden native inputs on change
			function syncCoords() {
				const val = comboInput.value.trim();
				// Accept formats: X|Y, (X|Y), ( X | Y )
				const m = val.match(/\(?\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)?/);
				if (m && xyX && xyY) {
					xyX.value = m[1];
					xyY.value = m[2];
					// Normalize display
					comboInput.value = m[1] + "|" + m[2];
					// Trigger native events so sliders/validation update
					xyX.dispatchEvent(new Event("input", { bubbles: true }));
					xyX.dispatchEvent(new Event("change", { bubbles: true }));
					xyY.dispatchEvent(new Event("input", { bubbles: true }));
					xyY.dispatchEvent(new Event("change", { bubbles: true }));
				}
			}

			comboInput.addEventListener("change", syncCoords);
			comboInput.addEventListener("paste", () => setTimeout(syncCoords, 0));
			comboInput.addEventListener("keydown", (e) => {
				if (e.key === "Enter") {
					e.preventDefault();
					syncCoords();
				}
			});

			coordTd.appendChild(comboInput);
		}
	}

	// --- 1) Min range: prepend before the native Range input ---
	const rangeRow = findRow("Range:");
	if (rangeRow) {
		const rangeTd = rangeRow.querySelectorAll("td")[1]; // the td with the input
		if (rangeTd) {
			const minSpan = document.createElement("span");
			minSpan.style.marginRight = "0";
			minSpan.innerHTML =
				'<input type="number" id="gt-ext-min-range" size="2" value="" ' +
				'style="font-size:16.8px;font-family:Arial,Verdana;padding:3px 6px;border:1px solid #ccc;background:#eef;width:50px;text-align:center;"> up to ';
			rangeTd.insertBefore(minSpan, rangeTd.firstChild);
		}
	}

	// --- 2) Max pop change (1d): prepend before the native pop change input ---
	const popRow = findRow("max. population change");
	if (popRow) {
		const popTd = popRow.querySelectorAll("td")[1]; // the td with the input
		if (popTd) {
			const pop1dSpan = document.createElement("span");
			pop1dSpan.style.marginRight = "0";
			pop1dSpan.innerHTML =
				'<input type="number" id="gt-ext-max-pop-1d" size="2" value="" ' +
				'style="font-size:16.8px;font-family:Arial,Verdana;padding:3px 6px;border:1px solid #ccc;background:#eef;width:50px;text-align:center;"> up to ';
			popTd.insertBefore(pop1dSpan, popTd.firstChild);
		}
		// Update the hint text in the third td
		const hintTd = popRow.querySelectorAll("td")[2];
		if (hintTd) {
			hintTd.innerHTML =
				"(1d: extension filter, leave empty to skip. 7d: native filter.)";
		}
	}

	// --- 3) Alliance filter: new row after Natars ---
	const natarsRow = findRow("Natars:");
	if (natarsRow) {
		const nextRowClass = natarsRow.classList.contains("it1") ? "it2" : "it1";
		const allianceRow = document.createElement("tr");
		allianceRow.className = nextRowClass;
		allianceRow.style = "";
		allianceRow.innerHTML =
			'<td valign="top" width="150" style="padding-top:6px;">Alliance:</td>' +
			'<td colspan="2">' +
			'<select id="gt-ext-alliance-mode" style="font-size:14px;font-family:Arial,Verdana;padding:2px 4px;border:1px solid #ccc;background:#eef;">' +
			'<option value="exclude">Exclude</option>' +
			'<option value="include">Only show</option>' +
			"</select> " +
			'<input type="text" id="gt-ext-alliance" placeholder="e.g. WOLFS, DG UA" size="25" ' +
			'style="font-size:14px;font-family:Arial,Verdana;padding:3px 6px;border:1px solid #ccc;background:#eef;"> ' +
			'<span class="gray">(Comma-separated)</span>' +
			"</td>";
		natarsRow.parentNode.insertBefore(allianceRow, natarsRow.nextSibling);
	}

	// --- 4) Apply/Reset + status: inject into the Search button row ---
	let searchBtnRow = null;
	for (const row of rows) {
		if (row.querySelector('button[type="submit"]')) {
			searchBtnRow = row;
			break;
		}
	}
	if (searchBtnRow) {
		const btnTd =
			searchBtnRow.querySelector("td:last-child") ||
			searchBtnRow.querySelector("td");
		if (btnTd) {
			const wrapper = document.createElement("span");
			wrapper.style.marginLeft = "12px";
			wrapper.innerHTML =
				'<button type="button" id="gt-ext-apply-filters" class="stylebutton" ' +
				'style="cursor:pointer;padding:4px 12px;">Apply filters</button> ' +
				'<button type="button" id="gt-ext-reset-filters" class="stylebutton" ' +
				'style="cursor:pointer;padding:4px 12px;margin-left:4px;">Reset filters</button> ' +
				'<span id="gt-ext-filter-status" class="gray" style="padding-left:8px;"></span>';
			btnTd.appendChild(wrapper);
		}
	}

	// Mark as injected
	const marker = document.createElement("input");
	marker.type = "hidden";
	marker.id = "gt-ext-filters-injected";
	formTable.appendChild(marker);

	// Bind events
	const applyBtn = document.getElementById("gt-ext-apply-filters");
	const resetBtn = document.getElementById("gt-ext-reset-filters");

	if (applyBtn) {
		applyBtn.addEventListener("click", () => {
			saveFilterValues();
			applyResultFilters();
		});
	}
	if (resetBtn) {
		resetBtn.addEventListener("click", () => {
			const el = (id) => document.getElementById(id);
			if (el("gt-ext-alliance-mode"))
				el("gt-ext-alliance-mode").value = "exclude";
			if (el("gt-ext-alliance")) el("gt-ext-alliance").value = "";
			if (el("gt-ext-max-pop-1d")) el("gt-ext-max-pop-1d").value = "";
			if (el("gt-ext-min-range")) el("gt-ext-min-range").value = "";
			if (el("gt-ext-filter-status")) el("gt-ext-filter-status").innerText = "";
			saveFilterValues();
			resetResultFilters();
		});
	}

	// Restore saved filter values, THEN observe/apply results
	browser.storage.local
		.get([
			"gtExtAllianceMode",
			"gtExtAlliance",
			"gtExtMaxPop1d",
			"gtExtMinRange",
		])
		.then((res) => {
			const el = (id) => document.getElementById(id);
			if (res.gtExtAllianceMode && el("gt-ext-alliance-mode"))
				el("gt-ext-alliance-mode").value = res.gtExtAllianceMode;
			if (res.gtExtAlliance && el("gt-ext-alliance"))
				el("gt-ext-alliance").value = res.gtExtAlliance;
			if (
				res.gtExtMaxPop1d !== undefined &&
				res.gtExtMaxPop1d !== "" &&
				el("gt-ext-max-pop-1d")
			)
				el("gt-ext-max-pop-1d").value = res.gtExtMaxPop1d;
			if (
				res.gtExtMinRange !== undefined &&
				res.gtExtMinRange !== "" &&
				el("gt-ext-min-range")
			)
				el("gt-ext-min-range").value = res.gtExtMinRange;

			// Now that filter values are restored, observe and auto-apply
			observeResults();
		});
}

function saveFilterValues() {
	const el = (id) => document.getElementById(id);
	const val = (id) => {
		const e = el(id);
		return e ? e.value : "";
	};
	browser.storage.local
		.set({
			gtExtAllianceMode: val("gt-ext-alliance-mode"),
			gtExtAlliance: val("gt-ext-alliance"),
			gtExtMaxPop1d: val("gt-ext-max-pop-1d"),
			gtExtMinRange: val("gt-ext-min-range"),
		})
		.catch(() => {});
}

function getStartingCoords() {
	const xEl = document.getElementById("xyX");
	const yEl = document.getElementById("xyY");
	if (xEl && yEl) {
		return {
			x: parseFloat(xEl.value) || 0,
			y: parseFloat(yEl.value) || 0,
		};
	}
	return { x: 0, y: 0 };
}

function parseCoords(text) {
	const match = text.match(/\(\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)/);
	if (match) {
		return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
	}
	return null;
}

function calcDistance(x1, y1, x2, y2) {
	return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
}

function applyResultFilters() {
	// The result table uses class "orangeTable" on GetterTools
	const resultTable =
		document.querySelector("table.orangeTable") ||
		document.querySelector("table.sorttable") ||
		document.querySelector("#result table");
	if (!resultTable) {
		const statusEl = document.getElementById("gt-ext-filter-status");
		if (statusEl) statusEl.innerText = "No results to filter.";
		return;
	}

	// Skip the header row (has class "head" or contains th elements)
	const allRows = resultTable.querySelectorAll("tr");
	const dataRows = Array.from(allRows).filter(
		(r) =>
			!r.classList.contains("head") &&
			r.querySelector("td") &&
			!r.querySelector("th"),
	);
	if (dataRows.length === 0) return;

	// Get filter values (with null safety)
	const el = (id) => document.getElementById(id);
	const allianceMode = el("gt-ext-alliance-mode")
		? el("gt-ext-alliance-mode").value
		: "exclude";
	const allianceRaw = el("gt-ext-alliance")
		? el("gt-ext-alliance").value.trim()
		: "";
	const allianceNames = allianceRaw
		? allianceRaw
				.split(",")
				.map((s) => s.trim().toLowerCase())
				.filter((s) => s)
		: [];

	const maxPop1dStr = el("gt-ext-max-pop-1d")
		? el("gt-ext-max-pop-1d").value.trim()
		: "";
	const maxPop1d = maxPop1dStr !== "" ? parseInt(maxPop1dStr, 10) : null;

	const minRangeStr = el("gt-ext-min-range")
		? el("gt-ext-min-range").value.trim()
		: "";
	const minRange = minRangeStr !== "" ? parseFloat(minRangeStr) : null;

	const startCoords = getStartingCoords();

	let hidden = 0;
	let total = 0;

	dataRows.forEach((row) => {
		total++;
		let show = true;

		// Alliance filter — uses td.tally column
		if (allianceNames.length > 0) {
			const allyCell = row.querySelector("td.tally");
			const cellAlliance = allyCell
				? allyCell.innerText.trim().toLowerCase()
				: "";
			if (allianceMode === "exclude") {
				if (
					allianceNames.some(
						(a) => cellAlliance === a || cellAlliance.includes(a),
					)
				) {
					show = false;
				}
			} else {
				if (
					!allianceNames.some(
						(a) => cellAlliance === a || cellAlliance.includes(a),
					)
				) {
					show = false;
				}
			}
		}

		// Max pop change (1 day) — uses td.diff columns, first one is 1d
		if (show && maxPop1d !== null) {
			const diffCells = row.querySelectorAll("td.diff");
			if (diffCells.length > 0) {
				const popText = diffCells[0].innerText.trim();
				const popMatch = popText.match(/([+-]?\d+)/);
				if (popMatch) {
					const change = Math.abs(parseInt(popMatch[1], 10));
					if (change > maxPop1d) {
						show = false;
					}
				}
			}
		}

		// Minimum range — uses span.koord for coordinates
		if (show && minRange !== null) {
			const koord = row.querySelector("span.koord");
			if (koord) {
				const coords = parseCoords(koord.innerText);
				if (coords) {
					const dist = calcDistance(
						startCoords.x,
						startCoords.y,
						coords.x,
						coords.y,
					);
					if (dist < minRange) {
						show = false;
					}
				}
			}
		}

		row.style.display = show ? "" : "none";
		if (!show) hidden++;
	});

	const statusEl = document.getElementById("gt-ext-filter-status");
	if (statusEl) {
		statusEl.innerText = `Showing ${total - hidden} of ${total} results (${hidden} hidden)`;
	}
}

function resetResultFilters() {
	const resultTable =
		document.querySelector("table.orangeTable") ||
		document.querySelector("table.sorttable") ||
		document.querySelector("#result table");
	if (!resultTable) return;

	resultTable.querySelectorAll("tr").forEach((row) => {
		row.style.display = "";
	});
}

function observeResults() {
	// Immediately check if results already exist on the page (e.g. after form POST reload)
	const existingTable =
		document.querySelector("table.orangeTable") ||
		document.querySelector("table.sorttable") ||
		document.querySelector("#result table");
	if (existingTable) {
		existingTable.dataset.gtExtObserved = "1";
		setTimeout(() => applyResultFilters(), 300);
	}

	// Also watch for future results (e.g. AJAX / pagination)
	const target = document.getElementById("result") || document.body;

	const observer = new MutationObserver(() => {
		const table =
			document.querySelector("table.orangeTable") ||
			document.querySelector("table.sorttable") ||
			document.querySelector("#result table");
		if (table && !table.dataset.gtExtObserved) {
			table.dataset.gtExtObserved = "1";
			setTimeout(() => applyResultFilters(), 300);
		}
	});

	observer.observe(target.parentElement || target, {
		childList: true,
		subtree: true,
	});
}

// --- UI GENERATION (floating automator panel) ---
function addControls() {
	if (document.getElementById("gt-automator-panel")) return;

	const div = document.createElement("div");
	div.id = "gt-automator-panel";

	Object.assign(div.style, {
		position: "fixed",
		top: "20px",
		right: "20px",
		zIndex: "9999",
		padding: "15px",
		backgroundColor: "#fff",
		border: "2px solid #2e86de",
		borderRadius: "8px",
		boxShadow: "0 4px 10px rgba(0,0,0,0.3)",
		fontFamily: "Arial, sans-serif",
		display: "flex",
		flexDirection: "column",
		gap: "10px",
		minWidth: "250px",
	});

	const title = document.createElement("div");
	title.innerText = "GetterTools Automator";
	title.style.fontWeight = "bold";
	title.style.textAlign = "center";
	div.appendChild(title);

	const input = document.createElement("input");
	input.placeholder = "Exact Farm List Name";
	input.type = "text";
	input.style.padding = "8px";
	input.style.border = "1px solid #ccc";
	input.style.borderRadius = "4px";

	// --- Settings ---
	const settingsDiv = document.createElement("div");
	settingsDiv.style.display = "flex";
	settingsDiv.style.flexDirection = "column";
	settingsDiv.style.gap = "8px";
	settingsDiv.style.fontSize = "12px";

	const createCheckbox = (label, defaultChecked = true) => {
		const lbl = document.createElement("label");
		lbl.style.display = "flex";
		lbl.style.alignItems = "center";
		lbl.style.gap = "5px";
		const chk = document.createElement("input");
		chk.type = "checkbox";
		chk.checked = defaultChecked;
		lbl.appendChild(chk);
		lbl.appendChild(document.createTextNode(label));
		return { label: lbl, checkbox: chk };
	};

	const uiClose = createCheckbox("Auto-close tabs");
	const uiBg = createCheckbox("Open in background");
	const uiForceAdd = createCheckbox(
		"Force Add (Keep in existing lists)",
		false,
	);

	const divConc = document.createElement("div");
	divConc.style.display = "flex";
	divConc.style.alignItems = "center";
	divConc.style.gap = "10px";
	const lblConc = document.createElement("label");
	lblConc.innerText = "Tabs at once:";
	const inpConc = document.createElement("input");
	inpConc.type = "number";
	inpConc.min = "1";
	inpConc.max = "15";
	inpConc.value = "3";
	inpConc.style.width = "50px";
	divConc.appendChild(lblConc);
	divConc.appendChild(inpConc);

	settingsDiv.appendChild(uiClose.label);
	settingsDiv.appendChild(uiBg.label);
	settingsDiv.appendChild(uiForceAdd.label);
	settingsDiv.appendChild(divConc);

	// --- Restore Settings ---
	browser.storage.local
		.get([
			"targetFarmList",
			"settingAutoClose",
			"settingBackground",
			"settingForceAdd",
			"settingConcurrency",
		])
		.then((res) => {
			if (res.targetFarmList) input.value = res.targetFarmList;
			if (res.settingAutoClose !== undefined)
				uiClose.checkbox.checked = res.settingAutoClose;
			if (res.settingBackground !== undefined)
				uiBg.checkbox.checked = res.settingBackground;
			if (res.settingForceAdd !== undefined)
				uiForceAdd.checkbox.checked = res.settingForceAdd;
			if (res.settingConcurrency !== undefined)
				inpConc.value = res.settingConcurrency;
		});

	const btnContainer = document.createElement("div");
	btnContainer.style.display = "flex";
	btnContainer.style.gap = "5px";

	const startBtn = document.createElement("button");
	startBtn.innerText = "Start All Pages";
	Object.assign(startBtn.style, {
		flex: "1",
		padding: "10px",
		backgroundColor: "#2e86de",
		color: "white",
		border: "none",
		borderRadius: "4px",
		fontWeight: "bold",
		cursor: "pointer",
	});

	startBtn.onclick = async () => {
		const listName = input.value.trim();
		if (!listName) {
			alert("Enter a Farm List Name.");
			return;
		}

		await browser.storage.local.remove("collectionState");

		const settings = {
			autoClose: uiClose.checkbox.checked,
			openInBackground: uiBg.checkbox.checked,
			forceAddMode: uiForceAdd.checkbox.checked,
			concurrency: parseInt(inpConc.value) || 3,
		};

		browser.storage.local.set({
			targetFarmList: listName,
			settingAutoClose: settings.autoClose,
			settingBackground: settings.openInBackground,
			settingForceAdd: settings.forceAddMode,
			settingConcurrency: settings.concurrency,
		});

		beginCollection(listName, settings);
	};

	const stopBtn = document.createElement("button");
	stopBtn.innerText = "Stop";
	Object.assign(stopBtn.style, {
		flex: "1",
		padding: "10px",
		backgroundColor: "#dc2626",
		color: "white",
		border: "none",
		borderRadius: "4px",
		fontWeight: "bold",
		cursor: "pointer",
	});
	stopBtn.onclick = async () => {
		await browser.storage.local.remove("collectionState");
		browser.runtime.sendMessage({ type: "STOP_QUEUE" });
		if (statusDiv) {
			statusDiv.innerText = "Stopped.";
			statusDiv.style.color = "#dc2626";
		}
	};

	btnContainer.appendChild(startBtn);
	btnContainer.appendChild(stopBtn);

	statusDiv = document.createElement("div");
	statusDiv.id = "gt-automator-status";
	statusDiv.style.marginTop = "10px";
	statusDiv.style.fontWeight = "bold";
	statusDiv.style.textAlign = "center";
	statusDiv.style.color = "#555";
	statusDiv.innerText = "Ready.";

	div.appendChild(input);
	div.appendChild(settingsDiv);
	div.appendChild(btnContainer);
	div.appendChild(statusDiv);
	document.body.appendChild(div);
}

// --- LOGIC ---

async function beginCollection(listName, settings) {
	if (statusDiv) statusDiv.innerText = "Initializing...";

	const initialState = {
		isCollecting: true,
		collectedUrls: [],
		listName: listName,
		settings: settings,
		pageNum: 1,
	};

	await browser.storage.local.set({ collectionState: initialState });
	processCurrentPage();
}

async function processCurrentPage() {
	const data = await browser.storage.local.get("collectionState");
	if (!data.collectionState || !data.collectionState.isCollecting) return;

	const state = data.collectionState;
	const serverDomain = getServerDomain();

	if (!serverDomain) {
		alert("Could not detect server domain in URL.");
		await browser.storage.local.remove("collectionState");
		return;
	}

	if (statusDiv) statusDiv.innerText = `Scanning Page ${state.pageNum}...`;

	let villages = [];
	let attempts = 0;
	while (villages.length === 0 && attempts < 10) {
		const checkData = await browser.storage.local.get("collectionState");
		if (!checkData.collectionState || !checkData.collectionState.isCollecting)
			return;

		villages = scrapeVillagesGlobal(serverDomain);
		if (villages.length === 0) {
			await new Promise((r) =>
				setTimeout(r, Math.round(500 * (0.7 + Math.random() * 0.8))),
			);
			attempts++;
		}
	}

	const existingSet = new Set(state.collectedUrls);
	let newCount = 0;
	villages.forEach((v) => {
		if (!existingSet.has(v)) {
			existingSet.add(v);
			newCount++;
		}
	});

	state.collectedUrls = Array.from(existingSet);

	if (statusDiv) {
		statusDiv.innerText = `Page ${state.pageNum}: Found ${newCount} new. Total: ${state.collectedUrls.length}`;
		statusDiv.style.color = "#2e86de";
	}

	const nextBtn = findNextButton();

	if (nextBtn) {
		state.pageNum++;
		await browser.storage.local.set({ collectionState: state });

		if (statusDiv) statusDiv.innerText += " -> Going Next...";
		nextBtn.click();
	} else {
		finishCollection(state);
	}
}

async function finishCollection(state) {
	if (statusDiv)
		statusDiv.innerText = `Finished collecting. Processing ${state.collectedUrls.length} villages...`;

	await browser.storage.local.remove("collectionState");

	if (state.collectedUrls.length === 0) {
		if (statusDiv) statusDiv.innerText = "No villages found after scanning.";
		alert(
			"No villages found. Please ensure the page has loaded and coordinates like (123|456) are visible.",
		);
		return;
	}

	browser.runtime.sendMessage({
		type: "START_QUEUE",
		urls: state.collectedUrls,
		listName: state.listName,
		autoClose: state.settings.autoClose,
		openInBackground: state.settings.openInBackground,
		concurrency: state.settings.concurrency,
	});
}

function scrapeVillagesGlobal(serverDomain) {
	const urls = [];
	const regex = /(?:^|\s|\(|>)(-?\d{1,4})\s*\|\s*(-?\d{1,4})(?:$|\s|\)|<)/g;
	const bodyText = document.body.innerText;
	let match;

	while ((match = regex.exec(bodyText)) !== null) {
		const x = match[1];
		const y = match[2];
		const url = `https://${serverDomain}/karte.php?x=${x}&y=${y}&watchman=auto`;
		urls.push(url);
	}

	if (urls.length === 0) {
		const links = document.querySelectorAll("a");
		links.forEach((a) => {
			const txt = a.innerText;
			const subMatch = txt.match(/(-?\d+)\s*\|\s*(-?\d+)/);
			if (subMatch) {
				urls.push(
					`https://${serverDomain}/karte.php?x=${subMatch[1]}&y=${subMatch[2]}&watchman=auto`,
				);
			}
		});
	}

	return urls;
}

function findNextButton() {
	const icon = document.querySelector("i.fa-chevron-right");
	if (icon) {
		const link = icon.closest("a") || icon.closest("button");
		if (isValidLink(link)) return link;
	}

	const allLinks = document.querySelectorAll("a, button");
	for (let link of allLinks) {
		const txt = link.innerText.trim();
		if (txt === ">" || txt.toLowerCase() === "next" || txt === "»") {
			if (isValidLink(link)) return link;
		}
	}

	const pageItem = document.querySelector(".pagination .page-item.active");
	if (pageItem && pageItem.nextElementSibling) {
		const nextLink = pageItem.nextElementSibling.querySelector("a");
		if (isValidLink(nextLink)) return nextLink;
	}

	return null;
}

function isValidLink(link) {
	if (!link) return false;
	if (link.classList.contains("disabled")) return false;
	if (link.hasAttribute("disabled")) return false;
	const parentLi = link.closest("li");
	if (parentLi && parentLi.classList.contains("disabled")) return false;
	return true;
}

function getServerDomain() {
	const path = window.location.pathname;
	const parts = path.split("/");
	for (let part of parts) {
		if (part.includes("travian")) return part;
	}

	const link = document.querySelector(
		'a[href*="travian.com/karte.php"], a[href*="travian.*/karte.php"]',
	);
	if (link) {
		try {
			const url = new URL(link.href);
			return url.hostname;
		} catch (e) {}
	}

	return null;
}

// --- INITIALIZATION ---

// Only inject filters on the Search inactives page (has the form with #result action)
if (document.querySelector('form[action="#result"]')) {
	injectFilters();
}

// Always add the automator panel
addControls();

browser.storage.local.get("collectionState").then((res) => {
	if (res.collectionState && res.collectionState.isCollecting) {
		processCurrentPage();
	}
});

browser.runtime.onMessage.addListener((msg) => {
	if (msg.type === "UPDATE_PROGRESS" && statusDiv) {
		statusDiv.innerText = `Processing: ${msg.processed} / ${msg.total}`;
		if (msg.done) {
			statusDiv.innerText = "Done! All villages processed.";
			statusDiv.style.color = "#71d000";
		}
	}
});
