// Auction house storage. The whole travianQoL.auctions object lives in
// chrome.storage.local, keyed by host. Writes re-read the object and merge, so
// two open game tabs do not overwrite each other. Global: TravianQoLAuctionPersist.
// Reads TravianQoLAuctionStore at run time. Every chrome.* call is guarded:
// failures come back as (null, err) where err.thrown marks a synchronous throw
// (extension context gone after a reload).
(function () {
  const STORAGE_KEY = 'travianQoL.auctions';
  const STATE_VERSION = 1;

  let lastAll = {}; // last full object seen in storage, used by the synchronous pagehide write

  const store = () => globalThis.TravianQoLAuctionStore;
  const list = (value) => (Array.isArray(value) ? value : []);

  // Runs action(finish). A synchronous throw becomes finish(null, { thrown: true }),
  // unless the callback itself already ran (then its error is not ours to hide).
  function guarded(callback, action) {
    let settled = false;
    const finish = (value, err) => {
      settled = true;
      callback(value, err);
    };
    try {
      action(finish);
    } catch (err) {
      if (settled) throw err;
      callback(null, { thrown: true, cause: err });
    }
  }

  // A stored host entry that is not a v1 object is treated as empty.
  function validate(state) {
    const valid = state && typeof state === 'object' && !Array.isArray(state) && state.v === STATE_VERSION;
    return valid ? { ...store().empty(), ...state } : store().empty();
  }

  function unionBy(a, b, keyOf) {
    const byKey = new Map();
    [...list(a), ...list(b)].forEach((item) => byKey.set(keyOf(item), item)); // later (local) wins
    return [...byKey.values()];
  }

  function mergeViews(a, b) {
    const out = {};
    Object.keys({ ...a, ...b }).forEach((key) => {
      out[key] = Math.max(a[key] || 0, b[key] || 0);
    });
    return out;
  }

  const saleKey = (sale) => `${sale.type}|${sale.qty}|${sale.price}|${sale.at}`;
  const supplyKey = (snapshot) => `${snapshot.type}|${snapshot.at}`;

  // Keeps one entry per sig, the one with the newest at.
  function unionSettled(a, b) {
    const bySig = new Map();
    [...list(a), ...list(b)].forEach((entry) => {
      const kept = bySig.get(entry.sig);
      if (!kept || entry.at > kept.at) bySig.set(entry.sig, entry);
    });
    return [...bySig.values()];
  }

  // Merges the stored host state (remote) with this tab's state (local), then prunes.
  function merge(remoteIn, localIn, now) {
    const remote = validate(remoteIn);
    const local = validate(localIn);
    const merged = {
      v: STATE_VERSION,
      lastViewAt: Math.max(remote.lastViewAt || 0, local.lastViewAt || 0),
      names: { ...remote.names, ...local.names },
      live: { ...remote.live, ...local.live },
      sales: unionBy(remote.sales, local.sales, saleKey),
      supply: unionBy(remote.supply, local.supply, supplyKey),
      views: mergeViews(remote.views || {}, local.views || {}),
      mine: { ...remote.mine, ...local.mine },
      sold: { ...remote.sold, ...local.sold },
      settled: unionSettled(remote.settled, local.settled),
    };
    return store().prune(merged, now);
  }

  function latestAt(items) {
    return list(items).reduce((max, item) => Math.max(max, item.at || 0), 0);
  }

  // Fields that are saved. Live-auction churn alone does not make a state dirty.
  function saveSig(state) {
    return JSON.stringify([
      latestAt(state.sales), state.sales.length, state.supply.length,
      Object.keys(state.names).length, state.views, state.mine, state.sold,
    ]);
  }

  // Calls back (all, null) or (null, err).
  function read(callback) {
    guarded(callback, (finish) => {
      chrome.storage.local.get(STORAGE_KEY, (res) => {
        const lastError = chrome.runtime?.lastError;
        if (lastError) {
          finish(null, lastError);
          return;
        }
        const all = res?.[STORAGE_KEY];
        lastAll = all && typeof all === 'object' ? all : {};
        finish(lastAll, null);
      });
    });
  }

  function write(all, merged, callback) {
    guarded(callback, (finish) => {
      chrome.storage.local.set({ [STORAGE_KEY]: all }, () => {
        const lastError = chrome.runtime?.lastError;
        if (lastError) {
          finish(null, lastError);
          return;
        }
        lastAll = all;
        finish(merged, null);
      });
    });
  }

  // Re-reads storage, merges localState() (read at callback time) into the host entry,
  // writes the whole object. Calls back (merged, null) or (null, err).
  function save(host, localState, callback) {
    read((all, err) => {
      if (err) {
        callback(null, err);
        return;
      }
      const merged = merge(all[host], localState(), Date.now());
      write({ ...all, [host]: merged }, merged, callback);
    });
  }

  // Synchronous write for pagehide: no read, merges with the last object seen.
  // Returns the merged state, or null if the write threw.
  function saveSync(host, state) {
    try {
      const merged = merge(lastAll[host], state, Date.now());
      const all = { ...lastAll, [host]: merged };
      chrome.storage.local.set({ [STORAGE_KEY]: all });
      lastAll = all;
      return merged;
    } catch (err) {
      return null;
    }
  }

  globalThis.TravianQoLAuctionPersist = {
    STORAGE_KEY,
    validate,
    merge,
    latestAt,
    saveSig,
    read,
    save,
    saveSync,
    guarded,
  };
})();
