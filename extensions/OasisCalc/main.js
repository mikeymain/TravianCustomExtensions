/**
 * main.js — Entry point: initialise the panel when on the map page
 */
if (location.pathname.includes("karte.php") || location.pathname === "/map") {
  applyServerTroopData();
  _loadCoverage();
  createUI();
}
