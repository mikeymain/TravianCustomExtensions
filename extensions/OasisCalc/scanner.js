/**
 * scanner.js — Tile utilities for the passive intercept pipeline.
 */

// Dig through nested API response shapes to find the tile array
function extractTileArray(obj) {
  if (!obj) return [];
  if (Array.isArray(obj) && obj.length > 0 && obj[0].position) return obj;
  if (typeof obj === "object") {
    if (obj.tiles) return extractTileArray(obj.tiles);
    if (obj.data) return extractTileArray(obj.data);
    if (obj.response) return extractTileArray(obj.response);
  }
  return [];
}
