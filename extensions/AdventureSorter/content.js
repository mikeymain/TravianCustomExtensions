(() => {
  const parseDistance = (text) => {
    const cleaned = text.replace(/[‭‬‮‎‏]/g, '');
    const match = cleaned.match(/(\d+(?:[.,]\d+)?)/);
    return match ? parseFloat(match[1].replace(',', '.')) : Infinity;
  };

  const sortAdventures = () => {
    const table = document.querySelector('table.adventureList');
    if (!table) return false;
    if (table.dataset.advSorted === '1') return true;

    const parent = table.querySelector('tbody') || table;
    const adventureRows = Array.from(parent.children).filter(
      (el) => el.tagName === 'TR' && el.querySelector('td.distance'),
    );
    // Rows may still be rendering; keep watching until there is something to sort.
    if (adventureRows.length < 2) return false;

    // Sort in place so other rows (headers, footers) keep their position.
    const anchor = document.createComment('');
    parent.insertBefore(anchor, adventureRows[0]);
    adventureRows
      .map((row) => ({ row, dist: parseDistance(row.querySelector('td.distance').textContent) }))
      .sort((a, b) => a.dist - b.dist)
      .forEach(({ row }) => parent.insertBefore(row, anchor));
    anchor.remove();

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
