import { createRoot, UiNode } from "@oh-my-pi/pi-tui";
import { paintNode, rolePainterRegistrations, staticEnvironment, type PaintContext } from "@oh-my-pi/pi-tui/term/paint";
import { fitStatus } from "@oh-my-pi/pi-tui/term/painters/status";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { formatNumber } from "@oh-my-pi/pi-utils";
import type { StatusBarLook, StatusTopLook } from "@oh-my-pi/pi-coding-agent/ui/status/status-line";
import type { SegLook } from "@oh-my-pi/pi-coding-agent/ui/status/look";
import { segments, type Layout, type Segment } from "./model.ts";
import type { SessionView } from "./session.ts";
import { emptySegmentReason, segmentLook } from "./session-preview.ts";

type Reset = { type: "A" | "B"; expires: string };
const demoResets: readonly Reset[] = [
	{ type: "A", expires: "2026-12-24" },
	{ type: "B", expires: "2026-12-22" },
	{ type: "A", expires: "2026-12-20" },
];

// Deliberately detached: V must not disclose a title, path, branch or usage from the open session.
export const demo: SessionView = {
	shape: "band", get theme() { return currentTheme(); },
	facts: {
		model: { id: "nova-pro-v2", name: "Nova Pro", provider: "demo", thinking: true }, thinkingLevel: "high",
		profile: "demo", sessionName: "demo-run", sessionId: "d3a0-demo", hostname: "demo.local", cwd: "/home/demo/demo/studio", home: "/home/demo",
		plan: true, vim: { mode: "normal", display: "text", pending: "", selectedLines: 0 },
		git: { branch: "feat/demo", status: { staged: 3, unstaged: 2, untracked: 1 }, pr: { number: 42, url: "" } },
		context: { tokens: 48_000, window: 128_000, percent: 37.5 }, autoCompact: true,
		compaction: { speculationPercent: 77, thresholdPercent: 85 },
		usage: { input: 36_000, output: 6_000, cacheRead: 24_000, cacheWrite: 6_000, cost: 0.84, premiumRequests: 0,
			agentCache: { input: 5_000, cacheRead: 24_000, cacheWrite: 1_000 } }, usingSubscription: false, tokensPerSecond: 64,
		promptCache: { state: "warm", inferred: false, tier: "short", touchedAt: 0, cachedTokens: 24_000, nextTokens: 48_000 },
		quota: { fiveHour: { percent: 27, resetMinutes: 180 },
			resetCredits: { bankedCount: demoResets.length, redeemableCount: demoResets.length } },
		treePosition: { branch: { index: 2, count: 4 }, ahead: 0 }, collab: { role: "host", participantCount: 3 }, stream: { viewers: 2 },
		now: new Date(2026, 0, 1, 14, 32, 8).getTime(), activeMs: 728_000, subagents: 0, jobs: 0, hooks: ["lint"],
	},
};

// ISO calendar dates sort chronologically without a timezone conversion.
export function resetPreview(lang: 0 | 1, compact: boolean, resets: readonly Reset[] = demoResets): string[] {
	const groups = new Map<string, string[]>();
	const lines: string[] = [];
	for (const { type, expires } of resets.toSorted((a, b) => a.expires.localeCompare(b.expires))) {
		const label = lang ? type : type === "A" ? "А" : "Б";
		const date = `${expires.slice(8)}.${expires.slice(5, 7)}`;
		if (!lines.length) {
			const prefix = lang ? "Nearest" : "Ближайший";
			const detail = compact ? "" : lang ? " · type" : " · тип";
			lines.push(`${prefix}: ${date}${detail} ${label}`);
		}
		const dates = groups.get(label);
		if (dates) dates.push(date);
		else groups.set(label, [date]);
	}
	for (const [label, dates] of groups) {
		const count = `${label}: ${dates.length} · `;
		lines.push(compact ? count + dates.join(",") : `${lang ? "Type" : "Тип"} ${count}${lang ? "by" : "до"} ${dates.join(", ")}`);
	}
	return lines;
}

