// --- 1. STYLES ---
// Inject a single CSS class that pins the grand-total to the right side of
// the name cell, styled to match Travian's own table typography.
const style = document.createElement("style");
style.textContent = `
    ._ov-t {
        /* Push to the right side of the cell. */
        float: right !important;
        margin-right: 0px !important;

        /* Visual styling to match Travian's table cells. */
        font-family: Arial, Helvetica, sans-serif !important;
        font-size: 13px !important;
        color: #e0e2e8 !important;
        cursor: default !important;
    }
`;
(document.head || document.documentElement).appendChild(style);

// --- 2. CALCULATION LOGIC ---
// For each village row on the resources/production statistics page,
// sum wood+clay+iron+crop and inject the total into the name cell.
function calculateVillageSums() {
	// --- SAFETY GUARD ---
	// Only run on the resources or production tabs. Match the FINAL path
	// segment, not a substring — sibling routes like
	// /statistics/resources/warehouse (which is NOT the resources summary)
	// would otherwise slip through a naive includes() check.
	const lastSeg = (
		window.location.pathname.split("/").filter(Boolean).pop() || ""
	).toLowerCase();
	const isProduction = lastSeg === "production";
	const isResources = lastSeg === "resources";
	if (!isResources && !isProduction) return;

	const rows = document.querySelectorAll("tr");

	rows.forEach((row) => {
		// The production page has a "Sum" footer row that already shows the
		// grand total — don't double-display on it. The resources page has
		// no such row, so we don't skip there.
		const isSumRow = row.innerText.trim().startsWith("Sum");
		if (isProduction && isSumRow) return;

		const cells = row.querySelectorAll("td");

		// Resource rows have Name + 4 resource columns + others. Anything
		// with fewer columns isn't a data row (header, separator, etc).
		if (cells.length < 5) return;

		let rowSum = 0;
		let isReady = true;

		// Columns 1-4 are Wood, Clay, Iron, Crop (column 0 is the village name).
		for (let i = 1; i <= 4; i++) {
			const text = cells[i].innerText.trim();

			// Travian shows "..." while values are still loading. Bail and
			// wait for the next observer fire.
			if (text.includes("...")) {
				isReady = false;
				break;
			}

			const numericText = text.replace(/[^\d]/g, "");

			// A non-empty cell with no digits means we're looking at a header
			// row that snuck past the column-count check. Skip it.
			if (text.length > 0 && numericText.length === 0) {
				isReady = false;
				break;
			}

			rowSum += parseInt(numericText) || 0;
		}

		if (!isReady || rowSum === 0) return;

		const nameCell = cells[0];
		let display = nameCell.querySelector("._ov-t");

		// Create the display span the first time, reuse it on subsequent updates.
		if (!display) {
			display = document.createElement("span");
			display.className = "_ov-t";
			nameCell.appendChild(display);
		}

		// toLocaleString() respects the player's browser locale, so the
		// thousands separator matches the rest of the page (1,234,567 / 1.234.567).
		const totalString = rowSum.toLocaleString();
		if (display.innerText !== totalString) {
			display.innerText = totalString;
		}
	});
}

// --- 3. CHANGE DETECTION ---
// Run once immediately, then re-run after every relevant DOM mutation.
calculateVillageSums();

// Debounce so we batch quick bursts of mutations (e.g. all four resource
// columns updating in the same tick) into a single recalculation.
let debounceTimer = null;
const observer = new MutationObserver(() => {
	clearTimeout(debounceTimer);
	debounceTimer = setTimeout(calculateVillageSums, 150);
});

function start() {
	// characterData:true is critical here — Travian updates resource values
	// by mutating existing text nodes (not by swapping cells), so a plain
	// childList observer misses every in-place update.
	observer.observe(document.body, {
		childList: true,
		subtree: true,
		characterData: true,
	});
}

if (document.body) {
	start();
} else {
	window.addEventListener("DOMContentLoaded", start);
}

// Clean up timers and observer when the player navigates away.
window.addEventListener("pagehide", () => {
	observer.disconnect();
	clearTimeout(debounceTimer);
});
