import { expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { createAdaptiveRuntime } from "../src/adaptive-runtime.ts";
import { baseLayout, type Layout } from "../src/model.ts";
import { fields } from "../src/storage.ts";
import { createZeroWidget } from "../src/zeros.ts";

// The host recalculates reactive nodes when terminal size changes, independently
// of process.stdout (which retains the startup size under Windows ConPTY).
function terminal() {
	let columns = 120;
	const nodes = new Map<string, () => unknown>();
	const lines = new Map<string, string[]>();
	const host = { size: () => ({ columns, rows: 20 }) };
	type Content = ((ui: typeof host) => () => unknown) | string[] | undefined;
	const ui = {
		theme: { fg: (_: string, text: string) => text },
		setWidget(key: string, content: Content) {
			nodes.delete(key);
			lines.delete(key);
			if (typeof content === "function") {
				const node = content(host);
				nodes.set(key, node);
				node();
			} else if (content) lines.set(key, content);
		},
	};
	return {
		ui, nodes, lines,
		async resize(width: number) {
			columns = width;
			for (const node of nodes.values()) node();
		},
	};
}

function fixture() {
	const scope = Settings.isolated();
	const wide = baseLayout();
	wide.segmentOptions = { time: { showSeconds: true }, model: { showProvider: true } };
	const narrow: Layout = { ...baseLayout(), leftSegments: ["time"], rightSegments: [], separator: "slash" };
	const spec = { wide, narrow, threshold: 100 };
	const handle = (key: string) => lookup(`statusLine.${key}`)!;
	const profile = { ...wide, preset: "custom" };
	for (const key of fields) handle(key).set(scope, profile[key]);
	const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
	const term = terminal();
	const ctx = { hasUI: true, mode: "tui", agent: { kind: "main" }, ui: term.ui } as unknown as ExtensionContext;
	const warnings: unknown[][] = [];
	const update = createAdaptiveRuntime({
		pi: { settings: scope },
		logger: { warn: (...args: unknown[]) => warnings.push(args) },
		on: handlers.set.bind(handlers),
	} as unknown as ExtensionAPI, () => spec);
	const fire = async (event: string, context = ctx) => handlers.get(event)!({}, context);
	return { scope, handle, fire, ...term, spec, ctx, update, warnings, get: (key: string) => handle(key).get(scope) };
}

test("native status settings switch at the boundary without touching the global profile", async () => {
	const f = fixture();
	const global = f.scope.getGlobalSettings();
	f.resize(100);
	await f.fire("session_start");
	expect(f.get("leftSegments")).toEqual(f.spec.wide.leftSegments);
	await f.resize(99);
	expect(f.get("leftSegments")).toEqual(["time"]);
	expect(f.get("rightSegments")).toEqual([]);
	expect(f.get("separator")).toBe("slash");
	expect(f.get("segmentOptions")).toMatchObject({ time: { showSeconds: false }, model: { showProvider: false } });
	expect(f.scope.getGlobalSettings()).toEqual(global);
	await f.resize(100);
	expect(f.get("leftSegments")).toEqual(f.spec.wide.leftSegments);
	expect(f.get("segmentOptions")).toEqual(f.spec.wide.segmentOptions);
	for (const key of fields) expect(f.handle(key).provenance(f.scope)).toBe("global");
});

test("startup, session switch, editor pause and shutdown release only the active runtime", async () => {
	const f = fixture();
	f.resize(60);
	await f.fire("session_start", { ...f.ctx, mode: "rpc" });
	expect(f.get("separator")).toBe("block");
	await f.fire("session_start");
	await f.fire("session_switch");
	expect(f.get("separator")).toBe("slash");
	f.update(f.ctx, undefined);
	await f.resize(59);
	expect(f.get("separator")).toBe("block");
	f.update(f.ctx, f.spec);
	await Promise.resolve(); // commit the initial narrow render
	expect(f.get("separator")).toBe("slash");
	f.fire("session_shutdown");
	expect(f.nodes.size).toBe(0);
	expect(f.get("separator")).toBe("block");
});

test("pending repaints cannot revive a stale narrow layout", async () => {
	const f = fixture();
	f.fire("session_start");
	f.resize(85);
	await f.resize(105);
	expect(f.get("separator")).toBe("block");
	f.resize(85);
	await f.fire("session_shutdown");
	expect(f.get("separator")).toBe("block");
});

test("a foreign runtime override survives resize and shutdown and blocks reactivation", async () => {
	const f = fixture();
	f.resize(80);
	await f.fire("session_start");
	f.handle("separator").override(f.scope, "pipe");
	await f.resize(120);
	await f.fire("session_switch");
	await f.resize(80);
	expect(f.get("leftSegments")).toEqual(f.spec.wide.leftSegments);
	f.fire("session_shutdown");
	expect(f.get("separator")).toBe("pipe");
});

test("a global edit masked by a narrow override becomes visible and stops switching", async () => {
	const f = fixture();
	f.resize(80);
	await f.fire("session_start");
	expect(f.get("separator")).toBe("slash");
	f.handle("separator").set(f.scope, "ascii");
	expect(f.get("separator")).toBe("ascii");
	await f.resize(120);
	await f.resize(70);
	expect(f.get("separator")).toBe("ascii");
});

test("an unrelated settings write keeps the narrow layout, but a replaced segment list belongs to its writer", async () => {
	const f = fixture();
	f.resize(50);
	await f.fire("session_start");
	lookup("git.enabled")!.set(f.scope, false);
	expect(f.get("leftSegments")).toEqual(["time"]);
	f.handle("leftSegments").override(f.scope, ["hostname"]);
	expect(f.get("separator")).toBe("block");
	await f.resize(100);
	expect(f.get("leftSegments")).toEqual(["hostname"]);
});

test("a rejected second override rolls back only applied changes and stops without exposing the error", async () => {
	const f = fixture();
	const write = f.scope.writeValue.bind(f.scope);
	let overrides = 0;
	f.scope.writeValue = (setting, value, layer) => {
		if (layer === "override" && ++overrides === 2) throw new Error("private path");
		write(setting, value, layer);
	};
	await f.fire("session_start");
	await f.resize(80);
	expect(overrides).toBe(2);
	expect(f.get("leftSegments")).toEqual(f.spec.wide.leftSegments);
	for (const key of fields) expect(f.handle(key).provenance(f.scope)).toBe("global");
	expect(f.nodes.size).toBe(0);
	expect(f.warnings).toHaveLength(1);
	expect(JSON.stringify(f.warnings)).not.toContain("private path");
});

function counters() {
	const term = terminal();
	const scope = Settings.isolated();
	const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
	let session = "main";
	const api = { on: handlers.set.bind(handlers), pi: { settings: scope, AgentRegistry: { global: () => ({ list: () => [] }) } } } as unknown as ExtensionAPI;
	const ctx = {
		hasUI: true, mode: "tui", agent: { kind: "main" }, ui: term.ui, isIdle: () => true,
		sessionManager: { getSessionId: () => session, getUsageStatistics: () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }) },
	} as unknown as ExtensionContext;
	const update = createZeroWidget(api, undefined);
	return { term, ctx, update, scope, switchSession() { session = "second"; },
		focus(agentId?: string) { handlers.get("agent_view_changed")!({ agentId }, ctx); } };
}

