import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import type { Layout } from "./model.ts";

export interface Counters {
	input: number;
	output: number;
	total: number;
	cacheRead: number;
	cacheWrite: number;
	rate?: number;
	agents: number;
}

export interface SessionView extends Counters {
	model?: { id: string; name: string; provider: string; thinking?: string; icon: string; thinkingIcon: string };
	shape: string;
	percent: number | null;
	window: number;
	vim?: string;
	divider?: (style: Layout["separator"], side: "left" | "right") => string;
}

// OMP measures the most recent assistant response, not the whole session.
// Walk only to that entry on the active branch. Never read or copy message content.
function lastRate(manager: ExtensionContext["sessionManager"]) {
	let entry = manager.getLeafEntry();
	while (entry) {
		if (entry.type === "message" && entry.message.role === "assistant") {
			const { duration, usage } = entry.message;
			return duration && duration >= 100 && usage.output > 0 ? 1000 * usage.output / duration : undefined;
		}
		entry = entry.parentId ? manager.getEntry(entry.parentId) : undefined;
	}
}

export function counters(ctx: ExtensionContext, includeRate: boolean): Counters {
	const { input, output, cacheRead, cacheWrite, orchestrationInput, orchestrationOutput } = ctx.sessionManager.getUsageStatistics();
	// Like OMP's token_total: cached reads are not new tokens.
	const total = input + output + cacheWrite + (orchestrationInput ?? 0) + (orchestrationOutput ?? 0);
	const jobs = ctx.getAsyncJobSnapshot();
	let agents = 0;
	if (jobs) for (const job of jobs.running) if (job.type === "task") agents++;
	return { input, output, total, cacheRead, cacheWrite, agents, rate: includeRate && output ? lastRate(ctx.sessionManager) : undefined };
}

export function sessionView(api: ExtensionAPI, ctx: ExtensionContext): SessionView {
	const settings = api.pi.settings;
	const shape = String(lookup("composer.shape")?.get(settings));
	const { model, ui } = ctx;
	const { symbols } = ui.theme;
	const usage = ctx.getContextUsage();
	const thinking = model?.thinking !== undefined ? api.getThinkingLevel() ?? "auto" : undefined;
	const levelIcon = thinking === "off" ? "status.disabled" : thinking === "auto" ? "thinking.autoPending" : `thinking.${thinking}`;
	const state = ui.composer?.vimState();
	let vim: string | undefined;
	if (state?.mode) {
		const display = lookup("tui.vimModeDisplay")?.get(settings);
		const mode = state.mode;
		const icons = { insert: "vimInsert", normal: "vimNormal", visual: "vimVisual", "visual-line": "vimVisualLine", replace: "vimReplace" };
		const text = mode === "visual-line" ? "V-LINE" : mode.toUpperCase();
		vim = display === "none" ? "" : display === "icon" ? symbols.icon(icons[mode]) : text;
		if (display !== "none" && state.selectedLines > 1) vim += ` ${state.selectedLines}L`;
		if (state.pending && lookup("tui.vimShowCommand")?.get(settings) !== false) vim += ` ${state.pending}`;
	}
	const data = counters(ctx, true);
	if (data.rate === undefined && ctx.isIdle()) data.rate = 0;
	return {
		...data, shape, vim, percent: usage?.percent ?? null, window: usage?.contextWindow ?? model?.contextWindow ?? 0,
		model: model && {
			id: model.id, name: model.name || model.id, provider: model.provider, thinking,
			icon: symbols.icon("model"), thinkingIcon: thinking ? symbols.icon(levelIcon) : "",
		},
		divider(style, side) {
			if (style === "none") return "";
			if ((style === "powerline" || style === "powerline-thin") && shape !== "band" && shape !== "box") {
				return symbols.symbol("sep.dot").trim() || "·";
			}
			const key = style === "powerline-thin" ? "powerlineThin" : style;
			const suffix = style === "block" || style === "pipe" || style === "slash" ? "" : side === "left" ? "Left" : "Right";
			return symbols.symbol(`sep.${key}${suffix}`).trim();
		},
	};
}