function badge(icon: "agents" | "job", count: number): SegLook {
	return { pieces: [{ icon, s: "statusLineSubagents" }, { t: String(count), s: "statusLineSubagents" }] };
}

// Paint just the selected field, even when it is off or would be dropped from the bar.
export function previewSegment(id: Segment, layout: Layout, columns: number, view: SessionView): string | undefined {
	const { facts, theme } = view;
	const agents = facts === demo.facts ? 2 : facts.subagents;
	const term = id === "subagents" && agents ? badge("agents", agents) : segmentLook(id, layout, facts, theme.symbols);
	if (!term) return;
	return createRoot(dispose => {
		try {
			const node = new UiNode("seg", { role: `omp.status.${id}`, term }, id);
			return paintNode(staticEnvironment(theme, { now: facts.now }), node, columns).rows[0];
		} finally { dispose(); }
	});
}

// omp.exe exposes the registered terminal painters, not ui/status/status-line.tsx.
// Keep the bridge typed against that SDK and leave clipping, caps, theme and gauge to the host.
function nodes(layout: Layout, view: SessionView, slots?: UiNode<"seg">[]) {
	const { facts, theme } = view;
	let position = 0;
	const collect = (ids: Segment[]) => {
		const visible: { id: Segment; look: SegLook; position: number }[] = [];
		for (const id of ids) {
			const look = segmentLook(id, layout, facts, theme.symbols);
			if (look) visible.push({ id, look, position });
			position++;
		}
		return visible;
	};
	const left = collect(layout.leftSegments), right = collect(layout.rightSegments);
	const agents = facts === demo.facts && (layout.leftSegments.includes("subagents") || layout.rightSegments.includes("subagents")) ? 2 : facts.subagents;
	const count = right.length + Number(agents > 0) + Number(facts.jobs > 0);
	const out: UiNode<"seg">[] = [];
	function add(key: string, side: "left" | "right", priority: number, term: SegLook, elastic = false) {
		const node = new UiNode("seg", { role: `omp.status.${key}`, side, priority, term, min: elastic ? { w: "8ch" } : undefined }, key);
		out.push(node);
		return node;
	}
	left.forEach(({ id, look, position }, index) => {
		const path = id === "path";
		const node = add(id, "left", count + left.length + (path ? 2 : 1 - index), look, path);
		if (slots) slots[position] = node;
	});
	for (const [key, icon, n] of [["subagent-badge", "agents", agents], ["jobs", "job", facts.jobs]] as const) {
		if (n) add(key, "right", count - (out.length - left.length), badge(icon, n));
	}
	right.forEach(({ id, look, position }, index) => {
		const title = id === "session_name";
		const node = add(id, "right", right.length + (title ? 0.5 : -index), look, title);
		if (slots) slots[position] = node;
	});
	return out;
}

function frame(shape: string, columns: number) {
	const box = shape === "box";
	const split = shape === "claude" || shape === "rule";
	const attachment: StatusTopLook["attachment"] | undefined = box ? "top-border" : shape === "band" ? "top-band" : split ? "top-rule-chip" : undefined;
	return { box, split, attachment, width: box ? columns - 6 : columns };
}

// omp.exe exposes pi-tui's fitStatus, but not the coding agent's private top-bar options.
// Mirror only its cell budgets. The actual painters still measure, shrink and drop each node.
function separatorWidth(style: Layout["separator"], { symbols }: SessionView["theme"], filled: boolean): number {
	const glyph = (name: string) => symbols.symbol(`sep.${name}`);
	if (style === "none") return filled ? visibleWidth(glyph("space")) : 0;
	if (style === "powerline" || style === "powerline-thin") {
		if (!filled) return visibleWidth(glyph("dot").trim() || "·");
		return visibleWidth(glyph(style === "powerline" ? "powerlineLeft" : "powerlineThinLeft"));
	}
	if (style === "ascii") return filled ? visibleWidth(glyph("asciiLeft"))
		: Math.max(visibleWidth(glyph("asciiLeft").trim()), visibleWidth(glyph("asciiRight").trim()));
	return visibleWidth(filled && style === "block" ? glyph(style) : glyph(style).trim());
}

