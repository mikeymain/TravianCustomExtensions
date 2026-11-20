import { parseCoordBatch } from '../lib/parsers.js';

// Strip Travian bidi-isolate chars (both raw and encoded) and normalize whitespace.
const BIDI = /[‎‏‪-‮⁦-⁩]/g;
const BIDI_ENTITIES = /&#x(200e|200f|202a|202b|202c|202d|202e|2066|2067|2068|2069);/gi;

function extractLinesFromPaste(text) {
	const cleaned = text.replace(BIDI_ENTITIES, '').replace(BIDI, '');

	// Pre-split on `https` so URLs concatenated without whitespace get separated.
	// Inserts a newline before every `http://` or `https://` that isn't already
	// at the start of the string / on its own line.
	const normalized = cleaned.replace(/(?!^)(?<!\n)(\s*)(https?:\/\/)/g, '\n$2');

	const lines = [];
	// URLs on their own line first (longest-match; stop at whitespace or another http)
	const urlRe = /(?:https?:\/\/|\/karte\.php\?|\/position_details\.php\?)[^\s]+/g;
	let rest = normalized;
	let m;
	while ((m = urlRe.exec(normalized)) !== null) {
		lines.push(m[0]);
		rest = rest.replace(m[0], ' ');
	}
	// Remaining text: find every (x|y), x|y, or x,y pattern
	const coordRe = /\(?\s*(-?\d+)\s*[|,]\s*(-?\d+)\s*\)?/g;
	while ((m = coordRe.exec(rest)) !== null) {
		lines.push(`(${m[1]}|${m[2]})`);
	}
	return lines;
}

export function openAddTargetModal(state) {
	return new Promise(resolve => {
		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		overlay.innerHTML = `
			<div class="modal">
				<h3>Add targets</h3>
				<label>Target type:
					<select class="type-select">
						<optgroup label="Per-village routing (goes into distance buckets / oasis)">
							<option value="inactive">Inactive village</option>
							<option value="village">Active village</option>
							<option value="oasis">Oasis</option>
							<option value="natar">Natars</option>
						</optgroup>
						<optgroup label="Global lists">
							<option value="global:scout">→ Scout list</option>
							<option value="global:wall">→ Wall list</option>
							<option value="global:defended">→ Defended list</option>
							<option value="global:cranny">→ Cranny list</option>
							<option value="global:bigHit">→ Big hit list</option>
							<option value="global:failedScout">→ Failed scout list</option>
							<option value="global:beginnersProtection">→ Beginner's protection</option>
							<option value="global:banned">→ Banned</option>
						</optgroup>
					</select>
				</label>
				<label>Paste coords or URLs (one per line):</label>
				<textarea rows="10" placeholder="(12|-34)&#10;https://.../karte.php?x=80&amp;y=184"></textarea>
				<div class="preview"></div>
				<div class="modal-actions">
					<button class="cancel">Cancel</button>
					<button class="primary confirm">Add</button>
				</div>
			</div>
		`;
		document.body.appendChild(overlay);

		const ta = overlay.querySelector('textarea');
		const preview = overlay.querySelector('.preview');
		const typeSelect = overlay.querySelector('.type-select');

		const updatePreview = () => {
			const { coords, skipped } = parseCoordBatch(ta.value, state.settings.mapSize);
			const villages = Object.keys(state.villages).length;
			preview.textContent = `${coords.length} coords detected` + (skipped ? `, ${skipped} skipped` : '') + (villages ? ` — will route across ${villages} village${villages > 1 ? 's' : ''}` : ' — add a village first to route into lists');
		};

		// Auto-split pastes: every paste that yields at least one coord/URL gets
		// rewritten as one-per-line AND a trailing newline so the user can
		// immediately paste the next target without pressing Enter.
		ta.addEventListener('paste', e => {
			const clip = (e.clipboardData || window.clipboardData)?.getData('text');
			if (!clip) return;
			const lines = extractLinesFromPaste(clip);
			if (lines.length === 0) return; // nothing parseable — browser default
			e.preventDefault();
			const before = ta.value.slice(0, ta.selectionStart);
			const after = ta.value.slice(ta.selectionEnd);
			const sep = before && !before.endsWith('\n') ? '\n' : '';
			const inserted = lines.join('\n') + '\n';
			ta.value = before + sep + inserted + after;
			const cursor = (before + sep + inserted).length;
			ta.setSelectionRange(cursor, cursor);
			updatePreview();
		});

		ta.addEventListener('input', updatePreview);
		updatePreview();

		overlay.querySelector('.cancel').addEventListener('click', () => {
			overlay.remove();
			resolve(null);
		});
		overlay.querySelector('.confirm').addEventListener('click', () => {
			const { coords } = parseCoordBatch(ta.value, state.settings.mapSize);
			overlay.remove();
			resolve({ coords, type: typeSelect.value });
		});
		overlay.addEventListener('click', e => {
			if (e.target === overlay) { overlay.remove(); resolve(null); }
		});
		setTimeout(() => ta.focus(), 0);
	});
}
