import { layoutAt, segments, type Layout, type Segment } from "./model.ts";
import { losses, type Reason } from "./preview.ts";
import type { SessionView } from "./session.ts";

interface Measurement {
	reasons: (Reason | undefined)[];
	dropped: number;
	clipped: number;
}

// Keep both automatic badges after the editable slots. Other reasons (including
// transfers to a gauge) aren't losses and can't earn an improvement.
function measure(layout: Layout, columns: number, view: SessionView): Measurement {
	const { reasons, agents, jobs } = losses(layout, columns, view);
	reasons.push(agents || undefined, jobs);
	let dropped = 0, clipped = 0;
	for (const reason of reasons) {
		if (reason === "space") dropped++;
		if (reason === "clipped") clipped++;
	}
	return { reasons, dropped, clipped };
}

type Change = { label: string; apply(layout: Layout): void };

// Do not change sides, remove a copy, hide a reading, or manufacture a fit
// by truncating the content before the painter gets to measure it.
function changes(layout: Layout, ids: Segment[], view: SessionView, lang: 0 | 1) {
	const { model, path, time } = layout.segmentOptions;
	const list: Change[] = [];
	function shared(id: Segment) {
		return ids.indexOf(id) !== ids.lastIndexOf(id) ? (lang ? " (all copies)" : " (все копии)") : "";
	}
	if (ids.includes("model") && view.facts.model?.thinking && model?.showThinkingLevel !== false && !layout.compactThinkingLevel) {
		list.push({ label: (lang ? "Model: compact thinking" : "Модель: краткий уровень мышления") + shared("model"),
			apply(row) { row.compactThinkingLevel = true; } });
	}
	if (ids.includes("path") && path?.abbreviate === false) {
		list.push({ label: (lang ? "Directory: abbreviate home to ~" : "Папка: домашний путь → ~") + shared("path"),
			apply(row) { row.segmentOptions.path = { ...path, abbreviate: true }; } });
	}
	if (ids.includes("time") && time?.format === "12h") {
		list.push({ label: (lang ? "Clock: 12h → 24h" : "Часы: 12 ч → 24 ч") + shared("time"),
			apply(row) { row.segmentOptions.time = { ...time, format: "24h" }; } });
	}
	if (layout.separator !== "none") {
		list.push({ label: lang ? "Separator: spaces only" : "Разделитель: только пробелы",
			apply(row) { row.separator = "none"; } });
	}
	if (ids.includes("model") && model?.display === "full" && view.facts.model?.name) {
		list.push({ label: (lang ? "Model: full → name" : "Модель: полное имя → название") + shared("model"),
			apply(row) { row.segmentOptions.model = { ...model, display: "name" }; } });
	}
	return list;
}

function slotName(ids: Segment[], position: number, lang: 0 | 1) {
	if (position === ids.length) return lang ? "Subagents badge" : "Значок субагентов";
	if (position > ids.length) return lang ? "Jobs badge" : "Значок задач";
	const id = ids[position]!;
	let total = 0, copy = 0;
	ids.forEach((value, i) => {
		if (value === id) { total++; if (i <= position) copy++; }
	});
	return segments[id][lang] + (total > 1 ? ` #${copy}` : "");
}

function severity(reason: Reason | undefined) {
	return reason === "space" ? 2 : reason === "clipped" ? 1 : 0;
}

export interface Optimization {
	layout: Layout;
	lines: string[];
}

export function optimize(layout: Layout, view: SessionView, columns: number, lang: 0 | 1, whole: Layout = layout): Optimization | undefined {
	if (!Number.isSafeInteger(columns) || columns <= 0) return;
	const before = measure(layout, columns, view);
	if (!before.dropped && !before.clipped) return;
	const ids = [...layout.leftSegments, ...layout.rightSegments];
	const options = changes(layout, ids, view, lang);
	let best: { layout: Layout; fit: Measurement; edits: Change[] } | undefined;
	function consider(edits: Change[]) {
		const candidate = { ...layout, segmentOptions: { ...layout.segmentOptions } };
		for (const edit of edits) edit.apply(candidate);
		const fit = measure(candidate, columns, view);
		// Preserve the host's priorities: never sacrifice even one higher
		// priority slot for several cheaper ones, including identical copies.
		const target = best?.fit ?? before;
		if (fit.dropped > target.dropped || (fit.dropped === target.dropped && fit.clipped >= target.clipped)) return;
		if (fit.reasons.some((reason, i) => severity(reason) > severity(before.reasons[i]))) return;
		best = { layout: candidate, fit, edits };
	}
	// At most five single changes and ten pairs, independent of copy count.
	// Singles win ties. Only the chosen proposal is measured at other widths.
	for (const option of options) {
		consider([option]);
		if (best && !best.fit.dropped && !best.fit.clipped) break;
	}
	for (let i = 0; i < options.length && (!best || best.fit.dropped || best.fit.clipped); i++) {
		for (let j = i + 1; j < options.length; j++) {
			consider([options[i]!, options[j]!]);
			if (best && !best.fit.dropped && !best.fit.clipped) break;
		}
	}
	if (!best) return;
	const { fit, edits, layout: result } = best;
	const recovered = before.reasons.findIndex((reason, i) => reason === (fit.dropped < before.dropped ? "space" : "clipped")
		&& severity(reason) > severity(fit.reasons[i]));
	const name = slotName(ids, recovered, lang);
	const lines = [fit.reasons[recovered] === "clipped"
		? (lang ? `Now partly visible: ${name}` : `Теперь видно частично: ${name}`)
		: (lang ? `Now fully visible: ${name}` : `Теперь видно целиком: ${name}`)];
	for (const edit of edits) lines.push(edit.label);
	const targetBranch = layoutAt(whole, columns);
	for (const cells of new Set([columns, 50, 80, 120])) {
		const branch = layoutAt(whole, cells);
		const a = cells === columns ? before : measure(branch, cells, view);
		const b = cells === columns ? fit : branch === targetBranch ? measure(result, cells, view) : a;
		lines.push(`${cells} · ${lang ? "Dropped" : "Не влезли"} ${a.dropped} → ${b.dropped} · ${lang ? "Clipped" : "Обрезано"} ${a.clipped} → ${b.clipped}`);
	}
	return { layout: structuredClone(result), lines };
}
