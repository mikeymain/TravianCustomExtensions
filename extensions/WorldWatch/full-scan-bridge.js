// Isolated-world bridge for the full map scanner.
// Owns the scan loop, coverage tracking and batching.
(function () {
	"use strict";
	if (location.hostname === "ts1.x1.europe.travian.com") return;
	if (!["/map", "/karte.php"].includes(location.pathname)) return;

	const SPAN = 401;
	const TOTAL = SPAN * SPAN; // 160801
	const GAP_MS = 800;
	const RETRY_MS = 3000;
	const MAX_RETRIES = 3;
	const STATUS_SAVE_INTERVAL = 5000;

	const wrap = (n) => ((n + 200) % SPAN + SPAN) % SPAN - 200;
	const idx = (x, y) => (x + 200) * SPAN + (y + 200);

	// Coverage: one bit per tile. Stored as a base64 string for chrome.storage.
	function createCoverage() {
		const bytes = new Uint8Array(Math.ceil(TOTAL / 8));
		return {
			bytes,
			has(x, y) { const i = idx(x, y); return (bytes[i >> 3] & (1 << (i & 7))) !== 0; },
			set(x, y) { const i = idx(x, y); bytes[i >> 3] |= (1 << (i & 7)); },
			count() { let n = 0; for (let i = 0; i < bytes.length; i++) { let b = bytes[i]; while (b) { n++; b &= b - 1; } } return n; },
			toBase64() { return btoa(String.fromCharCode(...bytes)); },
		};
	}

	function coverageFromBase64(str) {
		const cov = createCoverage();
		if (!str) return cov;
		try {
			const raw = atob(str);
			for (let i = 0; i < raw.length && i < cov.bytes.length; i++) cov.bytes[i] = raw.charCodeAt(i);
		} catch { /* corrupt — start fresh */ }
		return cov;
	}

	let scanState = null; // { coverage, points, index, tiles, running, host }
	let requestId = 0;
	let statusTimer = 0;

	function host() { return location.hostname; }

	// Generate grid points. Step is learned from first response; default 30.
	function generatePoints(step) {
		const points = [];
		for (let y = 200; y >= -200; y -= step) {
			for (let x = -200; x <= 200; x += step) {
				points.push({ x: wrap(x), y: wrap(y) });
			}
		}
		return points;
	}

	// Ask the injector for readiness.
	function checkReady() {
		return new Promise((resolve) => {
			const handler = (event) => {
				if (event.data?.type === "ww-fullscan-ready") {
					window.removeEventListener("message", handler);
					resolve(event.data.ready);
				}
			};
			window.addEventListener("message", handler);
			window.postMessage({ type: "ww-fullscan-ready-query" }, location.origin);
			setTimeout(() => { window.removeEventListener("message", handler); resolve(false); }, 3000);
		});
	}

	// Request one chunk from the injector.
	function requestChunk(x, y) {
		const id = ++requestId;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				window.removeEventListener("message", handler);
				reject(new Error("timeout"));
			}, 15000);
			function handler(event) {
				if (event.data?.type !== "ww-fullscan-response" || event.data.id !== id) return;
				window.removeEventListener("message", handler);
				clearTimeout(timer);
				if (event.data.error) reject(new Error(event.data.error));
				else resolve(event.data.data);
			}
			window.addEventListener("message", handler);
			window.postMessage({ type: "ww-fullscan-request", x, y, id }, location.origin);
		});
	}

	// Extract all coordinate positions from a raw response (more permissive than mapTiles).
	function extractPositions(payload) {
		const positions = [];
		function visit(value, depth) {
			if (!value || typeof value !== "object" || depth > 12) return;
			if (Array.isArray(value)) { for (const entry of value) visit(entry, depth + 1); return; }
			if (value.position) {
				const px = Number(value.position.x), py = Number(value.position.y);
				if (Number.isInteger(px) && Number.isInteger(py) && Math.abs(px) <= 200 && Math.abs(py) <= 200) {
					positions.push({ x: px, y: py });
				}
			}
			for (const key of ["tiles", "elements", "data", "response"]) visit(value[key], depth + 1);
		}
		visit(payload, 0);
		return positions;
	}

	// Learn step from first response bounding box.
	function learnStep(positions) {
		if (positions.length < 4) return 30;
		let minX = 201, maxX = -201, minY = 201, maxY = -201;
		for (const { x, y } of positions) {
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
		const span = Math.max(maxX - minX, maxY - minY);
		return Math.max(10, Math.min(40, span - 1));
	}

	async function saveStatus() {
		if (!scanState) return;
		const key = `wwFullScanStatus:${host()}`;
		await chrome.storage.local.set({ [key]: {
			running: scanState.running,
			covered: scanState.coverage.count(),
			total: TOTAL,
			index: scanState.index,
			pointCount: scanState.points.length,
			coverageData: scanState.coverage.toBase64(),
			timestamp: Date.now(),
		} });
	}

	async function saveTileBatch(tiles) {
		if (!tiles.length) return;
		// Use the same saveTiles path as the interceptor for oasis/cropper data.
		// Send as ww-fullscan-tiles so background stores in wwFullScan:{host} too.
		const batches = [];
		for (let i = 0; i < tiles.length; i += 2000) {
			batches.push(tiles.slice(i, i + 2000));
		}
		for (const batch of batches) {
			await chrome.runtime.sendMessage({
				type: "ww-fullscan-tiles",
				host: host(),
				tiles: batch,
			}).catch(() => {});
		}
	}

	async function runScan() {
		const st = scanState;
		if (!st || !st.running) return;

		while (st.index < st.points.length && st.running) {
			const point = st.points[st.index];

			// Skip if the centre is already covered
			if (st.coverage.has(point.x, point.y)) {
				st.index++;
				continue;
			}

			let retries = 0;
			let success = false;

			while (retries < MAX_RETRIES && st.running) {
				try {
					const rawData = await requestChunk(point.x, point.y);
					const payload = typeof rawData === "string" ? JSON.parse(rawData) : rawData;
					const positions = extractPositions(payload);

					// On first response, learn the step and regenerate points if needed
					if (st.index === 0 && !st.stepLearned && positions.length > 10) {
						const step = learnStep(positions);
						if (step !== 30) {
							st.points = generatePoints(step);
						}
						st.stepLearned = true;
					}

					// Mark all received positions as covered
					for (const { x, y } of positions) st.coverage.set(x, y);

					// Also extract full tile data for storage
					const tiles = WWCroppers.mapTiles(payload);
					if (tiles.length) await saveTileBatch(tiles);

					success = true;
					break;
				} catch (err) {
					retries++;
					if (retries < MAX_RETRIES && st.running) {
						await new Promise((r) => setTimeout(r, RETRY_MS));
					}
				}
			}

			st.index++;

			// Periodic status save
			clearTimeout(statusTimer);
			statusTimer = setTimeout(() => saveStatus(), STATUS_SAVE_INTERVAL);

			// Broadcast progress
			chrome.runtime.sendMessage({
				type: "ww-fullscan-progress",
				host: host(),
				covered: st.coverage.count(),
				total: TOTAL,
				running: st.running,
			}).catch(() => {});

			if (st.running && st.index < st.points.length) {
				await new Promise((r) => setTimeout(r, GAP_MS));
			}
		}

		st.running = false;
		await saveStatus();
		chrome.runtime.sendMessage({
			type: "ww-fullscan-progress",
			host: host(),
			covered: st.coverage.count(),
			total: TOTAL,
			running: false,
		}).catch(() => {});
	}

	// Listen for messages from background/popup.
	chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
		if (!msg || typeof msg.type !== "string") return false;

		if (msg.type === "ww-fullscan-start") {
			if (scanState?.running) {
				sendResponse({ error: "Scan already running" });
				return false;
			}
			(async () => {
				const ready = await checkReady();
				if (!ready) {
					sendResponse({ error: "Pan the map once so the scanner can learn the request format." });
					return;
				}
				// Load previous coverage if any
				const key = `wwFullScanStatus:${host()}`;
				const data = await chrome.storage.local.get(key);
				const prev = data[key];
				const coverage = coverageFromBase64(prev?.coverageData);
				scanState = {
					coverage,
					points: generatePoints(30),
					index: 0,
					running: true,
					stepLearned: false,
				};
				sendResponse({ ok: true, running: true, covered: coverage.count(), total: TOTAL });
				runScan();
			})();
			return true;
		}

		if (msg.type === "ww-fullscan-stop") {
			if (scanState) {
				scanState.running = false;
				saveStatus();
			}
			sendResponse({ ok: true, running: false, covered: scanState?.coverage.count() || 0, total: TOTAL });
			return false;
		}

		if (msg.type === "ww-fullscan-status") {
			sendResponse({
				running: Boolean(scanState?.running),
				covered: scanState?.coverage.count() || 0,
				total: TOTAL,
			});
			return false;
		}

		return false;
	});
})();