function gaugeCells({ percent, window, compactions }: StatusTopLook["context"]) {
	const pct = percent === null ? "" : `${percent > 0 && percent < 1 ? percent.toFixed(1) : Math.round(percent)}%`;
	return (pct ? pct.length + 2 : 0) + formatNumber(window).length + (compactions ? ` ×${compactions}`.length : 0) + 2;
}

const contextNode = (node: UiNode) => node.key() === "context_pct" || node.key() === "context_total";

const hints = {
	space: ["Не хватает места", "Not enough space"],
	clipped: ["Обрезано по ширине", "Clipped to fit"],
	band: ["В режиме band название скрыто", "Band hides the session title"],
	gauge: ["Перенесено в шкалу", "Moved to gauge"],
	badge: ["Один значок на все копии", "One badge for all copies"],
	git: ["Скрыто настройками Git", "Hidden by Git settings"],
	vim: ["Скрыто настройками Vim", "Hidden by Vim settings"],
	demo: ["Только в демо · V", "Demo only · V"],
	zero: ["OMP скрывает ноль", "OMP hides zero values"],
	missing: ["Нет данных в снимке · V Демо", "No data in snapshot · V Demo"],
	empty: ["Нет данных для показа", "No data to display"],
} as const;
type Reason = keyof typeof hints;

// Keep the identity of each enabled slot. Fit each independent bar once, not once per copy.
function losses(layout: Layout, columns: number, view: SessionView, selected?: number) {
	const { facts, shape, theme } = view;
	const { width, box, split } = frame(shape, columns);
	const band = shape === "band";
	const filled = band || box;
	return createRoot(dispose => {
		try {
			const slots: UiNode<"seg">[] = [];
			const all = nodes(layout, view, slots);
			const ids = [...layout.leftSegments, ...layout.rightSegments];
			const agents = all.find(node => node.key() === "subagent-badge");
			const jobs = all.find(node => node.key() === "jobs");
			const firstAgent = ids.indexOf("subagents");
			if (agents && firstAgent >= 0) slots[firstAgent] = agents;
			const reasons: (Reason | undefined)[] = [];
			if (selected !== undefined && !slots[selected]) {
				const id = ids[selected]!;
				reasons[selected] = id === "subagents" && agents ? "badge" : emptySegmentReason(id, layout, facts);
				return { ids, reasons, agents: undefined, jobs: undefined };
			}
			let segs = band ? all.filter(node => node.key() !== "session_name") : all;
			const embedded = filled && layout.contextLine === "embedded" && facts.context.window > 0 && segs.some(contextNode)
				&& segs.some(node => !contextNode(node) && node !== agents && node !== jobs);
			if (embedded) segs = segs.filter(node => !contextNode(node));
			const gap = embedded ? gaugeCells(facts.context) : 0;
			const caps = filled && !layout.transparent && (layout.separator === "powerline" || layout.separator === "powerline-thin");
			const cap = caps ? visibleWidth(theme.symbols.symbol("sep.powerlineLeft")) : 0;
			const env = staticEnvironment(theme, { now: facts.now });
			const empty = new Set<UiNode>();
			const clipped = new Set<UiNode>();
			const cx: PaintContext = {
				width, height: undefined, theme, now: env.clock, images: env.images,
				paint: (node, w, h) => {
					const block = paintNode(env, node, w, h);
					if (!block.rows[0]) empty.add(node);
					else if (w < width) clipped.add(node); // fitStatus repaints elastic slots at their reduced width.
					return block;
				}, focused: node => env.focus() === node, hovered: () => undefined,
				reduceMotion: env.reduceMotion(), spinnerInterval: env.spinnerInterval(), hyperlinks: env.hyperlinks(), textSizing: false,
			};
			const kept = new Set<UiNode>();
			let gaugeFits = false;
			function measure(groups: "both" | "left" | "right") {
				const fit = fitStatus(cx, segs, {
					groups,
					separatorWidth: separatorWidth(layout.separator, theme, filled),
					groupExtra: caps ? {
						left: cap + (band ? visibleWidth(theme.symbols.symbol("sep.powerlineCapLeft")) : 0),
						right: visibleWidth(theme.symbols.symbol("sep.powerlineRight")),
					} : undefined,
					minGap: gap ? ({ segs, leftWidth, rightWidth }) => segs === 1 && leftWidth + rightWidth + gap > width ? 1 : gap : undefined,
				});
				// The final frame can clip the last segment even if fitStatus kept it.
				for (const group of [fit.left, fit.right]) {
					for (const slot of group) {
						if (slot === group.at(-1)) {
							// The trailing space pays for the ellipsis; the remaining cut is content.
							let cut = 0;
							if (split && group === fit.right) cut = fit.rightWidth - (width - 2);
							else if (filled && fit.rightWidth === width) cut = box ? 2 : 1;
							else if (box && fit.leftWidth === width) cut = 1 - cap;
							if (cut >= slot.width) continue;
							if (cut > 0) clipped.add(slot.node);
						}
						kept.add(slot.node);
					}
				}
				gaugeFits = kept.size > 0 && width - fit.leftWidth - fit.rightWidth >= gap;
			}
			if (width > 0 && segs.length) {
				if (!split) measure("both");
				else if (selected !== undefined) measure(slots[selected]?.props().side === "right" ? "right" : "left");
				else { measure("left"); measure("right"); }
			}
			function reason(node: UiNode): Reason | undefined {
				if (band && node.key() === "session_name") return "band";
				if (embedded && contextNode(node)) return gaugeFits ? "gauge" : "space";
				if (empty.has(node)) return "empty";
				if (!kept.has(node)) return "space";
				if (clipped.has(node)) return "clipped";
			}
			for (let i = selected ?? 0; i < ids.length; i++) {
				const id = ids[i]!;
				const node = slots[i];
				reasons[i] = node ? reason(node) : id === "subagents" && agents ? "badge" : emptySegmentReason(id, layout, facts);
				if (selected !== undefined) break;
			}
			return { ids, reasons, agents: agents && firstAgent < 0 && reason(agents), jobs: jobs && reason(jobs) };
		} finally { dispose(); }
	});
}

