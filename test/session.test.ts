import { expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { Editor } from "../src/editor.ts";
import { baseLayout, type Layout } from "../src/model.ts";
import { lossSummary, preview, previewSegment } from "../src/preview.ts";
import { readings, sessionView } from "../src/session.ts";
import { zeroLine } from "../src/zeros.ts";

const usage = { input: 999, cacheRead: 999, cacheWrite: 1, output: 50, orchestrationInput: 10, orchestrationOutput: 5 };
const reply = { role: "assistant", timestamp: 1000, duration: 200, usage: { input: 20, cacheRead: 60, cacheWrite: 20, output: 5 } };
const result = { type: "message", message: reply };
const layout = { ...baseLayout(), leftSegments: ["cache_hit", "token_rate"] as const, rightSegments: [] };
const row = { ...layout, leftSegments: [...layout.leftSegments] };

function snapshot(branch: object[], live?: object, extra = {}, agents: { id: string; kind: string; status: string; session?: object }[] = [], running: object[] = []) {
	const ctx = {
		agent: { id: "main", kind: "main" }, isIdle: () => !live, getAsyncJobSnapshot: () => ({ running }),
		sessionModes: { getState: () => ({ vibe: { status: "active" } }) },
		sessionManager: { getSessionId: () => "one", getUsageStatistics: () => usage, getBranch: () => branch, ...extra },
	} as unknown as ExtensionContext;
	const registry = { get: (id: string) => id === "main" ? { session: live } : agents.find(a => a.id === id), list: () => agents };
	const api = { pi: { AgentRegistry: { global: () => registry } } } as unknown as ExtensionAPI;
	return readings(api, ctx, true, 1200);
}

test("the editor shows active-branch cache hits, not task totals, and clears stale rates across /clear", () => {
	const data = snapshot([result, { type: "compaction" }, { type: "model_usage", usage }, result]);
	const editor = new Editor(row, [], "en", false, { session: {
		theme: currentTheme(), shape: "band", facts: {
			usage: { ...data.usage, agentCache: data.agentCache }, context: { window: 128000, tokens: 0, percent: null },
			tokensPerSecond: data.rate, autoCompact: false, cwd: "studio", usingSubscription: false, now: 1200,
			activeMs: 0, hooks: [], subagents: 0, jobs: 0,
		},
	} });
	const screen = Bun.stripANSI(editor.render(100, 28).join("\n"));
	expect(screen).toContain("60.00%");
	expect(screen).toContain("25.0 tok/s");
	expect(data.total).toBe(1065);
	const cleared = snapshot([result, { type: "reset_boundary" }]);
	expect(cleared.agentCache?.cacheRead).toBe(0);
	expect(zeroLine(row, cleared, "en")).toBe("0 tok/s");
});

test("tree is lazy across checkout and shared across widths, including a missing position until refresh", () => {
	let reads = 0, leaf = "start", ahead = 3;
	const registry = { get: () => undefined, list: () => [] };
	const api = { pi: { settings: Settings.isolated(), AgentRegistry: { global: () => registry } },
		getThinkingLevel: () => "off" } as unknown as ExtensionAPI;
	const ctx = {
		agent: { id: "one", kind: "main" }, cwd: "studio", isIdle: () => true,
		getContextUsage: () => undefined, getAsyncJobSnapshot: () => undefined,
		ui: { theme: currentTheme(), getEditorText: () => "/btw private" },
		sessionManager: {
			getSessionId: () => "one", getSessionName: () => "Studio", getLeafId: () => leaf,
			getUsageStatistics: () => usage, getBranch: () => [],
			getTreePosition() { reads++; return ahead ? { ahead } : undefined; },
		},
	} as unknown as ExtensionContext;
	const blank: Layout = { ...baseLayout(), leftSegments: [], rightSegments: [], contextLine: "off" };
	const tree: Layout = { ...blank, rightSegments: ["tree"] };
	const refresh = () => ({ ...sessionView(api, ctx), shape: "band" });
	const first = refresh();
	JSON.stringify(first.facts);
	first.facts = { ...first.facts, git: { branch: "main", status: null, pr: null } };
	expect(preview(blank, 90, first)).toEqual([]);
	expect(reads).toBe(0);
	expect(Bun.stripANSI(preview(tree, 90, first)[0]!)).toContain("3 ahead");
	ahead = 0;
	lossSummary(tree, 30, first, 1);
	expect(Bun.stripANSI(previewSegment("tree", blank, 60, first)!)).toContain("3 ahead");
	expect(reads).toBe(1);
	const tip = refresh();
	expect(previewSegment("tree", blank, 60, tip)).toBeUndefined();
	ahead = 2;
	expect(preview(tree, 90, tip)).toEqual([]);
	expect(reads).toBe(2);
	const stale = refresh();
	leaf = "other";
	expect(preview(tree, 90, stale)).toEqual([]);
	expect(Bun.stripANSI(preview(tree, 90, refresh())[0]!)).toContain("2 ahead");
	expect(reads).toBe(3);
	const previousSession = refresh();
	ctx.sessionManager.getSessionId = () => "two";
	ahead = 5;
	expect(preview(tree, 90, previousSession)).toEqual([]);
	expect(reads).toBe(3);
	const currentSession = refresh();
	expect(Bun.stripANSI(preview(tree, 90, currentSession)[0]!)).toContain("5 ahead");
	expect(Bun.stripANSI(previewSegment("tree", blank, 60, currentSession)!)).toContain("5 ahead");
	expect(reads).toBe(4);
});

test("running subagents are not task jobs; Vibe uses the owner's streaming workers then the main rate", () => {
	const worker = { id: "sub", kind: "sub", status: "running", session: { isStreaming: true, messages: [{ ...reply, duration: 100 }] } };
	const agents = [worker, { ...worker, id: "ended", status: "idle" }, { ...worker, id: "advisor", kind: "advisor" }];
	const task = { type: "task", agentId: "sub", ownerId: "main", id: "sub-t1" };
	const running = [task, { type: "task" }, { ...task, agentId: "ended" }, { type: "bash" }];
	const sample = snapshot([result], undefined, {}, agents, running);
	expect(sample.agents).toBe(1);
	expect(sample.jobs).toBe(3);
	expect(sample.rate).toBe(50);
	worker.session.isStreaming = false;
	expect(snapshot([result], undefined, {}, agents, running).rate).toBe(25);
	expect(snapshot([{ type: "message", message: { ...reply, duration: 99 } }]).rate).toBeUndefined();
});

test("a bound manager cache window survives unrelated usage; compaction resets only the cache, not retained output", () => {
	const data = snapshot([result, { type: "compaction" }]);
	expect(data.agentCache?.cacheRead).toBe(0);
	expect(data.rate).toBe(25);
	const accurate = snapshot([], undefined, { window: reply.usage, getAssistantCacheStatistics(this: { window: typeof reply.usage }) { return this.window; } });
	expect(accurate.agentCache?.cacheRead).toBe(60);
});

test("the live session wins after compaction, 99ms does not reuse an older rate, streaming never inserts a false zero", () => {
	const live = { sessionManager: { getSessionId: () => "one" }, isStreaming: true };
	for (const [duration, rate] of [[99, undefined], [100, 50], [undefined, 25]] as const) {
		const data = snapshot([result], { ...live, messages: [reply, { ...reply, duration }] });
		expect(data.rate).toBe(rate);
		expect(zeroLine(row, data, "en")).toBe("");
	}
	const other = { ...live, sessionManager: { getSessionId: () => "two" }, messages: [reply] };
	expect(snapshot([{ type: "reset_boundary" }], other).rate).toBeUndefined();
});
