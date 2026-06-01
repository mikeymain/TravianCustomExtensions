// inactivesearch_content.js

// Chrome/Firefox cross-browser shim
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

let statusDiv = null;

// --- UI GENERATION ---
function addControls() {
	if (document.getElementById("is-automator-panel")) return;

	const div = document.createElement("div");
	div.id = "is-automator-panel";

	Object.assign(div.style, {
		position: "fixed",
		top: "260px",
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
	title.textContent = "InactiveSearch Map Opener";
	title.style.fontWeight = "bold";
	title.style.textAlign = "center";
	div.appendChild(title);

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
		const checkbox = document.createElement("input");
		checkbox.type = "checkbox";
		checkbox.checked = defaultChecked;
		lbl.appendChild(checkbox);
		lbl.appendChild(document.createTextNode(label));
		return { label: lbl, checkbox };
	};

	const backgroundToggle = createCheckbox("Open in background");

	settingsDiv.appendChild(backgroundToggle.label);

	// Auto-add each opened village to the in-game farm list (off by default).
	const autoFarmToggle = createCheckbox("Add opened villages to farm list", false);
	settingsDiv.appendChild(autoFarmToggle.label);

	const mkSelect = () => {
		const s = document.createElement("select");
		Object.assign(s.style, {
			padding: "4px",
			border: "1px solid #ccc",
			borderRadius: "4px",
			fontSize: "12px",
		});
		return s;
	};
	const mkSelectRow = (labelText, select) => {
		const row = document.createElement("label");
		row.style.display = "flex";
		row.style.flexDirection = "column";
		row.style.gap = "3px";
		const span = document.createElement("span");
		span.textContent = labelText;
		row.appendChild(span);
		row.appendChild(select);
		return row;
	};

	const villageSelect = mkSelect();
	const listSelect = mkSelect();
	settingsDiv.appendChild(mkSelectRow("Village:", villageSelect));
	settingsDiv.appendChild(mkSelectRow("Farm list:", listSelect));

	const refreshBtn = document.createElement("button");
	refreshBtn.textContent = "↻ Refresh lists";
	Object.assign(refreshBtn.style, {
		padding: "6px",
		backgroundColor: "#555",
		color: "white",
		border: "none",
		borderRadius: "4px",
		cursor: "pointer",
		fontSize: "12px",
	});
	settingsDiv.appendChild(refreshBtn);

	let farmData = { villages: [], lists: [] };

	const fillVillages = (preselectDid) => {
		villageSelect.innerHTML = "";
		for (const v of farmData.villages) {
			const o = document.createElement("option");
			o.value = v.did;
			o.textContent = v.name;
			villageSelect.appendChild(o);
		}
		if (preselectDid) villageSelect.value = String(preselectDid);
	};

	const fillLists = (preselectId) => {
		const did = villageSelect.value;
		listSelect.innerHTML = "";
		const lists = farmData.lists.filter(
			(l) => !did || !l.villageDid || l.villageDid === did,
		);
		if (lists.length === 0) {
			const o = document.createElement("option");
			o.value = "";
			o.textContent = "(no lists)";
			listSelect.appendChild(o);
			return;
		}
		for (const l of lists) {
			const o = document.createElement("option");
			o.value = l.id;
			o.textContent = l.name;
			listSelect.appendChild(o);
		}
		if (preselectId) listSelect.value = String(preselectId);
	};

	const persistFarmSettings = () => {
		const opt = listSelect.selectedOptions[0];
		browser.storage.local.set({
			autoFarmEnabled: autoFarmToggle.checkbox.checked,
			autoFarmVillageDid: villageSelect.value || "",
			autoFarmListId: listSelect.value || "",
			autoFarmListLabel: opt ? opt.textContent : "",
		});
	};

	autoFarmToggle.checkbox.addEventListener("change", persistFarmSettings);
	villageSelect.addEventListener("change", () => {
		fillLists();
		persistFarmSettings();
	});
	listSelect.addEventListener("change", persistFarmSettings);

	refreshBtn.addEventListener("click", async () => {
		const host = getServerDomain();
		if (!host) {
			if (statusDiv) {
				statusDiv.textContent = "Open this from a Travian map link so I know the server.";
				statusDiv.style.color = "#dc2626";
			}
			return;
		}
		const prev = refreshBtn.textContent;
		refreshBtn.disabled = true;
		refreshBtn.textContent = "Loading lists...";
		try {
			const res = await browser.runtime.sendMessage({ type: "GET_FARM_LISTS", host });
			if (!res?.ok) {
				if (statusDiv) {
					statusDiv.textContent = "Couldn't load lists: " + (res?.error || "unknown");
					statusDiv.style.color = "#dc2626";
				}
				return;
			}
			farmData = { villages: res.villages || [], lists: res.lists || [] };
			browser.storage.local.set({ autoFarmCache: farmData });
			fillVillages();
			fillLists();
			persistFarmSettings();
			if (statusDiv) {
				statusDiv.textContent = `Loaded ${farmData.lists.length} farm list(s).`;
				statusDiv.style.color = "#2e86de";
			}
		} catch (e) {
			if (statusDiv) {
				statusDiv.textContent = "Error loading lists: " + e.message;
				statusDiv.style.color = "#dc2626";
			}
		} finally {
			refreshBtn.disabled = false;
			refreshBtn.textContent = prev;
		}
	});

	// --- Restore Settings ---
	browser.storage.local
		.get([
			"settingBackground",
			"autoFarmEnabled",
			"autoFarmVillageDid",
			"autoFarmListId",
			"autoFarmCache",
		])
		.then((res) => {
			if (res.settingBackground !== undefined)
				backgroundToggle.checkbox.checked = res.settingBackground;
			if (res.autoFarmEnabled !== undefined)
				autoFarmToggle.checkbox.checked = res.autoFarmEnabled;
			if (res.autoFarmCache && (res.autoFarmCache.villages || res.autoFarmCache.lists)) {
				farmData = {
					villages: res.autoFarmCache.villages || [],
					lists: res.autoFarmCache.lists || [],
				};
				fillVillages(res.autoFarmVillageDid);
				fillLists(res.autoFarmListId);
			}
		});

	const btnContainer = document.createElement("div");
	btnContainer.style.display = "flex";
	btnContainer.style.gap = "5px";

	const startBtn = document.createElement("button");
	startBtn.textContent = "Start All Pages";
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
		await browser.storage.local.remove("collectionState");

		const settings = {
			openInBackground: backgroundToggle.checkbox.checked,
			autoFarm: autoFarmToggle.checkbox.checked,
		};

		browser.storage.local.set({
			settingBackground: settings.openInBackground,
		});
		persistFarmSettings();

		beginCollection(settings);
	};

	const stopBtn = document.createElement("button");
	stopBtn.textContent = "Stop";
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
			statusDiv.textContent = "Stopped.";
			statusDiv.style.color = "#dc2626";
		}
	};

	btnContainer.appendChild(startBtn);
	btnContainer.appendChild(stopBtn);

	// --- Send all listed villages to FarmList Pro (non-destructive) ---
	const farmlistBtn = document.createElement("button");
	farmlistBtn.textContent = "Send all to FarmList Pro";
	Object.assign(farmlistBtn.style, {
		padding: "10px",
		backgroundColor: "#16a34a",
		color: "white",
		border: "none",
		borderRadius: "4px",
		fontWeight: "bold",
		cursor: "pointer",
	});
	farmlistBtn.onclick = async () => {
		await browser.storage.local.remove("collectionState");
		const settings = { openInBackground: backgroundToggle.checkbox.checked };
		browser.storage.local.set({ settingBackground: settings.openInBackground });
		beginCollection(settings, "farmlist");
	};

	// --- Sort by population (reorders the current results page) ---
	const sortBtn = document.createElement("button");
	let popSortDesc = true;
	const updateSortLabel = () => {
		sortBtn.textContent = popSortDesc
			? "Sort by Population ↓"
			: "Sort by Population ↑";
	};
	Object.assign(sortBtn.style, {
		padding: "10px",
		backgroundColor: "#555",
		color: "white",
		border: "none",
		borderRadius: "4px",
		fontWeight: "bold",
		cursor: "pointer",
	});
	updateSortLabel();
	sortBtn.onclick = () => {
		const sorted = sortVillagesByPopulation(popSortDesc);
		if (!sorted) {
			if (statusDiv) {
				statusDiv.textContent = "No results table to sort.";
				statusDiv.style.color = "#dc2626";
			}
			return;
		}
		popSortDesc = !popSortDesc;
		updateSortLabel();
	};

	statusDiv = document.createElement("div");
	statusDiv.id = "is-automator-status";
	statusDiv.style.marginTop = "10px";
	statusDiv.style.fontWeight = "bold";
	statusDiv.style.textAlign = "center";
	statusDiv.style.color = "#555";
	statusDiv.textContent = "Ready.";

	div.appendChild(settingsDiv);
	div.appendChild(btnContainer);
	div.appendChild(farmlistBtn);
	div.appendChild(sortBtn);
	div.appendChild(statusDiv);
	document.body.appendChild(div);
}

