// constants.js - Centralized configuration

export const ELEMENT_IDS = {
  FILTERS_INJECTED: "gt-ext-filters-injected",
  COORDS_INPUT: "gt-ext-coords",
  MIN_RANGE: "gt-ext-min-range",
  MAX_POP_1D: "gt-ext-max-pop-1d",
  ALLIANCE_MODE: "gt-ext-alliance-mode",
  ALLIANCE_INPUT: "gt-ext-alliance",
  APPLY_FILTERS: "gt-ext-apply-filters",
  RESET_FILTERS: "gt-ext-reset-filters",
  FILTER_STATUS: "gt-ext-filter-status",
  AUTOMATOR_PANEL: "gt-automator-panel",
  AUTOMATOR_STATUS: "gt-automator-status",
};

export const STORAGE_KEYS = {
  ALLIANCE_MODE: "gtExtAllianceMode",
  ALLIANCE: "gtExtAlliance",
  MAX_POP_1D: "gtExtMaxPop1d",
  MIN_RANGE: "gtExtMinRange",
  BACKGROUND: "settingBackground",
  CONCURRENCY: "settingConcurrency",
  COLLECTION_STATE: "collectionState",
};

export const SELECTORS = {
  FORM_TABLE: 'form[action="#result"] table.noback',
  RESULT_TABLE: "table.orangeTable, table.sorttable, #result table",
  TILE_DETAILS_POPUP: "#tileDetails",
  NEXT_ICON: "i.fa-chevron-right",
  PAGINATION_ACTIVE: ".pagination .page-item.active",
};

export const STYLES = {
  INPUT_BASE: {
    fontSize: "16.8px",
    fontFamily: "Arial, Verdana",
    padding: "3px 6px",
    border: "1px solid #ccc",
    background: "#eef",
    textAlign: "center",
  },
  PANEL: {
    position: "fixed",
    top: "20px",
    right: "20px",
    zIndex: "9999",
    padding: "15px",
    backgroundColor: "#fff",
    border: "2px solid #2e86de",
    borderRadius: "8px",
    boxShadow: "0 4px 10px rgba(0,0,0,0.3)",
    fontFamily: "Arial, sans-serif",
  },
};

export const DEFAULTS = {
  CONCURRENCY: 3,
  MAX_RETRY_ATTEMPTS: 10,
  RETRY_DELAY_MS: 500,
  RANDOM_VARIANCE: { min: 0.7, max: 0.8 },
};

export const COORD_REGEX = /(?:^|\s|\(|>)(-?\d{1,4})\s*\|\s*(-?\d{1,4})(?:$|\s|\)|<)/g;
export const COORD_PARSE_REGEX = /\(?\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)?/;
