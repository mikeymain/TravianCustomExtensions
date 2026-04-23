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

// Find which distance bucket a given distance falls into.
// Returns the bucket object, or null if no bucket matches.
export function bucketFor(dist, buckets) {
	for (const b of buckets) {
		if (dist >= b.min && dist < (b.max === null ? Infinity : b.max)) return b;
	}
	return null;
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
		const b = bucketFor(d, v.distanceBuckets);
		result[v.id] = { distance: d, bucketId: b ? b.id : null };
	}
	return result;
}
