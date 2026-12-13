import { createRoot, UiNode } from "@oh-my-pi/pi-tui";
import { paintNode, rolePainterRegistrations, staticEnvironment } from "@oh-my-pi/pi-tui/term/paint";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import type { StatusBarLook, StatusTopLook } from "@oh-my-pi/pi-coding-agent/ui/status/status-line";
import type { SegLook } from "@oh-my-pi/pi-coding-agent/ui/status/look";
import type { Layout, Segment } from "./model.ts";
import type { SessionView } from "./session.ts";
import { segmentLook } from "./session-preview.ts";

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
	const out: UiNode[] = [];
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

export function preview(layout: Layout, columns: number, view: SessionView): string[] {
	if (columns <= 0) return [];
	const { facts, shape, theme } = view;
	const box = shape === "box";
	const split = shape === "claude" || shape === "rule";
	const attachment = box ? "top-border" : shape === "band" ? "top-band" : split ? "top-rule-chip" : undefined;
	const width = box ? columns - 6 : columns;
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
