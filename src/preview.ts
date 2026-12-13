import { createRoot, UiNode } from "@oh-my-pi/pi-tui";
import { paintNode, rolePainterRegistrations, staticEnvironment, type PaintContext } from "@oh-my-pi/pi-tui/term/paint";
import { fitStatus } from "@oh-my-pi/pi-tui/term/painters/status";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { formatNumber } from "@oh-my-pi/pi-utils";
import type { StatusBarLook, StatusTopLook } from "@oh-my-pi/pi-coding-agent/ui/status/status-line";
import type { SegLook } from "@oh-my-pi/pi-coding-agent/ui/status/look";
import type { Layout, Segment } from "./model.ts";
import type { SessionView } from "./session.ts";
import { emptySegmentHint, segmentLook } from "./session-preview.ts";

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
		quota: { fiveHour: { percent: 27, resetMinutes: 180 }, resetCredits: { bankedCount: 2, redeemableCount: 2 } },
		treePosition: { branch: { index: 2, count: 4 }, ahead: 0 }, collab: { role: "host", participantCount: 3 }, stream: { viewers: 2 },
		now: new Date(2026, 0, 1, 14, 32, 8).getTime(), activeMs: 728_000, subagents: 0, jobs: 0, hooks: ["lint"],
	},
};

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
function nodes(layout: Layout, view: SessionView) {
	const { facts, theme } = view;
	const collect = (ids: Segment[]) => {
		const visible: { id: Segment; look: SegLook }[] = [];
		for (const id of ids) {
			const look = segmentLook(id, layout, facts, theme.symbols);
			if (look) visible.push({ id, look });
		}
		return visible;
	};
	const left = collect(layout.leftSegments), right = collect(layout.rightSegments);
	const agents = facts === demo.facts && (layout.leftSegments.includes("subagents") || layout.rightSegments.includes("subagents")) ? 2 : facts.subagents;
	const count = right.length + Number(agents > 0) + Number(facts.jobs > 0);
	const out: UiNode<"seg">[] = [];
	function add(key: string, side: "left" | "right", priority: number, term: SegLook, elastic = false) {
		out.push(new UiNode("seg", { role: `omp.status.${key}`, side, priority, term, min: elastic ? { w: "8ch" } : undefined }, key));
	}
	left.forEach(({ id, look }, index) => {
		const path = id === "path";
		add(id, "left", count + left.length + (path ? 2 : 1 - index), look, path);
	});
	for (const [key, icon, n] of [["subagent-badge", "agents", agents], ["jobs", "job", facts.jobs]] as const) {
		if (n) add(key, "right", count - (out.length - left.length), badge(icon, n));
	}
	right.forEach(({ id, look }, index) => {
		const title = id === "session_name";
		add(id, "right", right.length + (title ? 0.5 : -index), look, title);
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

/** The enabled slot in left + right order, not the first matching ID or painted text. */
export function visibilityHint(layout: Layout, position: number, columns: number, view: SessionView, lang: 0 | 1): string | undefined {
	const at = (i: number) => i < layout.leftSegments.length ? layout.leftSegments[i] : layout.rightSegments[i - layout.leftSegments.length];
	const id = at(position);
	if (!id) return;
	const { facts, shape, theme } = view;
	const { width, box, split } = frame(shape, columns);
	const band = shape === "band";
	const filled = band || box;
	const space = lang ? "Not enough space" : "Не хватает места";
	return createRoot(dispose => {
		try {
			let segs = nodes(layout, view);
			// Every copy shares its data/options; only fit can drop one copy without dropping the others.
			let copy = 0;
			for (let i = 0; i < position; i++) if (at(i) === id) copy++;
			const selected = id === "subagents" ? segs.find(node => node.key() === "subagent-badge")
				: segs.find(node => node.key() === id && copy-- === 0);
			if (!selected) return emptySegmentHint(id, layout, facts, lang);
			if (band && id === "session_name") return lang ? "Band hides the session title" : "В режиме band название скрыто";
			if (width <= 0) return space;
			if (band) segs = segs.filter(node => node.key() !== "session_name");
			const embedded = filled && layout.contextLine === "embedded" && facts.context.window > 0 && segs.some(contextNode)
				&& segs.some(node => !contextNode(node) && node.key() !== "subagent-badge" && node.key() !== "jobs");
			if (embedded && contextNode(selected)) return lang ? "Hidden by embedded gauge" : "Скрыто встроенной шкалой";
			if (embedded) segs = segs.filter(node => !contextNode(node));
			const gap = embedded ? gaugeCells(facts.context) : 0;
			const caps = filled && !layout.transparent && (layout.separator === "powerline" || layout.separator === "powerline-thin");
			const cap = caps ? visibleWidth(theme.symbols.symbol("sep.powerlineLeft")) : 0;
			const side = selected.props().side;
			const env = staticEnvironment(theme, { now: facts.now });
			const cx: PaintContext = {
				width, height: undefined, theme, now: env.clock, images: env.images,
				paint: (node, w, h) => paintNode(env, node, w, h), focused: node => env.focus() === node, hovered: () => undefined,
				reduceMotion: env.reduceMotion(), spinnerInterval: env.spinnerInterval(), hyperlinks: env.hyperlinks(), textSizing: false,
			};
			const fit = fitStatus(cx, segs, {
				groups: split ? side : "both",
				separatorWidth: separatorWidth(layout.separator, theme, filled),
				groupExtra: caps ? {
					left: cap + (band ? visibleWidth(theme.symbols.symbol("sep.powerlineCapLeft")) : 0),
					right: visibleWidth(theme.symbols.symbol("sep.powerlineRight")),
				} : undefined,
				minGap: gap ? ({ segs, leftWidth, rightWidth }) => segs === 1 && leftWidth + rightWidth + gap > width ? 1 : gap : undefined,
			});
			const group = side === "right" ? fit.right : fit.left;
			const slot = group.find(item => item.node === selected);
			if (!slot) return cx.paint(selected, width).rows.length ? space : lang ? "No data to display" : "Нет данных для показа";
			// A rule leaves two edge cells. A filled bar always draws at least one gauge cell,
			// even alongside a single full-width group. Account for the final clip and ellipsis.
			if (slot === group.at(-1)) {
				if (split && side === "right" && slot.width <= fit.rightWidth - (width - 2)) return space;
				if (filled && fit.rightWidth === width && slot.width <= (box ? 2 : 1)) return space;
				if (box && fit.leftWidth === width && slot.width + cap <= 1) return space;
			}
			if (id === "subagents" && copy > 0) return lang ? "One badge for all copies" : "Один значок на все копии";
		} finally { dispose(); }
	});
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