test("external status changes remove stale fixed-layout counters, unrelated settings leave them alone", () => {
	const { term, ctx, update, scope } = counters();
	update(ctx, { layout: baseLayout(), lang: "en" });
	lookup("git.enabled")!.set(scope, false);
	expect([...term.lines.values()]).toEqual([["total 0"]]);
	lookup("statusLine.rightSegments")!.set(scope, ["time"]);
	expect(term.lines.size).toBe(0);
});

test("fixed counters remain usable on hosts without layer notifications", () => {
	const { term, ctx, update, scope } = counters();
	Object.defineProperty(scope, "onLayersChange", { value: undefined });
	update(ctx, { layout: baseLayout(), lang: "en" });
	expect([...term.lines.values()]).toEqual([["total 0"]]);
	update(ctx, undefined);
	expect(term.lines.size).toBe(0);
});
test("refreshing a command in the same session preserves subagent focus until switching sessions", () => {
	const { term, ctx, update, focus, switchSession } = counters();
	const options = { layout: baseLayout(), lang: "en" as const };
	update(ctx, options);
	focus("child");
	update(ctx, undefined);
	update(ctx, options);
	expect(term.lines.size).toBe(0);
	switchSession();
	update(ctx, options);
	expect([...term.lines.values()]).toEqual([["total 0"]]);
});

test("zero widget follows narrow-only counters, and disabling detaches resize", async () => {
	const { term, ctx, update } = counters();
	const layout: Layout = { ...baseLayout(), rightSegments: [], adaptive: {
		threshold: 100, narrow: { ...baseLayout(), rightSegments: ["token_in"] },
	} };
	term.resize(100);
	update(ctx, { layout, lang: "en" });
	expect(term.lines.size).toBe(0);
	await term.resize(99);
	expect([...term.lines.values()]).toEqual([["in 0"]]);
	await term.resize(100);
	expect(term.lines.size).toBe(0);
	update(ctx, undefined);
	await term.resize(99);
	expect(term.lines.size).toBe(0);
});