// --- LOGIC ---

// The results table shows population history across the last five date columns
// (e.g. "31-05" ... "27-05"). The most recent date holds current population.
// Returns the cell index of that column, or -1 if not found.
function getPopulationColumnIndex(table) {
	const ths = Array.from(table.querySelectorAll("thead th"));
	return ths.findIndex((th) => /^\d{1,2}-\d{1,2}$/.test(th.textContent.trim()));
}

// Reorder the visible result rows by current population. Returns false when
// there is no results table on the page. Note: only the current page is
// reordered — the site paginates server-side.
function sortVillagesByPopulation(descending = true) {
	const table = document.querySelector("table.table-inactives");
	if (!table) return false;
	const tbody = table.querySelector("tbody");
	const colIdx = getPopulationColumnIndex(table);
	if (!tbody || colIdx < 0) return false;

	const rows = Array.from(tbody.querySelectorAll(":scope > tr"));
	if (rows.length === 0) return false;

	// parseInt reads the leading population number and stops at the whitespace
	// before the change badge (e.g. "8" from "8<span>+8</span>").
	const popOf = (row) => parseInt(row.children[colIdx]?.textContent, 10) || 0;

	rows.sort((a, b) => (descending ? popOf(b) - popOf(a) : popOf(a) - popOf(b)));
	rows.forEach((row) => tbody.appendChild(row));
	return true;
}

