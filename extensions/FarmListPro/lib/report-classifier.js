// Pure classifier. Input: parseReport() output. Output: { kind, crannyProtected? }.
// First-match-wins decision rules (see plan §"Classifier rules").

export function classify(parsed) {
	if (!parsed) return { kind: 'unknown' };

	if (parsed.kind === 'scout') {
		if (parsed.attackerDeadSum > 0) return { kind: 'failedScout' };
		const sr = parsed.scoutResources;
		const crannyProtected = !!(sr && sr.crannyCapacity > 0 && sr.totalCarry <= sr.crannyCapacity);
		return { kind: 'scoutSuccess', crannyProtected };
	}

	if (parsed.kind === 'raid') {
		const bountySum = parsed.bounty ? parsed.bounty.sum : 0;
		// Oases have no cranny and aren't village raids — they're either a hit
		// (bounty taken, possibly with losses to wild animals) or a full wipe.
		// Never classify them as 'cranny' or 'unknown'.
		const isOasis = /\b(?:unoccupied|occupied)\s+oasis\b/i.test(parsed.subject || '');
		if (isOasis) {
			if (parsed.attackerCountSum > 0 && parsed.attackerDeadSum >= parsed.attackerCountSum) {
				return { kind: 'defended' };
			}
			return { kind: 'hit' };
		}
		if (bountySum > 0) return { kind: 'hit' };
		// Zero loot — distinguish full wipe vs cranny vs other.
		if (parsed.attackerCountSum > 0 && parsed.attackerDeadSum >= parsed.attackerCountSum) {
			return { kind: 'defended' };
		}
		if (parsed.attackerCountSum > parsed.attackerDeadSum) {
			return { kind: 'cranny' };
		}
		return { kind: 'unknown' };
	}

	return { kind: 'unknown' };
}
