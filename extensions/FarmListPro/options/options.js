import {
	listProfiles, setActiveHost, deleteProfile, renameProfile,
	resetActiveProfile, clearAllProfiles, getActiveHost,
	loadState, mutate,
} from '../lib/storage.js';

async function loadBridgeSettings() {
	const st = await loadState();
	document.getElementById('oasiscalc-id').value = st.settings?.bridge?.oasisCalcId || '';
}

async function saveBridgeSettings() {
	const id = document.getElementById('oasiscalc-id').value.trim();
	await mutate(st => {
		st.settings.bridge = st.settings.bridge || {};
		st.settings.bridge.oasisCalcId = id || null;
	});
	setBridgeStatus('Saved.');
}

function setBridgeStatus(msg, isErr = false) {
	const el = document.getElementById('bridge-status');
	el.textContent = msg;
	el.style.color = isErr ? 'var(--accent-red)' : 'var(--text-tertiary)';
}

async function testBridge() {
	const id = document.getElementById('oasiscalc-id').value.trim();
	if (!id) { setBridgeStatus('Enter an extension ID first.', true); return; }
	setBridgeStatus('Pinging OasisCalc…');
	try {
		const res = await new Promise((resolve, reject) => {
			chrome.runtime.sendMessage(id, { type: 'oasiscalc:listHosts' }, r => {
				const err = chrome.runtime.lastError;
				if (err) return reject(new Error(err.message));
				resolve(r);
			});
		});
		if (!res?.ok) { setBridgeStatus(`OasisCalc replied: ${res?.error || 'unknown error'}`, true); return; }
		setBridgeStatus(`OK — OasisCalc has data for ${res.hosts.length} host(s): ${res.hosts.join(', ') || '(none yet)'}`);
	} catch (e) {
		setBridgeStatus(`Bridge failed: ${e.message}. Make sure OasisCalc is loaded and its manifest has the externally_connectable bridge.`, true);
	}
}

async function renderScanToggle() {
	const st = await loadState();
	const enabled = st.settings?.reportScanningEnabled !== false;
	const btn = document.getElementById('btn-toggle-scan');
	const status = document.getElementById('scan-status');
	btn.textContent = enabled ? 'Stop scanning reports' : 'Resume scanning reports';
	status.textContent = enabled ? 'Auto-scanning is on.' : 'Auto-scanning is paused.';
}

document.getElementById('btn-toggle-scan').addEventListener('click', async () => {
	await mutate(st => {
		st.settings.reportScanningEnabled = st.settings.reportScanningEnabled === false;
	});
	renderScanToggle();
});

async function render() {
	const root = document.getElementById('profiles');
	const profiles = await listProfiles();
	const active = await getActiveHost();

	if (profiles.length === 0) {
		root.innerHTML = '<p style="color:var(--text-tertiary);">No profiles yet. Open the dashboard while a Travian tab is active to create one.</p>';
		return;
	}

	const table = document.createElement('table');
	table.className = 'profiles-table';
	table.innerHTML = `
		<thead><tr>
			<th></th><th>Server (host)</th>
			<th class="num">Villages</th>
			<th class="num">Targets</th>
			<th class="num">Reports</th>
			<th>Actions</th>
		</tr></thead>
		<tbody></tbody>
	`;
	const tbody = table.querySelector('tbody');

	for (const p of profiles) {
		const tr = document.createElement('tr');
		tr.innerHTML = `
			<td>${p.host === active ? '<span class="active-dot" title="Active">●</span>' : ''}</td>
			<td>${escapeHtml(p.host)}</td>
			<td class="num">${p.villageCount}</td>
			<td class="num">${p.targetCount}</td>
			<td class="num">${p.reportCount}</td>
			<td>
				${p.host !== active ? `<button class="opts-btn act-activate" data-h="${escapeAttr(p.host)}">Activate</button>` : ''}
				<button class="opts-btn act-rename" data-h="${escapeAttr(p.host)}">Rename</button>
				<button class="opts-btn danger act-delete" data-h="${escapeAttr(p.host)}">Delete</button>
			</td>
		`;
		tbody.appendChild(tr);
	}

	root.innerHTML = '';
	root.appendChild(table);

	tbody.querySelectorAll('.act-activate').forEach(b => {
		b.addEventListener('click', async () => {
			await setActiveHost(b.dataset.h);
			render();
		});
	});
	tbody.querySelectorAll('.act-rename').forEach(b => {
		b.addEventListener('click', async () => {
			const next = prompt('New host name for this profile (e.g. ts50.x5.europe.travian.com):', b.dataset.h);
			if (!next || next === b.dataset.h) return;
			await renameProfile(b.dataset.h, next.trim());
			render();
		});
	});
	tbody.querySelectorAll('.act-delete').forEach(b => {
		b.addEventListener('click', async () => {
			if (!confirm(`Delete profile "${b.dataset.h}"? This wipes all of its villages, targets, lists, and reports.`)) return;
			await deleteProfile(b.dataset.h);
			render();
		});
	});
}

document.getElementById('btn-back').addEventListener('click', async () => {
	const url = chrome.runtime.getURL('dashboard/dashboard.html');
	const existing = await chrome.tabs.query({ url });
	if (existing[0]) {
		await chrome.tabs.update(existing[0].id, { active: true });
		await chrome.windows.update(existing[0].windowId, { focused: true });
		const here = await chrome.tabs.getCurrent();
		if (here && here.id !== existing[0].id) chrome.tabs.remove(here.id);
	} else {
		await chrome.tabs.update({ url });
	}
});

document.getElementById('btn-reset-active').addEventListener('click', async () => {
	const active = await getActiveHost();
	if (!active) { alert('No active profile to reset.'); return; }
	if (!confirm(`Reset profile "${active}"? This wipes its villages, targets, lists, and reports but keeps the profile slot.`)) return;
	await resetActiveProfile();
	render();
});

document.getElementById('btn-clear-all').addEventListener('click', async () => {
	if (!confirm('Wipe ALL FarmList Pro data across every profile? Cannot be undone.')) return;
	await clearAllProfiles();
	render();
});

function escapeHtml(s) {
	return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

document.getElementById('btn-save-bridges').addEventListener('click', saveBridgeSettings);
document.getElementById('btn-test-oasiscalc').addEventListener('click', testBridge);

loadBridgeSettings();
renderScanToggle();
render();
