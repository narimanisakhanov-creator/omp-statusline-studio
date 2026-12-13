import { expect, test } from "bun:test";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import type * as StatusSDK from "@oh-my-pi/pi-coding-agent/ui/status/status-line";
import { createRoot } from "@oh-my-pi/pi-tui";
import { paintNode, staticEnvironment } from "@oh-my-pi/pi-tui/term/paint";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { loadThemeSync } from "@oh-my-pi/pi-tui/theme/loader";
import { baseLayout, gauges, separators, type Layout, type Segment } from "../src/model.ts";
import { preview } from "../src/preview.ts";
import type { SessionView } from "../src/session.ts";

// The dev SDK ships the TSX source, but its package wildcard resolves .ts only.
// Only the test can import this entry point: omp.exe exposes the painters, not the factory.
const sdk: typeof StatusSDK = await import(
	new URL("../node_modules/@oh-my-pi/pi-coding-agent/src/ui/status/status-line.tsx", import.meta.url).href
);
const idle: StatusFacts = {
	model: { id: "opus-v2", name: "Claude Opus Claude 4", provider: "cloud", thinking: true },
	thinkingLevel: "high", sessionName: "Review", sessionId: "01234567-89ab-0000", hostname: "devhost",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, premiumRequests: 0, cost: 0 },
	context: { percent: null, tokens: 0, window: 272_000 }, autoCompact: true,
	compaction: { thresholdPercent: 85, speculationPercent: 77 }, usingSubscription: false,
	cwd: "studio", now: new Date(2026, 0, 1, 14, 32, 8).getTime(), subagents: 0, jobs: 0, activeMs: 0, hooks: [],
};
const view: SessionView = { shape: "band", facts: idle, theme: currentTheme() };
function layout(...leftSegments: Segment[]): Layout {
	return { ...baseLayout(), leftSegments, rightSegments: [], separator: "pipe" };
}

function reference(row: Layout, data: SessionView, columns: number): string {
	return createRoot(dispose => {
		try {
			const bar = sdk.createStatusLine({
				settings: () => ({ ...row, preset: "custom" }), facts: () => data.facts,
				placement: () => ({ bar: "none", gap: false, autocomplete: false }),
			});
			const attachment = data.shape === "band" ? "top-band" : data.shape === "box" ? "top-border" : undefined;
			const width = data.shape === "box" ? columns - 6 : columns;
			const env = staticEnvironment(data.theme, { now: data.facts.now });
			return paintNode(env, bar.preview(attachment), width).rows[0] ?? "";
		} finally { dispose(); }
	});
}

function compare(row: Layout, data: SessionView, columns: number) {
	const expected = reference(row, data, columns);
	const actual = preview(row, columns, data)[0] ?? "";
	// Box has a three-cell frame on each side; the host preview returns just its content.
	if (data.shape === "box") {
		if (expected) expect(actual).toContain(expected);
		else {
			const { topLeft, topRight, horizontal } = data.theme.symbols.box;
			expect(Bun.stripANSI(actual)).toBe(topLeft + horizontal.repeat(columns - 2) + topRight);
		}
	} else expect(actual).toBe(expected);
}

test("Dev matches OMP at narrow and wide widths, including compaction marks and unknown, zero and overflowing usage", () => {
	const row = layout("vim", "model");
	row.compactThinkingLevel = true;
	row.segmentOptions.model = { display: "name", maxLength: 14, showProvider: false };
	row.rightSegments = ["context_total", "token_total", "cache_write", "token_rate", "context_pct", "subagents"];
	for (const percent of [null, 0, 0.42, 13, 77, 85, 99, 105]) {
		const facts = { ...idle, context: { ...idle.context, percent, compactions: 2 } };
		for (const shape of ["band", "box", "borderless"]) {
			for (const columns of [32, 50, 116]) compare(row, { ...view, facts, shape }, columns);
		}
	}
});

test("both groups use OMP colors, caps, symbols and drop order rather than Studio's palette", () => {
	const row = layout("model", "path", "git", "pr");
	row.rightSegments = ["session_name", "context_pct", "cost", "cache_read", "cache_write", "token_total", "token_rate"];
	const facts = {
		...idle, context: { window: 400_000, tokens: 80_000, percent: 20 }, tokensPerSecond: 7.84,
		usage: { ...idle.usage, input: 34_200, output: 75, cacheRead: 999_600, cacheWrite: 10, cost: 1.5, subagentCost: 0.4 },
		git: { branch: "main", status: { staged: 2, unstaged: 4, untracked: 3 }, pr: null },
		subagents: 2, jobs: 1, subagentTreeCost: 0.6,
	};
	for (const separator of separators) {
		for (const transparent of [false, true]) {
			const theme = loadThemeSync(transparent ? "light" : "dark", { symbolPreset: transparent ? "ascii" : "nerd" });
			for (const columns of [36, 70, 190]) compare({ ...row, separator, transparent }, { ...view, facts, theme }, columns);
		}
	}
	for (const contextLine of gauges) compare({ ...row, contextLine }, { ...view, facts }, 190);
});

