// Builds tests/ranktracker-preview.html from the real popup.html with synthetic stubs injected.
// Usage: node tests/create-ranktracker-preview.cjs, then serve the repository root over HTTP.
const fs = require("node:fs");
const path = require("node:path");

const popup = fs.readFileSync(path.join(__dirname, "../extensions/TravianRankTracker/popup.html"), "utf8");
const html = popup
	.replace("<head>", '<head>\n\t\t<base href="../extensions/TravianRankTracker/" />\n\t\t<script src="../../tests/ranktracker-preview-stub.js"></script>')
	.replace('<script src="utils.js"></script>', '<script src="utils.js"></script>\n\t\t<script src="../../tests/ranktracker-preview-after-utils.js"></script>');
if (!html.includes("ranktracker-preview-after-utils.js")) throw new Error("popup.html no longer loads utils.js as expected");
fs.writeFileSync(path.join(__dirname, "ranktracker-preview.html"), html);
console.log("Wrote tests/ranktracker-preview.html");
