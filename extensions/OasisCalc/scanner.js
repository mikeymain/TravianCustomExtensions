/**
 * scanner.js — Tile utilities for the passive intercept pipeline.
 */

const HALF_MAP = Math.floor(MAP_SIZE / 2); // 200

// Wrap coordinate to -200..200 (toroidal map)
function wrapCoord(v) {
  while (v > HALF_MAP) v -= MAP_SIZE;
  while (v < -HALF_MAP) v += MAP_SIZE;
  return v;
}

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