async function beginCollection(settings, mode = "open") {
	if (statusDiv) statusDiv.textContent = "Initializing...";

	const initialState = {
		isCollecting: true,
		collectedUrls: [],
		settings,
		mode,
		pageNum: 1,
	};

	await browser.storage.local.set({ collectionState: initialState });
	processCurrentPage();
}

async function processCurrentPage() {
	const data = await browser.storage.local.get("collectionState");
	if (!data.collectionState?.isCollecting) return;

	const state = data.collectionState;
	const serverDomain = getServerDomain();

	if (!serverDomain) {
		alert("Could not detect server domain in URL.");
		await browser.storage.local.remove("collectionState");
		return;
	}

	if (statusDiv) statusDiv.textContent = `Scanning Page ${state.pageNum}...`;

	let villages = [];
	let attempts = 0;
	while (villages.length === 0 && attempts < 10) {
		const checkData = await browser.storage.local.get("collectionState");
		if (!checkData.collectionState?.isCollecting) return;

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
	await browser.storage.local.set({ collectionState: state });

	if (statusDiv) {
		statusDiv.textContent = `Page ${state.pageNum}: Found ${newCount} new. Total: ${state.collectedUrls.length}`;
		statusDiv.style.color = "#2e86de";
	}

	// Hide every village on this page before paging onward. Skipped for the
	// FarmList Pro export so the user's InactiveSearch list is left intact.
	if (state.mode !== "farmlist") {
		await hideAllVillagesOnPage(state.pageNum);
	}

	const stillCollecting = await browser.storage.local.get("collectionState");
	if (!stillCollecting.collectionState?.isCollecting) return;

	const nextBtn = findNextButton();

	if (nextBtn) {
		state.pageNum++;
		await browser.storage.local.set({ collectionState: state });

		if (statusDiv) statusDiv.textContent += " -> Going Next...";
		nextBtn.click();
	} else {
		finishCollection(state);
	}
}

async function finishCollection(state) {
	if (statusDiv)
		statusDiv.textContent = `Finished collecting. Processing ${state.collectedUrls.length} villages...`;

	await browser.storage.local.remove("collectionState");

	if (state.collectedUrls.length === 0) {
		if (statusDiv) statusDiv.textContent = "No villages found after scanning.";
		alert(
			"No villages found. Please ensure the page has loaded and coordinates like (123|456) are visible.",
		);
		return;
	}

	if (state.mode === "farmlist") {
		const targets = coordsFromUrls(state.collectedUrls);
		if (statusDiv)
			statusDiv.textContent = `Sending ${targets.length} villages to FarmList Pro...`;
		browser.runtime.sendMessage({
			type: "SEND_TO_FARMLIST",
			host: getServerDomain(),
			targets,
		});
		return;
	}

	// When auto-add-to-farm-list is on, mark each tab so farm_adder.js knows to
	// run the Add-to-farm-list dialog on it (and leave normal map browsing alone).
	const urls = state.settings.autoFarm
		? state.collectedUrls.map((u) => u + "#flpfarm")
		: state.collectedUrls;

	browser.runtime.sendMessage({
		type: "START_QUEUE",
		urls,
		openInBackground: state.settings.openInBackground,
	});
}

// Pull {x, y} pairs out of the collected karte.php URLs.
function coordsFromUrls(urls) {
	const out = [];
	for (const u of urls) {
		const m = u.match(/[?&]x=(-?\d+)&y=(-?\d+)/);
		if (m) out.push({ x: parseInt(m[1], 10), y: parseInt(m[2], 10) });
	}
	return out;
}

async function hideAllVillagesOnPage(pageNum) {
	const buttons = Array.from(document.querySelectorAll(".remove-village[data-vid]"));
	if (buttons.length === 0) return 0;

	let done = 0;
	for (const el of buttons) {
		const checkData = await browser.storage.local.get("collectionState");
		if (!checkData.collectionState?.isCollecting) return done;

		if (statusDiv) {
			statusDiv.textContent = `Page ${pageNum}: Hiding ${done + 1} / ${buttons.length}...`;
			statusDiv.style.color = "#2e86de";
		}
		el.click();
		done++;
		await new Promise((r) => setTimeout(r, 20));
	}
	return done;
}

function scrapeVillagesGlobal(serverDomain) {
	const urls = [];
	const regex = /(?:^|\s|\(|>)(-?\d{1,4})\s*\|\s*(-?\d{1,4})(?:$|\s|\)|<)/g;
	const bodyText = document.body.innerText;
	let match;

	while ((match = regex.exec(bodyText)) !== null) {
		const x = match[1];
		const y = match[2];
		urls.push(`https://${serverDomain}/karte.php?x=${x}&y=${y}`);
	}

	if (urls.length === 0) {
		document.querySelectorAll("a").forEach((a) => {
			const subMatch = a.innerText.match(/(-?\d+)\s*\|\s*(-?\d+)/);
			if (subMatch) {
				urls.push(
					`https://${serverDomain}/karte.php?x=${subMatch[1]}&y=${subMatch[2]}`,
				);
			}
		});
	}

	return urls;
}

function findNextButton() {
	const icon = document.querySelector("i.fa-chevron-right");
	if (icon) {
		const link = icon.closest("a") ?? icon.closest("button");
		if (isValidLink(link)) return link;
	}

	for (const link of document.querySelectorAll("a, button")) {
		const txt = link.innerText.trim();
		if (txt === ">" || txt.toLowerCase() === "next" || txt === "»") {
			if (isValidLink(link)) return link;
		}
	}

	const activePageItem = document.querySelector(".pagination .page-item.active");
	if (activePageItem?.nextElementSibling) {
		const nextLink = activePageItem.nextElementSibling.querySelector("a");
		if (isValidLink(nextLink)) return nextLink;
	}

	return null;
}

function isValidLink(link) {
	if (!link) return false;
	if (link.classList.contains("disabled") || link.hasAttribute("disabled")) return false;
	const parentLi = link.closest("li");
	return !parentLi?.classList.contains("disabled");
}

function getServerDomain() {
	const pathPart = window.location.pathname
		.split("/")
		.find((part) => part.includes("travian"));
	if (pathPart) return pathPart;

	const link = document.querySelector('a[href*="travian.com/karte.php"], a[href*="travian.*/karte.php"]');
	if (link) {
		try {
			return new URL(link.href).hostname;
		} catch {
			// malformed href — fall through to return null
		}
	}

	return null;
}

addControls();

browser.storage.local.get("collectionState").then((res) => {
	if (res.collectionState?.isCollecting) {
		processCurrentPage();
	}
});

browser.runtime.onMessage.addListener((msg) => {
	if (msg.type === "UPDATE_PROGRESS" && statusDiv) {
		statusDiv.textContent = `Processing: ${msg.processed} / ${msg.total}`;
		if (msg.done) {
			statusDiv.textContent = "Done! All villages processed.";
			statusDiv.style.color = "#71d000";
		}
	}

	if (msg.type === "FARMLIST_RESULT" && statusDiv) {
		if (msg.ok) {
			const r = msg.res || {};
			statusDiv.textContent = `Sent to FarmList Pro: ${r.added} new (${r.total} total).`;
			statusDiv.style.color = "#71d000";
			if (r.villageCount === 0) {
				statusDiv.textContent +=
					" ⚠ No sender village in FarmList Pro for this server yet — add one so they route into lists.";
				statusDiv.style.color = "#e0a800";
			}
		} else {
			statusDiv.textContent = `FarmList Pro error: ${msg.error || msg.res?.error || "unreachable — is it installed & enabled?"}`;
			statusDiv.style.color = "#dc2626";
		}
	}
});
