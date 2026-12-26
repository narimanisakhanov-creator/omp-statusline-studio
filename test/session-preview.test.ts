import { expect, test } from "bun:test";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import type * as StatusSDK from "@oh-my-pi/pi-coding-agent/ui/status/status-line";
import { createRoot } from "@oh-my-pi/pi-tui";
import { paintNode, staticEnvironment } from "@oh-my-pi/pi-tui/term/paint";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { loadThemeSync } from "@oh-my-pi/pi-tui/theme/loader";
import { baseLayout, gauges, separators, type Layout, type Segment } from "../src/model.ts";
import { lossSummary, preview, visibilityHint } from "../src/preview.ts";
import { segmentPanel } from "../src/segment-panel.ts";
import { Comparison } from "../src/comparison.ts";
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

test("context colors match OMP on both sides of token thresholds in large windows", () => {
	const row = layout("context_pct");
	const window = 1_500_000;
	for (const threshold of [150_000, 270_000, 500_000]) {
		for (const tokens of [threshold - 1, threshold, threshold + 1]) {
			const facts = { ...idle, context: { window, tokens, percent: (tokens / window) * 100 } };
			compare(row, { ...view, facts, shape: "borderless" }, 116);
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

test("only name and default display use the host's provider label, before clipping", () => {
	const row = layout("model");
	const data = { ...view, facts: { ...idle, model: { ...idle.model!, provider: "openai" } } };
	for (const display of [undefined, "name", "id", "full"] as const) {
		row.segmentOptions.model = { display, showProvider: true };
		compare(row, data, 96);
		row.segmentOptions.model.maxLength = 9;
		compare(row, data, 96);
	}
	row.segmentOptions.model = { display: "name", showProvider: false };
	compare(row, data, 96);
});

test("unknown provider IDs stay literal and cannot style or split the model label", () => {
	const row = layout("model");
	const provider = "\x1b[31mcustom\x1b[0m\u202e\u2028\x07";
	const data = { ...view, facts: { ...idle, model: { ...idle.model!, provider } } };
	for (const display of ["name", "id", "full"] as const) {
		row.segmentOptions.model = { display, showProvider: true };
		const line = preview(row, 96, data)[0]!;
		expect(Bun.stripANSI(line)).toContain(display === "name" ? "custom/Opus Claude 4" : "custom/opus-v2");
		expect(line).not.toContain("\x1b[31m");
		expect(line.replace(/\x1b\[[\d;:]*m/g, "")).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u);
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

test("snapshot hints distinguish unavailable, demo-only and zero readings without filling the preview", () => {
	const row = layout("mode", "pr", "usage", "status", "time_spent", "collab", "stream", "token_total", "subagents", "token_rate");
	expect(visibilityHint(row, 0, 90, view, 0)).toBe("Нет данных в снимке · V Демо");
	for (const position of [1, 2, 3, 4, 5, 6]) expect(visibilityHint(row, position, 90, view, 1)).toBe("Demo only · V");
	for (const position of [7, 8]) expect(visibilityHint(row, position, 90, view, 0)).toBe("OMP скрывает ноль");
	expect(visibilityHint(row, 9, 90, view, 1)).toBe("No data in snapshot · V Demo");
	const data = { ...view, facts: { ...idle, tokensPerSecond: 0, hooks: ["lint"], subagents: 2 } };
	expect(visibilityHint(row, 9, 90, data, 1)).toBe("OMP hides zero values");
	expect(visibilityHint(row, 3, 90, data, 1)).toBeUndefined();
	expect(visibilityHint(row, 8, 90, data, 1)).toBeUndefined();
	expect(preview(row, 90, view)).toEqual([]);
});

test("disabled Git details hide a real branch, not an unavailable checkout; Vim may still show a pending command", () => {
	const row = layout("git", "vim");
	row.segmentOptions.git = { showBranch: false };
	expect(visibilityHint(row, 0, 90, view, 1)).toBe("No data in snapshot · V Demo");
	const facts: StatusFacts = { ...idle, git: { branch: "main", status: null, pr: null },
		vim: { display: "none", mode: "normal", pending: "", selectedLines: 0 } };
	const visibility = visibilityHint(row, 0, 90, { ...view, facts }, 0);
	expect(visibility).toBe("Скрыто настройками Git");
	expect(visibilityHint(row, 1, 90, { ...view, facts }, 1)).toBe("Hidden by Vim settings");
	expect(visibilityHint(row, 1, 90, { ...view, facts: { ...facts, vim: { ...facts.vim!, pending: "d" } } }, 1)).toBeUndefined();
	const lines = segmentPanel({ draft: row, position: 0, order: row.leftSegments.map(id => ({ id })), columns: 76,
		rows: 3, lang: 0, editing: undefined, shared: false, sample: undefined, visibility });
	const text = Bun.stripANSI(lines.join("\n"));
	expect(text).toContain("Скрыто настройками Git");
	expect(text).not.toContain("Нет данных");
});

test("a missing slot and identical values on opposite sides never shift the selected occurrence", () => {
	const row = layout("mode", "cost", "cost");
	row.rightSegments = ["cost"];
	const facts = { ...idle, usage: { ...idle.usage, cost: 0.84 } };
	const data = { shape: "borderless", facts, theme: loadThemeSync("dark", { symbolPreset: "ascii" }) };
	for (const [columns, kept, text] of [[14, 1, " $0.84 "], [15, 2, " $0.84 | $0.84 "], [23, 3, " $0.84 | $0.84   $0.84 "]] as const) {
		for (const position of [1, 2, 3]) {
			expect(visibilityHint(row, position, columns, data, 0)).toBe(position <= kept ? undefined : "Не хватает места");
		}
		expect(Bun.stripANSI(preview(row, columns, data)[0]!)).toBe(text);
	}
});

test("losses identify dropped copies, zero readings, absent data and hidden settings independently", () => {
	const row = layout("mode", "cost", "cost", "token_in", "cache_hit", "git");
	row.rightSegments = ["cost"];
	row.segmentOptions.git = { showBranch: false };
	const facts = { ...idle, git: { branch: "private", status: null, pr: null }, usage: { ...idle.usage, cost: 0.84, input: 0, cacheWrite: 5 } };
	const data = { ...view, shape: "borderless", facts };
	const summary = lossSummary(row, 15, data, 1);
	expect(summary[0]).toBe("No space: Cost #3");
	expect(summary).toContain("Zero: Input tokens, Cache hit rate");
	expect(summary).toContain("No data: Mode");
	expect(summary).toContain("Settings: Git branch");
	expect(lossSummary(layout("cache_hit"), 80, view, 0)).toEqual(["Нет данных: Попадания в кеш"]);
});

test("automatic badges compete for space without requiring configured slots or repeating the badge", () => {
	const data = { ...view, facts: { ...idle, subagents: 2, jobs: 1 } };
	expect(lossSummary(layout(), 1, data, 1)).toEqual(["No space: Subagents badge, Jobs badge"]);
	expect(lossSummary(layout("subagents", "subagents"), 90, data, 1)).toEqual(["One badge: Subagents ×2"]);
	expect(lossSummary(layout(), 90, data, 1)).toEqual([]);
});

test("fitting honors powerline caps, the box frame, elastic titles and split bars", () => {
	const row = layout("cost");
	row.separator = "powerline";
	const data = { ...view, theme: loadThemeSync("dark", { symbolPreset: "nerd" }), facts: { ...idle, usage: { ...idle.usage, cost: 0.84 } } };
	for (const [shape, min] of [["band", 9], ["box", 14], ["rule", 7], ["borderless", 7]] as const) {
		for (const columns of [min - 1, min]) {
			const source = { ...data, shape };
			expect(visibilityHint(row, 0, columns, source, 1), shape).toBe(columns < min ? "Not enough space" : undefined);
			expect(Bun.stripANSI(preview(row, columns, source).join("")).includes("$0.84")).toBe(columns === min);
		}
	}
	row.transparent = true;
	expect(visibilityHint(row, 0, 7, data, 1)).toBeUndefined();
	row.rightSegments = ["session_name"];
	const split = { ...data, shape: "rule", facts: { ...data.facts, sessionName: "A long session title" } };
	expect(visibilityHint(row, 1, 9, split, 1)).toBe("Not enough space");
	expect(visibilityHint(row, 1, 10, split, 1)).toBe("Clipped to fit");
	expect(visibilityHint(row, 0, 10, split, 1)).toBeUndefined();
});

test("a rule chip loses part of a fitted title at the two-cell frame boundary", () => {
	const row = layout();
	row.rightSegments = ["session_name"];
	for (const columns of [30, 50, 80, 120, 160]) {
		const sessionName = "X".repeat(columns - 2);
		const data = { ...view, shape: "rule", facts: { ...idle, sessionName } };
		const chip = Bun.stripANSI(preview(row, columns, data)[0]!);
		expect(chip).toContain("X");
		expect(chip).not.toContain(sessionName);
		expect(lossSummary(row, columns, data, 1)).toEqual(["Clipped: Session title"]);
		expect(visibilityHint(row, 0, columns, data, 0)).toBe("Обрезано по ширине");
		const state = { layout: row, showZeros: false };
		const lines = new Comparison().render(columns, 12, 0, "Снимок", state, state,
			(s, cells) => preview(s.layout, cells, data), data);
		const text = Bun.stripANSI(lines.join("\n"));
		expect(text).not.toContain("без потерь");
		expect(text).toContain("Обрезано:");
		expect(lossSummary(row, columns + 1, data, 1)).toEqual(["Clipped: Session title"]);
		expect(lossSummary(row, columns + 2, data, 1)).toEqual([]);
		expect(Bun.stripANSI(preview(row, columns + 2, data)[0]!)).toContain(sessionName);
		expect(lossSummary(row, columns - 1, { ...data, shape: "borderless" }, 1)).toEqual(["Clipped: Session title"]);
	}
});

test("a short right-hand title lost to the rule's final clip is not reported as visible", () => {
	const row = layout();
	row.rightSegments = ["session_name"];
	const data = { ...view, shape: "rule", facts: { ...idle, sessionName: "X" } };
	expect(Bun.stripANSI(preview(row, 4, data)[0]!)).not.toContain("X");
	expect(visibilityHint(row, 0, 4, data, 1)).toBe("Not enough space");
	expect(Bun.stripANSI(preview(row, 5, data)[0]!)).toContain("X");
	expect(visibilityHint(row, 0, 5, data, 1)).toBeUndefined();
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
