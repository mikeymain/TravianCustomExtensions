// Distance math for Travian coord system.
// The map is a torus: x and y wrap at ±mapSize. Distance takes the shorter
// direction along each axis, then Euclidean.

export function torusDelta(a, b, mapSize) {
	if (!Number.isFinite(mapSize) || mapSize <= 0) return a - b;
	const span = 2 * mapSize + 1;
	let d = a - b;
	if (d >  mapSize) d -= span;
	if (d < -mapSize) d += span;
	return d;
}

export function distance(v1, v2, mapSize) {
	const dx = torusDelta(v1.x, v2.x, mapSize);
	const dy = torusDelta(v1.y, v2.y, mapSize);
	return Math.sqrt(dx * dx + dy * dy);
}

// Which distance bucket a given distance falls into. Buckets are a fixed
// formula — no stored bucket array, no ceiling: 0-7, 7-15, then 5-wide
// (15-20, 20-25, …) generated on demand. Returns { id, min, max }.
export function bucketForDistance(d) {
	if (d < 7)  return { id: 'b-0-7',  min: 0, max: 7  };
	if (d < 15) return { id: 'b-7-15', min: 7, max: 15 };
	const lo = 15 + Math.floor((d - 15) / 5) * 5;
	return { id: `b-${lo}-${lo + 5}`, min: lo, max: lo + 5 };
}

// For each village in {villages}, compute {distance, bucketId} to target.
// Scouter villages return bucketId="__scouter__" regardless of distance.
export function routeTarget(target, villages, mapSize) {
	const result = {};
	for (const v of Object.values(villages)) {
		const d = distance(v, target, mapSize);
		if (v.isScouter) {
			result[v.id] = { distance: d, bucketId: '__scouter__' };
			continue;
		}
		result[v.id] = { distance: d, bucketId: bucketForDistance(d).id };
	}
	return result;
}