/** The enabled slot in left + right order, not the first matching ID or painted text. */
export function visibilityHint(layout: Layout, position: number, columns: number, view: SessionView, lang: 0 | 1): string | undefined {
	if (!Number.isInteger(position) || position < 0 || position >= layout.leftSegments.length + layout.rightSegments.length) return;
	const reason = losses(layout, columns, view, position).reasons[position];
	return reason && hints[reason][lang];
}

const labels = {
	space: ["Не влезли", "No space"], clipped: ["Обрезано", "Clipped"], zero: ["Нули", "Zero"],
	missing: ["Нет данных", "No data"], demo: ["Только демо", "Demo only"],
	settings: ["Настройки", "Settings"], band: ["Скрыто band", "Band hides"], gauge: ["В шкале", "Gauge"], badge: ["Один значок", "One badge"],
} as const;

export interface LossTarget {
	position: number;
	name: string;
	copy?: number;
}

function namedLosses(layout: Layout, cells: number, view: SessionView, lang: 0 | 1,
	add: (reason: Reason, label: string, position?: number, copy?: number) => void) {
	const { ids, reasons, agents, jobs } = losses(layout, cells, view);
	const total = new Map<Segment, number>(), seen = new Map<Segment, number>();
	for (const id of ids) total.set(id, (total.get(id) ?? 0) + 1);
	ids.forEach((id, i) => {
		const copy = (seen.get(id) ?? 0) + 1;
		seen.set(id, copy);
		const reason = reasons[i];
		if (!reason) return;
		const name = segments[id][lang];
		if (reason === "badge") {
			if (copy === 2) add(reason, `${name} ×${total.get(id)}`);
		} else if (id === "subagents" && reason === "space") add(reason, lang ? "Subagents badge" : "Значок субагентов", i);
		else if (total.get(id)! > 1) add(reason, `${name} #${copy}`, i, copy);
		else add(reason, name, i);
	});
	if (agents) add(agents, lang ? "Subagents badge" : "Значок субагентов");
	if (jobs) add(jobs, lang ? "Jobs badge" : "Значок задач");
}