test("model options, auto effort, clock, Vim selection and real titles follow the host", () => {
	const row = layout("vim", "model", "time", "session_name", "hostname", "session", "tree");
	const facts: StatusFacts = { ...idle, autoThinking: true, autoResolvedLevel: "medium",
		vim: { mode: "visual-line", pending: "2d", selectedLines: 5, display: "icon" },
		treePosition: { branch: { index: 2, count: 4 }, ahead: 1 } };
	for (const display of ["full", "name", "id"] as const) {
		for (const compactThinkingLevel of [true, false]) {
			row.compactThinkingLevel = compactThinkingLevel;
			row.segmentOptions = { model: { display, showProvider: true, maxLength: 17 }, time: { format: "12h", showSeconds: true } };
			compare(row, { ...view, facts, shape: "borderless" }, 170);
		}
	}
});

test("unavailable readings never borrow sample data; cache hits use only the current assistant window", () => {
	const row = layout("cache_hit", "mode", "pr", "usage", "cost", "time_spent", "status", "collab", "stream", "cache", "git");
	expect(preview(row, 120, view)).toEqual([]);
	const usage = { ...idle.usage, input: 999, cacheRead: 999, agentCache: { input: 20, cacheRead: 60, cacheWrite: 20 } };
	const data = { ...view, facts: { ...idle, usage } };
	expect(Bun.stripANSI(preview(row, 120, data)[0]!)).toContain("60.00%");
	compare(row, data, 120);
	usage.agentCache.cacheRead = 0;
	expect(preview(row, 120, data)).toEqual([]);
});

test("a missing cache window falls back to native totals; an explicit empty one never does", () => {
	const usage = { ...idle.usage, input: 20, cacheRead: 80 };
	compare(layout("cache_hit"), { ...view, facts: { ...idle, usage } }, 80);
});

test("goal progress, billing warnings and unavailable reset credits use host colors and units", () => {
	const facts: StatusFacts = { ...idle, slowModeLabel: "slower", goal: { enabled: true, paused: false, status: "budget-limited",
		showBudget: true, tokensUsed: 2000, tokenBudget: 2000 }, quota: { fiveHour: { percent: 85, resetMinutes: 155 },
		resetCredits: { bankedCount: 3, redeemableCount: 0 } } };
	const row = layout("model", "mode", "usage");
	compare(row, { ...view, facts }, 180);
	row.segmentOptions.usage = { showResetCredits: false };
	compare(row, { ...view, facts }, 180);
});

test("rule and claude keep the top rule when only the bottom bar has content", () => {
	for (const shape of ["rule", "claude"]) {
		const rows = preview(layout("model"), 80, { ...view, shape }).map(line => Bun.stripANSI(line));
		expect(rows[0]).toBe(view.theme.symbols.box.horizontal.repeat(80));
		expect(rows.at(-1)).toContain("Opus");
		if (shape === "rule") expect(rows[1]).toBe("");
	}
});

test("subscription, advisor and fork charges use OMP units and never double count the task rollup", () => {
	const row = layout("cost");
	for (const usingSubscription of [true, false]) {
		compare(row, { ...view, facts: { ...idle, usingSubscription } }, 90);
		const facts = { ...idle, usingSubscription, usage: { ...idle.usage, cost: 1.5, subagentCost: 0.4, premiumRequests: 2 },
			subagentTreeCost: 0.6, advisorCost: { cost: 0.1, usingSubscription: !usingSubscription }, forkBaseline: { own: 0.1, subagents: 0.2 } };
		compare(row, { ...view, facts }, 90);
	}
});

test("untrusted labels never insert terminal controls or split graphemes", () => {
	const row = layout("model", "session_name", "path");
	const tainted = "\x1b[31mAe\u0301界界界界\x1b[2J\u202e\n\x07";
	const facts = { ...idle, model: { ...idle.model!, name: tainted }, sessionName: tainted, cwd: tainted };
	for (const columns of [0, 1, 2, 3, 5, 8, 12, 17, 22, 27, 40, 80]) {
		for (const text of preview(row, columns, { ...view, facts, shape: "box" })) {
			expect(Bun.stringWidth(text)).toBeLessThanOrEqual(columns);
			expect(text.replace(/\x1b\[[\d;:]*m/g, "")).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]|Ae(?!\u0301)/u);
			expect(text).not.toContain("\x1b[31m");
		}
	}
});
