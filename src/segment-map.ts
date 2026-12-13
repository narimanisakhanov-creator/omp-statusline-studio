import { mint, muted, pad, white } from "./chrome.ts";
import { clip, segments, width, type Layout, type Segment } from "./model.ts";

// This is the configured order, not a second rendering of the status line. Even
// fields OMP omits for lack of space or data must remain individually selectable.
function group(ids: Segment[], selected: number, lang: 0 | 1, cells: number, right: boolean): string {
	if (!ids.length) return muted("—");
	const focus = selected >= 0 && selected < ids.length;
	let first = focus ? selected : right ? ids.length - 1 : 0;
	let last = first;
	const name = (i: number) => segments[ids[i]!][lang];
	const label = name(first);
	const marker = focus ? `[${label}]` : label;
	const edges = Number(first > 0) + Number(last + 1 < ids.length);
	let room = cells - width(marker);
	if (room < edges) {
		const available = cells - edges;
		const short = focus ? mint(`[${clip(label, available - 2)}]`) : white(clip(label, available));
		return (first ? muted("…") : "") + short + (last + 1 < ids.length ? muted("…") : "");
	}
	const gap = muted(" · ");
	let text = focus ? mint(marker) : white(marker);
	// Grow from the cursor. Reserve two cells at each cut edge for an ellipsis.
	while (first > 0 || last + 1 < ids.length) {
		const before = first > 0 ? width(name(first - 1)) + 3 : Infinity;
		const after = last + 1 < ids.length ? width(name(last + 1)) + 3 : Infinity;
		const fitsBefore = before + (first > 1 ? 2 : 0) + (last + 1 < ids.length ? 2 : 0) <= room;
		const fitsAfter = after + (first > 0 ? 2 : 0) + (last + 2 < ids.length ? 2 : 0) <= room;
		if (fitsBefore && (!fitsAfter || selected - first <= last - selected)) {
			text = white(name(--first)) + gap + text;
			room -= before;
		} else if (fitsAfter) {
			text += gap + white(name(++last));
			room -= after;
		} else break;
	}
	const cutEnd = last + 1 < ids.length;
	const compact = room < 2 * (Number(first > 0) + Number(cutEnd));
	if (first > 0) text = muted(compact ? "…" : "… ") + text;
	if (cutEnd) text += muted(compact ? "…" : " …");
	return text;
}

export function segmentMap(layout: Layout, position: number, lang: 0 | 1, columns: number): string {
	const { leftSegments: left, rightSegments: right } = layout;
	const room = columns - 6;
	if (room < 12) return "";
	const onLeft = position < left.length;
	const onRight = !onLeft && position < left.length + right.length;
	const half = Math.floor(room / 2);
	const focusWidth = Math.max(half, Math.min(room - 4, 24));
	const leftLimit = !right.length ? room - 1 : onLeft ? focusWidth : onRight ? room - focusWidth : half;
	const a = group(left, position, lang, leftLimit, false);
	const b = group(right, position - left.length, lang, room - width(a), true);
	return muted("← ") + pad(a, room + 2 - width(b)) + b + muted(" →");
}