export interface WidthImpact {
	dropped: number;
	clipped: number;
	example?: string;
}

// A gauge transfer, missing reading or hidden setting isn't a width regression.
export function widthImpact(layout: Layout, cells: number, view: SessionView, lang: 0 | 1): WidthImpact {
	let dropped = 0, clipped = 0;
	let example: string | undefined;
	namedLosses(layout, cells, view, lang, (reason, name) => {
		if (reason === "space") {
			if (!dropped) example = name;
			dropped++;
		} else if (reason === "clipped") {
			example ??= name;
			clipped++;
		}
	});
	return { dropped, clipped, example };
}

export function lossSummary(layout: Layout, cells: number, view: SessionView, lang: 0 | 1, targets?: LossTarget[]): string[] {
	const groups = new Map<keyof typeof labels, string[]>();
	namedLosses(layout, cells, view, lang, (reason, label, position, copy) => {
		// Automatic badges have no editable slot. Keep them and non-width reasons in the explanation only.
		if (position !== undefined && (reason === "space" || reason === "clipped")) targets?.push({ position, name: label, copy });
		const key = reason === "git" || reason === "vim" ? "settings" : reason === "empty" ? "missing" : reason;
		const group = groups.get(key);
		if (group) group.push(label);
		else groups.set(key, [label]);
	});
	const lines: string[] = [];
	for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
		const names = groups.get(key);
		if (names) lines.push(`${labels[key][lang]}: ${names.join(", ")}`);
	}
	return lines;
}

export function preview(layout: Layout, columns: number, view: SessionView): string[] {
	const { facts, shape, theme } = view;
	const { width, box, split, attachment } = frame(shape, columns);
	if (width <= 0) return [];
	const roles = rolePainterRegistrations();
	if (!roles.has("seg|omp.status.*") || !roles.has("status|omp.status") || (attachment && !roles.has("status|omp.status.top"))) {
		throw new Error("OMP status painters unavailable / Нет отрисовки строки OMP");
	}
	return createRoot(dispose => {
		try {
			const env = staticEnvironment(theme, { now: facts.now });
			const segs = nodes(layout, view);
			const rows: string[] = [];
			const paint = (role: string, term: StatusTopLook | StatusBarLook) => {
				const bar = new UiNode("status", { role, term });
				return paintNode(env, bar, width).rows[0];
			};
			if (attachment) {
				const line = paint("omp.status.top", {
					attachment, segs, separator: layout.separator, transparent: layout.transparent, contextLine: layout.contextLine,
					accent: layout.sessionAccent ? facts.sessionName : undefined, context: facts.context,
					autoCompact: facts.autoCompact, compaction: facts.compaction, faint: false,
				});
				const { horizontal: rule, topLeft, topRight } = theme.symbols.box;
				const border = (text: string) => theme.fg("borderMuted", text);
				if (box) {
					const content = line && visibleWidth(line) > width ? truncate(line, width - 1) : line ?? "";
					const fill = rule.repeat(width - visibleWidth(content));
					rows.push(border(topLeft + rule.repeat(2)) + content + border(fill + rule.repeat(2) + topRight));
				} else if (split) {
					if (line && width > 2) {
						const chip = truncate(line, width - 2);
						rows.push(border(rule.repeat(width - visibleWidth(chip) - 1)) + chip + border(rule));
					} else rows.push(border(rule.repeat(width)));
				} else if (line) rows.push(truncate(line, width));
			}
			if (!attachment || split) {
				const line = paint("omp.status", { groups: split ? "left" : "both", separator: layout.separator, segs });
				if (line) {
					if (shape === "rule" || shape === "rail" || shape === "field") rows.push("");
					rows.push(line);
				}
			}
			return rows;
		} finally { dispose(); }
	});
}
