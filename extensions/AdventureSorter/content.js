(() => {
  const parseDistance = (text) => {
    const cleaned = text.replace(/[‭‬‮‎‏]/g, '');
    const match = cleaned.match(/(\d+(?:\.\d+)?)/);
    return match ? parseFloat(match[1]) : Infinity;
  };

  const sortAdventures = () => {
    const table = document.querySelector('table.adventureList');
    if (!table) return false;
    if (table.dataset.advSorted === '1') return true;

    const parent = table.querySelector('tbody') || table;
    const rows = Array.from(parent.children).filter((el) => el.tagName === 'TR');
    const adventureRows = rows.filter((row) => row.querySelector('td.distance'));
    if (adventureRows.length < 2) {
      table.dataset.advSorted = '1';
      return true;
    }

    adventureRows
      .map((row) => ({ row, dist: parseDistance(row.querySelector('td.distance').textContent) }))
      .sort((a, b) => a.dist - b.dist)
      .forEach(({ row }) => parent.appendChild(row));

    table.dataset.advSorted = '1';
    table.classList.add('adv-sorted');
    return true;
  };

  if (!sortAdventures()) {
    const observer = new MutationObserver(() => {
      if (sortAdventures()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 10000);
  }
})();
