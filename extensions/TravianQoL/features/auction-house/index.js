// Auction house: passive price history, timing and bid tracking on the hero
// auction pages. Reads the DOM the user already has open. No network, no
// clicks, no polling. Globals used at run time: TravianQoLAuction (core),
// TravianQoLAuctionStore, TravianQoLAuctionStats, TravianQoLAuctionPersist (persist.js),
// TravianQoLAuctionPanel (panel.js).
(function () {
  const TAB_STORAGE_KEY = 'travianQoL.auctionTab';
  const OWN_SELECTOR = '[class*="tqol-ah"]';
  const TIMER_SELECTOR = '.timerReact';
  const DEBOUNCE_MS = 400;
  const SAVE_INTERVAL_MS = 5000;
  const DEFAULT_TAB = 'prices';
  const TABS = [
    { id: 'prices', label: 'Prices' },
    { id: 'activity', label: 'Activity' },
    { id: 'mine', label: 'My bids' },
  ];

  let active = false;
  let observer = null;
  let debounceTimer = null;
  let saveTimer = null;
  let dirty = false;
  let lastSaveAt = 0;
  let loaded = null; // { host, state } once storage has been read
  let loading = null; // callbacks queued while storage is being read
  let selectedTab = DEFAULT_TAB;
  let selectedItem = '';
  let renderedSig = null;
  let panel = null;
  let panelBody = null;
  let tabButtons = [];
  // Tabs switched off in the options; every tab starts off until its toggle inits.
  const disabledTabs = new Set(TABS.map((tab) => tab.id));
  let pagehideListener = null;

  const P = () => globalThis.TravianQoLAuctionPersist;

  function apis() {
    const core = globalThis.TravianQoLAuction;
    const store = globalThis.TravianQoLAuctionStore;
    const stats = globalThis.TravianQoLAuctionStats;
    const panelApi = globalThis.TravianQoLAuctionPanel;
    return core && store && stats && panelApi && P() ? { core, store, stats, panel: panelApi } : null;
  }

  // ---- DOM ownership and mutation filter ----------------------------------

  function elementOf(node) {
    return node.nodeType === 1 ? node : node.parentElement;
  }

  function isOwn(node) {
    const element = elementOf(node);
    return !!(element && element.closest(OWN_SELECTOR));
  }

  function inTimer(node) {
    const element = elementOf(node);
    return !!(element && element.closest(TIMER_SELECTOR));
  }

  // Our own inserts are ignored (no loop). Removals always count, so a chip
  // React wipes out gets re-appended on the next run.
  function isRelevant(record) {
    if (isOwn(record.target)) return false;
    if (record.removedNodes.length > 0) return true;
    return Array.from(record.addedNodes).some((node) => !isOwn(node));
  }

  function schedule() {
    if (debounceTimer) return; // a pending run covers this change; never starve it
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      run();
    }, DEBOUNCE_MS);
  }

  // Live countdowns (.timerReact) change every second; they never trigger a run.
  function onMutations(records) {
    if (records.some((record) => !inTimer(record.target) && isRelevant(record))) schedule();
  }

  function onVisibility() {
    if (!document.hidden) schedule();
  }

  // ---- storage: in-memory cache per host, throttled merged writes ---------

  // Stops quietly when the extension context is gone (reloaded or updated).
  function stopQuietly() {
    active = false;
    observer?.disconnect();
    observer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  function withState(callback) {
    const host = location.host;
    if (loaded && loaded.host === host) {
      callback(loaded);
      return;
    }
    if (loading) {
      loading.push(callback);
      return;
    }
    loading = [callback];
    P().read((all, err) => {
      const waiting = loading || [];
      loading = null; // on failure the next run retries
      if (err) {
        if (err.thrown) stopQuietly();
        return;
      }
      if (!active) return; // destroyed while storage was being read
      loaded = { host, state: P().validate(all[host]) };
      waiting.forEach((next) => next(loaded));
    });
  }

  function markDirty() {
    dirty = true;
    if (saveTimer) return;
    const wait = Math.max(0, SAVE_INTERVAL_MS - (Date.now() - lastSaveAt));
    saveTimer = setTimeout(flush, wait);
  }

  // Merged async write. The local state is read at callback time, so changes made
  // while the write was in flight are kept.
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty || !loaded) return;
    dirty = false;
    lastSaveAt = Date.now();
    const host = loaded.host;
    const snapshot = loaded.state;
    const current = () => (loaded && loaded.host === host ? loaded.state : snapshot);
    P().save(host, current, (merged, err) => {
      if (err) {
        if (err.thrown) stopQuietly();
        else markDirty(); // write failed: keep the change and retry on the next save
        return;
      }
      if (loaded && loaded.host === host) loaded.state = merged;
    });
  }

  // Synchronous merged write for pagehide, where an async write may never finish.
  function flushSync() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty || !loaded) return;
    const merged = P().saveSync(loaded.host, loaded.state);
    if (!merged) return;
    dirty = false;
    loaded.state = merged;
  }

  // Panel content signature: what the panel shows, not live countdown data.
  function panelSig(state) {
    const mine = Object.entries(state.mine).map(([key, bid]) => [key, bid.state, bid.price]);
    return JSON.stringify([
      state.sales.length, P().latestAt(state.sales), state.supply.length, mine,
      Object.keys(state.names).length, selectedTab, selectedItem,
    ]);
  }

  // ---- tab selection ------------------------------------------------------

  function visibleTabs() {
    return TABS.filter((tab) => !disabledTabs.has(tab.id));
  }

  // Re-render after a tab toggle changes.
  function refreshTabs() {
    renderedSig = null;
    if (active && loaded) renderPanel(loaded.state, Date.now());
  }

  // chrome.storage, not localStorage: the game page can read its own origin's localStorage.
  function loadTab() {
    try {
      chrome.storage.local.get(TAB_STORAGE_KEY, (res) => {
        const saved = res?.[TAB_STORAGE_KEY];
        if (chrome.runtime?.lastError || !active || !visibleTabs().some((tab) => tab.id === saved) || saved === selectedTab) return;
        selectedTab = saved;
        renderedSig = null;
        if (loaded) renderPanel(loaded.state, Date.now());
      });
    } catch (err) {
      stopQuietly(); // extension context gone
    }
  }

  function saveTab(id) {
    try {
      chrome.storage.local.set({ [TAB_STORAGE_KEY]: id });
    } catch (err) {
      stopQuietly(); // extension context gone
    }
  }

  // ---- inline chips -------------------------------------------------------

  function findBadge(cell, kind) {
    return Array.from(cell.querySelectorAll('.tqol-ah-badge')).find((b) => b.dataset.kind === kind) || null;
  }

  // spec: { text, variant, title } or null to remove the chip.
  function setBadge(cell, kind, spec) {
    const existing = findBadge(cell, kind);
    if (!spec) {
      if (existing) existing.remove();
      return;
    }
    const badge = existing || document.createElement('span');
    if (!existing) {
      badge.dataset.kind = kind;
      cell.appendChild(badge);
    }
    const className = `tqol-ah-badge ${spec.variant}`;
    if (badge.className !== className) badge.className = className;
    if (badge.textContent !== spec.text) badge.textContent = spec.text;
    if (spec.title) badge.title = spec.title;
    else badge.removeAttribute('title');
  }

  // The matched "mine" entry for a live list row, allowing +-1 minute like the store.
  function mineFor(state, row, api) {
    const key = api.core.auctionKey(row);
    if (!key || !state || !state.mine) return null;
    const parts = key.split('|');
    const minute = Number(parts.pop());
    const prefix = parts.join('|');
    for (const delta of [0, -1, 1]) {
      const found = state.mine[`${prefix}|${minute + delta}`];
      if (found) return found;
    }
    return null;
  }

  function decorateList(tr, cell, state, now, api) {
    const row = api.core.parseListRow(tr, now);
    if (!row) return;
    const { fmt, pct } = api.panel;
    setBadge(cell, 'unit', row.qty > 1 ? { text: `${fmt(row.unit)}/u`, variant: 'tqol-ah-unit' } : null);
    const stack = api.stats.stackSummary(state, row.type, row.qty, now);
    const amount = row.qty > 1 ? ` x${row.qty}` : '';
    const avg = stack ? fmt(stack.mean) : '-';
    const perUnit = stack ? fmt(stack.perUnit) : '-';
    setBadge(cell, 'avg', {
      text: row.qty > 1 ? `Avg${amount} ${avg} (${perUnit}/u)` : `Avg ${avg}`,
      variant: 'tqol-ah-median',
      title: stack ? `${stack.n} sales${amount} · ${fmt(stack.p25)}-${fmt(stack.p75)}` : null,
    });
    const msLeft = row.endsAt === null ? null : row.endsAt - now;
    const verdict = api.stats.verdict(row.price, stack, msLeft);
    setBadge(cell, 'verdict', verdict
      ? { text: pct(verdict.pct), variant: `tqol-ah-${verdict.label}`, title: `Median${amount} ${fmt(stack.median)}` }
      : null);
    let bid = null;
    if (row.bidder === 'self' && !row.finished) bid = { text: 'Leading', variant: 'tqol-ah-leading' };
    else if (mineFor(state, row, api)?.state === 'outbid') bid = { text: 'Outbid', variant: 'tqol-ah-outbid' };
    setBadge(cell, 'bid', bid);
  }

  function decorateGroup(tr, cell, state, now, api) {
    const group = api.core.parseGroupRow(tr, now);
    if (!group) return;
    const summary = api.stats.summary(state, group.type, now);
    setBadge(cell, 'median', {
      text: summary ? `Median ${api.panel.fmt(summary.median)}/u` : 'Median -',
      variant: 'tqol-ah-median',
    });
  }

  function decorate(root, state, now, api) {
    root.querySelectorAll('table').forEach((table) => {
      const kind = api.core.tableKind(table);
      table.querySelectorAll('tbody tr').forEach((tr) => {
        const cell = tr.querySelector('td.itemInformation');
        if (!cell) return;
        if (kind === 'list') decorateList(tr, cell, state, now, api);
        else if (kind === 'group') decorateGroup(tr, cell, state, now, api);
      });
    });
  }

  // ---- panel --------------------------------------------------------------

  function onTabClick(event) {
    selectedTab = event.currentTarget.dataset.tab;
    saveTab(selectedTab);
    renderedSig = null;
    if (loaded) renderPanel(loaded.state, Date.now());
  }

  function buildPanel(api) {
    const { el } = api.panel;
    const node = el('div', 'tqol-ah-panel');
    const tabs = el('div', 'tqol-ah-tabs');
    tabs.setAttribute('role', 'tablist');
    tabButtons = TABS.map((tab) => {
      const button = el('button', 'tqol-ah-tab', tab.label);
      button.type = 'button';
      button.dataset.tab = tab.id;
      button.setAttribute('role', 'tab');
      button.addEventListener('click', onTabClick);
      tabs.appendChild(button);
      return button;
    });
    panelBody = el('div', 'tqol-ah-body');
    node.append(tabs, panelBody);
    panel = node;
  }

  // Inserts the panel once after the wrapper of the last game table; re-inserts it if removed.
  function ensurePanel(root, api) {
    const tables = [...root.querySelectorAll('table')].filter((t) => !panel?.contains(t));
    const anchor = tables[tables.length - 1]?.parentElement;
    if (!anchor) return false;
    if (!panel) buildPanel(api);
    // React keeps our node when it re-renders a tab, so re-anchor it, not only when detached.
    if (panel.previousElementSibling !== anchor) anchor.after(panel);
    return true;
  }

  function renderPanel(state, now) {
    const api = apis();
    if (!panel || !api) return;
    const visible = visibleTabs();
    panel.style.display = visible.length ? '' : 'none';
    if (!visible.length) return;
    if (!visible.some((tab) => tab.id === selectedTab)) selectedTab = visible[0].id;
    tabButtons.forEach((button) => {
      button.style.display = disabledTabs.has(button.dataset.tab) ? 'none' : '';
      button.setAttribute('aria-selected', String(button.dataset.tab === selectedTab));
    });
    const sig = panelSig(state);
    if (sig === renderedSig) return;
    renderedSig = sig;
    api.panel.renderTab(panelBody, selectedTab, {
      state,
      now,
      item: selectedItem,
      onItem(value) {
        selectedItem = value;
        renderedSig = null;
        renderPanel(state, Date.now());
      },
    });
  }

  // ---- run ----------------------------------------------------------------

  function run() {
    const api = apis();
    if (!active || !api || document.hidden || !location.pathname.startsWith('/auctions')) return;
    const root = document.querySelector('#auctions');
    if (!root) return;
    withState((cache) => {
      if (!active) return; // destroyed while storage was being read
      const now = Date.now();
      const page = api.core.readPage(root, location.pathname, now);
      if (page.view === null) return;
      const before = P().saveSig(cache.state);
      cache.state = api.store.ingest(cache.state, { ...page, hidden: document.hidden }, now);
      if (P().saveSig(cache.state) !== before) markDirty();
      decorate(root, cache.state, now, api);
      if (ensurePanel(root, api)) renderPanel(cache.state, now);
    });
  }

  function init() {
    if (active) return;
    active = true;
    selectedTab = DEFAULT_TAB;
    loadTab();
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true, subtree: true });
    pagehideListener = () => flushSync();
    window.addEventListener('pagehide', pagehideListener);
    document.addEventListener('visibilitychange', onVisibility);
    schedule();
  }

  function destroy() {
    active = false;
    observer?.disconnect();
    observer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    if (pagehideListener) window.removeEventListener('pagehide', pagehideListener);
    pagehideListener = null;
    document.removeEventListener('visibilitychange', onVisibility);
    flush(); // save before the in-memory cache is dropped
    loaded = null;
    loading = null;
    panel = null;
    panelBody = null;
    tabButtons = [];
    renderedSig = null;
    document.querySelectorAll(OWN_SELECTOR).forEach((node) => node.remove());
  }

  window.TravianQoL.register({
    id: 'auction-house',
    label: 'Auction house',
    description: 'Price history, timing and bid tracking on the hero auction pages.',
    init,
    destroy,
  });

  // One toggle per panel tab.
  for (const tab of TABS) {
    window.TravianQoL.register({
      id: `auction-house-${tab.id}`,
      label: `Auction house: ${tab.label}`,
      description: `Shows the ${tab.label} tab in the auction house panel.`,
      init() {
        disabledTabs.delete(tab.id);
        refreshTabs();
      },
      destroy() {
        disabledTabs.add(tab.id);
        refreshTabs();
      },
    });
  }
})();
