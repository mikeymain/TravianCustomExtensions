import { parseCoordBatch } from '../lib/parsers.js';

export function openAddTargetModal(state) {
	return new Promise(resolve => {
		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		overlay.innerHTML = `
			<div class="modal">
				<h3>Add targets</h3>
				<label>Target type:
					<select class="type-select">
						<option value="inactive">Inactive village</option>
						<option value="village">Active village</option>
						<option value="oasis">Oasis</option>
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
