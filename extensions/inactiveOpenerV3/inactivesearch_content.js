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

	const divConc = document.createElement("div");
	divConc.style.display = "flex";
	divConc.style.alignItems = "center";
	divConc.style.gap = "10px";
	const lblConc = document.createElement("label");
	lblConc.textContent = "Tabs at once:";
	const inpConc = document.createElement("input");
	inpConc.type = "number";
	inpConc.min = "1";
	inpConc.max = "15";
	inpConc.value = "3";
	inpConc.style.width = "50px";
	divConc.appendChild(lblConc);
	divConc.appendChild(inpConc);

	settingsDiv.appendChild(backgroundToggle.label);
	settingsDiv.appendChild(divConc);

	// --- Restore Settings ---
	browser.storage.local
		.get(["settingBackground", "settingConcurrency"])
		.then((res) => {
			if (res.settingBackground !== undefined)
				backgroundToggle.checkbox.checked = res.settingBackground;
			if (res.settingConcurrency !== undefined)
				inpConc.value = res.settingConcurrency;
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
			concurrency: parseInt(inpConc.value) || 3,
		};

		browser.storage.local.set({
			settingBackground: settings.openInBackground,
			settingConcurrency: settings.concurrency,
		});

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

	statusDiv = document.createElement("div");
	statusDiv.id = "is-automator-status";
	statusDiv.style.marginTop = "10px";
	statusDiv.style.fontWeight = "bold";
	statusDiv.style.textAlign = "center";
	statusDiv.style.color = "#555";
	statusDiv.textContent = "Ready.";

	div.appendChild(settingsDiv);
	div.appendChild(btnContainer);
	div.appendChild(statusDiv);
	document.body.appendChild(div);
}

// --- LOGIC ---

async function beginCollection(settings) {
	if (statusDiv) statusDiv.textContent = "Initializing...";

	const initialState = {
		isCollecting: true,
		collectedUrls: [],
		settings,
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

	if (statusDiv) {
		statusDiv.textContent = `Page ${state.pageNum}: Found ${newCount} new. Total: ${state.collectedUrls.length}`;
		statusDiv.style.color = "#2e86de";
	}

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

	browser.runtime.sendMessage({
		type: "START_QUEUE",
		urls: state.collectedUrls,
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
});
