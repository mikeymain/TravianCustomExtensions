// Replaces network collection in the local preview with synthetic results.
fetchAllEndpoints = async () => {
	const { state, latest } = window.__preview;
	if (state === "loading") return new Promise(() => {});
	if (state === "error") return { data: null, status: "logged_out" };
	const fresh = { ...latest, timestamp: Date.now(), rankPop: latest.rankPop - 2, rankOff: latest.rankOff - 3 };
	return { data: fresh, status: "ok" };
};
fetchGameStart = async () => null;
if (new URLSearchParams(location.search).get("view") === "hist") {
	window.addEventListener("load", () => setTimeout(() => document.getElementById("tab-hist")?.click(), 300));
}
