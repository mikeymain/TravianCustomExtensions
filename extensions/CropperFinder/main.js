/**
 * main.js — Entry point for CropperFinder.
 * Initializes UI, bridge, loads stored data and settings, triggers initial scan.
 */
(function () {
  function _handleData(data) {
    var changed = 0;
    if (data.croppers && data.croppers.length > 0) {
      changed += CropScanner.addCroppers(data.croppers);
    }
    if (data.oases && data.oases.length > 0) {
      changed += CropScanner.addOases(data.oases);
    }
    if (changed > 0) {
      CropScanner.recalcBonuses();
      CropStorage.save(
        CropScanner.getCroppers({ filter: "all" }),
        CropScanner.getOases(),
      );
      CropUI.render();
    }
  }

  // Throttled seen-blocks save: at most once every 10 seconds
  var _saveSeenTimer = null;
  function _scheduleSaveSeenBlocks(blocks) {
    if (_saveSeenTimer) return;
    _saveSeenTimer = setTimeout(function () {
      _saveSeenTimer = null;
      CropStorage.saveSeenBlocks(blocks);
    }, 10000);
  }

  function init() {
    CropUI.create();

    // Load stored data, settings, and seen blocks in parallel
    Promise.all([
      CropStorage.load(),
      CropStorage.loadSettings(),
      CropStorage.loadSeenBlocks(),
    ]).then(function (results) {
      var stored = results[0];
      var settings = results[1];
      var seenBlocks = results[2];

      if (stored && stored.croppers && stored.croppers.length > 0) {
        CropScanner.addCroppers(stored.croppers);
      }
      if (stored && stored.oases && stored.oases.length > 0) {
        CropScanner.addOases(stored.oases);
        CropScanner.recalcBonuses();
      }

      if (settings) {
        CropUI.applySettings(settings);
      }

      CropBridge.init(_handleData, function (navProgress) {
        CropUI.updateNavProgress(navProgress);
        if (navProgress.seenBlocks && navProgress.seenBlocks.length > 0) {
          _scheduleSaveSeenBlocks(navProgress.seenBlocks);
        }
      });

      // Restore seen blocks into MAIN world before requesting scan
      if (seenBlocks && seenBlocks.length > 0) {
        CropBridge.seedSeenBlocks(seenBlocks);
        CropUI.updateNavProgress({
          checked: 0,
          queued: 0,
          scanning: false,
          seenCount: seenBlocks.length,
          seenBlocks: seenBlocks,
        });
      }

      var delay = Math.round(800 * (0.7 + Math.random() * 0.8));
      setTimeout(function () {
        CropBridge.requestScan();
      }, delay);
    });

    document.addEventListener("_cf_request_rescan", function () {
      CropBridge.requestScan();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
