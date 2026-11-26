// Options-page panel registry. A merged module that needs its own settings UI
// (formerly its popup) registers a tab here; it is built before options.js
// runs, so the shared tab/keyboard logic picks it up automatically.
//
//   TravianQoL.options.addPanel({
//     id: 'night-mode',            // -> data-tab / #tab-night-mode
//     label: 'Night mode',
//     title: 'Night mode',         // optional panel heading
//     render(container) { ... },   // fill the panel body
//   });
//
// Load panel scripts after this file and before options.js (see options.html).
(function () {
	const ns = (window.TravianQoL = window.TravianQoL || {});
	const options = (ns.options = ns.options || {});
	const added = new Set();

	options.addPanel = function addPanel(panel) {
		if (!panel || !panel.id || typeof panel.render !== 'function' || added.has(panel.id)) return;
		const nav = document.querySelector('.tabs');
		const stage = document.querySelector('.stage');
		if (!nav || !stage) return;
		added.add(panel.id);

		const btn = document.createElement('button');
		btn.id = `tabbtn-${panel.id}`;
		btn.className = 'tabs__item';
		btn.dataset.tab = panel.id;
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-selected', 'false');
		btn.setAttribute('aria-controls', `tab-${panel.id}`);
		btn.tabIndex = -1;
		const span = document.createElement('span');
		span.textContent = panel.label || panel.id;
		btn.appendChild(span);
		nav.appendChild(btn);

		const section = document.createElement('section');
		section.id = `tab-${panel.id}`;
		section.className = 'panel';
		section.setAttribute('role', 'tabpanel');
		section.setAttribute('aria-labelledby', btn.id);
		section.tabIndex = 0;
		if (panel.title) {
			const head = document.createElement('header');
			head.className = 'panel__head';
			const h = document.createElement('h2');
			h.className = 'panel__title';
			h.textContent = panel.title;
			head.appendChild(h);
			section.appendChild(head);
		}
		const body = document.createElement('div');
		body.className = 'panel__body';
		section.appendChild(body);
		stage.appendChild(section);

		try {
			panel.render(body);
		} catch (err) {
			console.error(`[TravianQoL] panel ${panel.id} failed`, err);
		}
	};
})();
