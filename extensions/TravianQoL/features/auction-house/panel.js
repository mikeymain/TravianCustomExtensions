// Auction house panel: renders the Prices, Activity and My bids tabs into a
// body element. Global: TravianQoLAuctionPanel. Reads TravianQoLAuctionStats at
// run time. DOM is built with createElement and textContent only.
(function () {
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // getDay() values, Monday first
  const HOURS = 24;
  const STATE_LABEL = { leading: 'Leading', outbid: 'Outbid', won: 'Won', lost: 'Lost', unknown: 'Ended' };
  const ACTIVE_STATES = ['leading', 'outbid'];

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString() : '-');
  const pct = (v) => {
    if (!Number.isFinite(v)) return '-';
    return `${v >= 0 ? '+' : '-'}${Math.round(Math.abs(v) * 100)}%`;
  };
  const stamp = (ms) => {
    const d = new Date(ms);
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  // 2024-01-01 was a Monday; day 1 maps to it, so (day + 6) % 7 gives Monday-first offsets.
  const dayName = (day) =>
    new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2024, 0, 1 + ((day + 6) % 7)));
  const clear = (node) => {
    while (node.firstChild) node.removeChild(node.firstChild);
  };
  const emptyState = () => el('div', 'tqol-ah-empty', 'No data yet');

  function table(headers, rows) {
    const head = el('tr');
    headers.forEach((text) => head.appendChild(el('th', '', text)));
    const thead = el('thead');
    thead.appendChild(head);
    const tbody = el('tbody');
    rows.forEach((cells) => {
      const tr = el('tr');
      cells.forEach((text) => tr.appendChild(el('td', '', text)));
      tbody.appendChild(tr);
    });
    const node = el('table', 'tqol-ah-table');
    node.append(thead, tbody);
    return node;
  }

  function stackCells(s) {
    if (!s) return ['-', '-', '-', '-', '-', '-'];
    return [String(s.n), fmt(s.mean), fmt(s.perUnit), `${fmt(s.p25)}-${fmt(s.p75)}`, pct(s.trend), fmt(s.last)];
  }

  function itemCategory(name) {
    const item = name.toLowerCase();
    if (/club|hatchet|axe|sword|mace|lance|spear|staff|bow|crossbow|hammer|dagger/.test(item)) return 'Weapons';
    if (/helmet|helm/.test(item)) return 'Helmet';
    if (/boot|shoe/.test(item)) return 'Boots';
    if (/armor|armour|breastplate|chainmail|cuirass|tunic/.test(item)) return 'Chest';
    if (/bucket|shield|offhand/.test(item)) return 'Offhand';
    if (/book|cage|ointment|bandage|scroll|tablet/.test(item)) return 'Consumables';
    return 'Other';
  }

  function prices({ state, now }) {
    const stats = globalThis.TravianQoLAuctionStats;
    const stacks = stats.stacksSeen(state, now);
    if (!stacks.length) return emptyState();
    const rows = stacks.map((st) => {
      const s = st.qty ? stats.stackSummary(state, st.type, st.qty, now, 30) : null;
      const label = st.qty > 1 ? `${st.name} x${st.qty}` : st.name;
      const category = itemCategory(st.name);
      return { category, row: [label, ...stackCells(s)], name: st.name, qty: st.qty || 0 };
    }).sort((a, b) => {
      const order = ['Weapons', 'Helmet', 'Chest', 'Boots', 'Offhand', 'Consumables', 'Other'];
      return order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name) || a.qty - b.qty;
    })
      .map(({ row }) => row);
    return table(['Item', 'Sales', 'Avg', 'Per unit', 'Range (p25-p75)', '24h trend', 'Last'], rows);
  }

  function tone(priceIndex) {
    if (!Number.isFinite(priceIndex)) return 'tqol-ah-cell-none';
    if (priceIndex < 1) return 'tqol-ah-cell-low';
    if (priceIndex > 1) return 'tqol-ah-cell-high';
    return 'tqol-ah-cell-fair';
  }

  function cellTitle(c) {
    const bids = c.bids == null ? '-' : fmt(c.bids);
    return `Sales ${c.sales}, Bids ${bids}, Supply ${fmt(c.supply)}, Views ${c.views}`;
  }

  function heatmap(grid) {
    const map = el('div', 'tqol-ah-heat');
    const head = el('div', 'tqol-ah-row');
    head.appendChild(el('span', 'tqol-ah-day'));
    for (let h = 0; h < HOURS; h += 1) head.appendChild(el('span', 'tqol-ah-hour', h));
    map.appendChild(head);
    WEEK_ORDER.forEach((day) => {
      const row = el('div', 'tqol-ah-row');
      row.appendChild(el('span', 'tqol-ah-day', dayName(day)));
      for (let h = 0; h < HOURS; h += 1) {
        const c = grid[day][h];
        const cell = el('span', `tqol-ah-cell ${tone(c.priceIndex)}`);
        cell.title = cellTitle(c);
        row.appendChild(cell);
      }
      map.appendChild(row);
    });
    return map;
  }

  function bestLine(label, cells) {
    const list = cells.map((c) => `${dayName(c.d)} ${pad(c.h)}h`).join(', ');
    return el('div', 'tqol-ah-best', `${label}: ${list || '-'}`);
  }

  function option(value, text) {
    const node = el('option', '', text);
    node.value = value;
    return node;
  }

  function activity({ state, now, item, onItem }) {
    const stats = globalThis.TravianQoLAuctionStats;
    const wrap = el('div', 'tqol-ah-activity');
    const select = el('select', 'tqol-ah-select');
    select.appendChild(option('', 'All items'));
    stats.itemsSeen(state, now).forEach((entry) => select.appendChild(option(entry.type, entry.name)));
    select.value = item || '';
    select.addEventListener('change', () => onItem(select.value));
    const grid = stats.hourGrid(state, item || null, now);
    const best = stats.bestTimes(grid);
    wrap.append(select, heatmap(grid), bestLine('Buy', best.buy), bestLine('Sell', best.sell));
    return wrap;
  }

  function mine({ state, now }) {
    const m = globalThis.TravianQoLAuctionStats.myBids(state, now);
    const wrap = el('div', 'tqol-ah-mine');
    wrap.appendChild(el('div', 'tqol-ah-totals',
      `Won ${m.won} · Lost ${m.lost} · Spent ${fmt(m.spent)} · vs market ${pct(m.vsMarket)}`));
    const rows = m.active.concat(m.done).map((bid) => {
      const active = ACTIVE_STATES.includes(bid.state);
      return [
        bid.name,
        String(bid.qty),
        STATE_LABEL[bid.state] || bid.state,
        fmt(bid.price),
        stamp(bid.endsAt ?? bid.lastAt),
      ];
    });
    wrap.appendChild(rows.length
      ? table(['Item', 'Qty', 'State', 'Price', 'Ends/Ended'], rows)
      : emptyState());
    return wrap;
  }

  const BUILDERS = { prices, activity, mine };

  // ctx: { state, now, item, onItem(value) }
  function renderTab(body, tab, ctx) {
    clear(body);
    const build = BUILDERS[tab] || prices;
    body.appendChild(build(ctx));
  }

  globalThis.TravianQoLAuctionPanel = { renderTab, el, fmt, pct };
})();
