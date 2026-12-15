// Reads the weekly Top 10 tables when the player opens the statistics page.
(() => {
	"use strict";
	if (!/^\/statistics\/player\/top10\/?$/.test(location.pathname)) return;
	const raw = [...document.querySelectorAll("#content .top10Wrapper table.top10")].map((table) => ({
		id: table.id,
		rows: [...table.querySelectorAll("tbody tr")].map((tr) => ({
			rank: tr.querySelector("td.ra")?.textContent.trim() ?? "",
			tribe: tr.querySelector("td.tribe i, td.tribe img")?.className ?? "",
			href: tr.querySelector("td.pla a[href]")?.getAttribute("href") ?? "",
			name: tr.querySelector("td.pla a")?.textContent.trim() ?? "",
			value: tr.querySelector("td.val")?.textContent.trim() ?? "",
		})),
	}));
	if (raw.length) chrome.runtime.sendMessage({ type: "ww-top10", raw }).catch(() => {});
})();
