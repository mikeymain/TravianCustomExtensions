// Branch helpers for the per-branch list model. Distance and oasis lists are
// single-branch: each list is either 'infantry' or 'cavalry'.

export const BRANCHES = ['infantry', 'cavalry'];

export function branchLabel(branch) {
	return branch === 'infantry' ? 'Inf' : 'Cav';
}

// Sentinel stored as a per-target override when the user wants the send
// pipeline to send NOTHING to that target, even if the list has a default
// template. Produced by saving the per-target editor with zero unit rows;
// distinct from `null` (= use list default).
export const SKIP_TEMPLATE = Object.freeze({ skip: true });

export function isSkipTemplate(tpl) {
	return !!tpl && tpl.skip === true;
}
