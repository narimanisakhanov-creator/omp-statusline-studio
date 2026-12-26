import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { Lang, Layout, Segment } from "./model.ts";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { isDeepStrictEqual as equal } from "node:util";
import { fields, type Library } from "./storage.ts";
import { readings, type Counters } from "./session.ts";

const labels: Partial<Record<Segment, [keyof Counters, string, string]>> = {
	token_in: ["input", "вход 0", "in 0"],
	token_out: ["output", "выход 0", "out 0"],
	token_total: ["total", "всего 0", "total 0"],
	cache_read: ["cacheRead", "чтение кеша 0", "cache read 0"],
	cache_write: ["cacheWrite", "запись кеша 0", "cache write 0"],
	token_rate: ["rate", "0 ток/с", "0 tok/s"],
	subagents: ["agents", "субагенты 0", "subagents 0"],
};

export function zeroLine(layout: Layout, data: Counters, lang: Lang): string {
	const parts: string[] = [];
	for (const group of [layout.leftSegments, layout.rightSegments]) {
		for (const id of group) {
			const label = labels[id];
			if (!label || data[label[0]] !== 0) continue;
			const text = label[lang === "ru" ? 1 : 2];
			if (!parts.includes(text)) parts.push(text);
		}
	}
	return parts.join(" · ");
}

type Options = { layout: Layout; lang: Lang; zeroColor?: Library["zeroColor"] } | undefined;
const widget = "omp-statusline-studio:zeros";

export function mainTui(ctx: ExtensionContext): boolean {
	return ctx.hasUI && ctx.mode === "tui" && ctx.agent.kind === "main";
}

// Windows can keep stdout.columns and getWindowSize() at their startup values.
// A zero-row node observes OMP's reactive terminal size. Commit outside the render
// pass, coalescing repaints and discarding work after replacement or shutdown.
export function watchWidth(ctx: ExtensionContext, key: string, threshold: number, change: (narrow: boolean) => void) {
	let active = true, narrow = false, next = false, queued = false;
	function commit() {
		queued = false;
		if (!active || next === narrow) return;
		narrow = next;
		change(next);
	}
	ctx.ui.setWidget(key, ui => () => {
		const width = ui.size().columns;
		next = width > 0 && width < threshold;
		if (active && !queued && next !== narrow) {
			queued = true;
			queueMicrotask(commit);
		}
		return null;
	});
	return () => {
		active = false;
		ctx.ui.setWidget(key, undefined);
	};
}

export function createZeroWidget(api: ExtensionAPI, load: (() => Options) | undefined) {
	let detach: (() => void) | undefined;
	let options: Options;
	let focusedSubagent = false;
	let sessionId: string | undefined;
	let displayed = "";
	let timer: Timer | undefined;

	function stop(ctx: ExtensionContext) {
		if (timer === undefined) return;
		ctx.clearTimer(timer);
		timer = undefined;
	}

	function refresh(ctx: ExtensionContext) {
		let text = "";
		let busy = false;
		if (options && !focusedSubagent) {
			const idle = ctx.isIdle();
			const layout = options.layout;
			const { leftSegments, rightSegments } = layout;
			const needsRate = idle && (leftSegments.includes("token_rate") || rightSegments.includes("token_rate"));
			const data = readings(api, ctx, needsRate, Date.now(), false);
			text = zeroLine(layout, data, options.lang);
			busy = !idle || data.agents > 0;
		}
		if (!busy) stop(ctx);
		else if (timer === undefined) timer = ctx.setInterval(() => refresh(ctx), 500);
		const line = text ? ctx.ui.theme.fg(options?.zeroColor ?? "dim", text) : "";
		if (line === displayed) return;
		ctx.ui.setWidget(widget, line ? [line] : undefined, { placement: "belowEditor" });
		displayed = line;
	}

	function update(ctx: ExtensionContext, next: Options) {
		if (!mainTui(ctx)) return;
		detach?.();
		detach = undefined;
		stop(ctx);
		// OMP can rebuild the widget host even when the next session has the same counters.
		if (displayed) ctx.ui.setWidget(widget, undefined, { placement: "belowEditor" });
		displayed = "";
		const current = ctx.sessionManager.getSessionId();
		if (current !== sessionId) {
			sessionId = current;
			focusedSubagent = false;
		}
		options = undefined;
		if (!next) return;
		const { layout } = next;
		const hasZeros = (line: Layout) => line.leftSegments.some(id => labels[id]) || line.rightSegments.some(id => labels[id]);
		if (!hasZeros(layout) && !(layout.adaptive && hasZeros(layout.adaptive.narrow))) return;
		options = next;
		const adaptive = layout.adaptive;
		if (adaptive) {
			detach = watchWidth(ctx, `${widget}:width`, adaptive.threshold, narrow => {
				options = narrow ? { ...next, layout: adaptive.narrow } : next;
				refresh(ctx);
			});
		} else {
			// Adaptive layouts have their own conflict observer. Fixed layouts need
			// to stop displaying old counters when another writer changes the line.
			const scope = api.pi.settings;
			if (typeof scope.onLayersChange === "function") {
				const watched = fields.map(key => {
					const setting = lookup(`statusLine.${key}`)!;
					return { setting, value: setting.get(scope), source: setting.provenance(scope) };
				});
				detach = scope.onLayersChange(() => {
					if (watched.some(({ setting, value, source }) => setting.provenance(scope) !== source
						|| !equal(setting.get(scope), value))) update(ctx, undefined);
				});
			}
		}
		refresh(ctx);
	}

	function changed(_event: unknown, ctx: ExtensionContext) {
		if (mainTui(ctx) && options) refresh(ctx);
	}

	if (load) {
		const start = (_event: unknown, ctx: ExtensionContext) => {
			if (mainTui(ctx)) update(ctx, load());
		};
		api.on("session_start", start);
		api.on("session_switch", start);
	}
	api.on("session_clear", changed);
	api.on("session_tree", changed);
	api.on("session_branch", changed);
	api.on("session_compact", changed);
	api.on("agent_start", changed);
	api.on("agent_end", changed);
	api.on("turn_end", changed);
	api.on("tool_execution_end", changed);
	api.on("agent_view_changed", (event, ctx) => {
		if (!mainTui(ctx)) return;
		sessionId = ctx.sessionManager.getSessionId();
		focusedSubagent = event.agentId !== undefined;
		refresh(ctx);
	});
	api.on("session_shutdown", (_event, ctx) => update(ctx, undefined));
	return update;
}
