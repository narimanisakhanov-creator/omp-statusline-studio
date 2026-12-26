import type { ExtensionAPI, ExtensionContext, SessionManager } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { isAgentViewSession, isLocalAgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session-handle";
import { sessionAiu } from "@oh-my-pi/pi-coding-agent/session/aiu-billing";
import { resolveCompactionMethodOrder } from "@oh-my-pi/pi-coding-agent/session/compaction/registry";
import { cfgCompactionEnabled, cfgCompactionMethodOrder } from "@oh-my-pi/pi-coding-agent/session/context-settings";
import { getSessionCompactionBoundaries } from "@oh-my-pi/pi-coding-agent/session/context-usage-runtime";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import { calculateTokensPerSecond } from "@oh-my-pi/pi-coding-agent/utils/token-rate";
import { getTimeBasedPricingPeriod } from "@oh-my-pi/pi-catalog/models";
import type { Theme } from "@oh-my-pi/pi-tui/theme/contract";
import { getActiveProfile } from "@oh-my-pi/pi-utils";
import { hostname, homedir } from "node:os";

export interface Counters {
	input: number;
	output: number;
	total: number;
	cacheRead: number;
	cacheWrite: number;
	rate?: number;
	agents: number;
}

export interface SessionView {
	shape: string;
	theme: Theme;
	facts: StatusFacts;
	readTreePosition?: () => StatusFacts["treePosition"];
}

// OMP passes the manager itself, but the extension contract exposes only a subset.
type Manager = ExtensionContext["sessionManager"] & Partial<Pick<SessionManager,
	"getAssistantCacheStatistics" | "getCompactionCount" | "getTreePosition" | "getBranchView" | "getForkBaseline">>;

export function readings(api: ExtensionAPI, ctx: ExtensionContext, includeRate: boolean, now: number, snapshot = true) {
	const manager: Manager = ctx.sessionManager;
	const usage = manager.getUsageStatistics();
	const { input, output, cacheRead, cacheWrite, orchestrationInput, orchestrationOutput } = usage;
	const total = input + output + cacheWrite + (orchestrationInput ?? 0) + (orchestrationOutput ?? 0);
	const registry = api.pi.AgentRegistry.global();
	const handle = snapshot || includeRate ? registry.get(ctx.agent.id)?.session : undefined;
	const live = handle?.sessionManager.getSessionId() === manager.getSessionId() ? handle : undefined;
	let agents = 0, jobs = 0;
	let rate: number | undefined;
	for (const ref of registry.list()) if (ref.kind === "sub" && ref.status === "running") agents++;
	const vibe = includeRate && ctx.sessionModes?.getState().vibe.status === "active";
	if (snapshot || vibe) {
		for (const job of ctx.getAsyncJobSnapshot()?.running ?? []) {
			const ref = job.type === "task" && job.agentId !== undefined ? registry.get(job.agentId) : undefined;
			if (ref?.kind !== "sub" || ref.status !== "running") jobs++;
			// Vibe turns are owner-scoped task jobs; ordinary task agents must not contribute throughput.
			if (vibe && ref?.session?.isStreaming && job.ownerId === ctx.agent.id && job.id.startsWith(`${ref.id}-t`)) {
				const worker = calculateTokensPerSecond(ref.session.messages, true, now);
				if (worker !== null) rate = (rate ?? 0) + worker;
			}
		}
	}
	const readMainRate = includeRate && rate === undefined;
	let empty = false;
	if (readMainRate && live) {
		rate = calculateTokensPerSecond(live.messages, live.isStreaming, now) ?? undefined;
		empty = rate === undefined && !live.isStreaming && !live.messages.some(message => message.role === "assistant");
	}
	let agentCache = snapshot ? manager.getAssistantCacheStatistics?.() : undefined;
	let compactions = snapshot ? manager.getCompactionCount?.() : undefined;
	// Use the manager's cycle-safe, active branch only if the corresponding live read is unavailable.
	if ((snapshot && (!agentCache || compactions === undefined)) || (readMainRate && !live)) {
		const branch = manager.getBranchView?.() ?? manager.getBranch();
		let needRate = readMainRate && !live;
		if (needRate) empty = true;
		let needCache = snapshot && !agentCache;
		const countCompactions = snapshot && compactions === undefined;
		const window = { input: 0, cacheRead: 0, cacheWrite: 0 };
		let count = 0;
		for (let i = branch.length - 1; i >= 0 && (needRate || needCache || countCompactions); i--) {
			const entry = branch[i]!;
			if (entry.type === "compaction") { count++; needCache = false; }
			if (entry.type === "reset_boundary") { needRate = false; needCache = false; }
			if (entry.type !== "message" || entry.message.role !== "assistant") continue;
			const message = entry.message;
			if (needRate && typeof message.timestamp === "number" && typeof message.usage?.output === "number") {
				empty = false;
				rate = calculateTokensPerSecond([message], !ctx.isIdle(), now) ?? undefined;
				needRate = false;
			}
			if (needCache && message.usage) {
				window.input += message.usage.input;
				window.cacheRead += message.usage.cacheRead;
				window.cacheWrite += message.usage.cacheWrite;
			}
		}
		agentCache ??= window;
		compactions ??= count;
	}
	if (empty && ctx.isIdle()) rate = 0;
	return { input, output, total, cacheRead, cacheWrite, agents, jobs, rate, agentCache, compactions, usage, live };
}

// Keep this outside facts: checkout spreads them, and neither a spread nor JSON should walk the tree.
function treeReader(manager: Manager, sessionId: string): SessionView["readTreePosition"] {
	if (!manager.getTreePosition) return;
	const leaf = manager.getLeafId();
	let position: StatusFacts["treePosition"] | null = null; // undefined is a cached tip without forks.
	return () => {
		if (position === null) {
			position = manager.getSessionId() === sessionId && manager.getLeafId() === leaf ? manager.getTreePosition?.() : undefined;
		}
		return position;
	};
}

export function sessionView(api: ExtensionAPI, ctx: ExtensionContext): SessionView {
	const now = Date.now();
	const { model, ui } = ctx;
	const manager: Manager = ctx.sessionManager;
	const sessionId = manager.getSessionId();
	const modes = ctx.sessionModes?.getState();
	const data = readings(api, ctx, true, now);
	const live = data.live && isAgentViewSession(data.live) ? data.live : undefined;
	const local = live && isLocalAgentSession(live) ? live : undefined;
	const tree = ctx.agent.kind === "main" ? local?.getSubagentTreeSpend() : undefined;
	const goal = modes && modes.goal.status !== "inactive" ? live?.getGoalModeState()?.goal : undefined;
	const settings = live?.settings ?? api.pi.settings;
	const read = (key: string) => lookup(key)?.get(settings);
	const current = ctx.getContextUsage();
	const window = current?.contextWindow ?? model?.contextWindow ?? 0;
	const context = { window, tokens: current?.tokens ?? 0, percent: current?.percent ?? null, compactions: data.compactions };
	const autoCompact = cfgCompactionEnabled.get(settings) && resolveCompactionMethodOrder(cfgCompactionMethodOrder.get(settings)).length > 0;
	const state = ui.composer?.vimState();
	const display = read("tui.vimModeDisplay");
	const { usage } = data;
	const advisorCost = live?.getAdvisorCost();
	const overview = live?.getAdvisorStatusOverview();
	const advisors = overview?.configured ? overview.advisors : undefined;
	const status = (["error", "quota_exhausted", "running", "idle"] as const).find(s => advisors?.some(a => a.status === s));
	return {
		shape: String(read("composer.shape") ?? "band"), theme: ui.theme,
		readTreePosition: treeReader(manager, sessionId),
		facts: {
			now, cwd: ctx.cwd, home: homedir(), hostname: hostname().split(".")[0], profile: getActiveProfile(),
			sessionId, sessionName: manager.getSessionName(),
			model: model && { id: model.id, name: model.name, provider: model.provider, thinking: model.thinking !== undefined },
			thinkingLevel: live?.state.thinkingLevel ?? api.getThinkingLevel(), autoThinking: live?.isAutoThinking,
			slowModeLabel: live?.getAnthropicSlowModeLabel(),
			autoResolvedLevel: live?.isAutoThinking ? live.autoResolvedThinkingLevel() : undefined,
			fastTier: model && live?.isFastModeActive() ? live.effectiveServiceTier(model) === "ultrafast" ? "ultrafast" : "priority" : undefined,
			advisor: status && advisors ? { status, yielded: advisors.every(a => a.yielded) } : undefined,
			usage: { ...usage, agentCache: data.agentCache, aiu: sessionAiu({ nano: usage.aiuNano, unknownCalls: usage.aiuUnknownCalls }, tree?.aiu) },
			subagentTreeCost: tree?.cost,
			usingSubscription: !!model && ctx.modelRegistry.isUsingSubscription(model),
			pricingPeriod: model?.cost && getTimeBasedPricingPeriod(model.cost, now), forkBaseline: manager.getForkBaseline?.(),
			advisorCost: advisorCost && live ? { cost: advisorCost, usingSubscription: live.isAdvisorUsingSubscription() } : undefined,
			context, autoCompact, compaction: autoCompact ? getSessionCompactionBoundaries(settings, window, model) ?? undefined : undefined,
			speculation: live?.compactionSpeculation, promptCache: local?.getPromptCacheStatus(now, context.tokens),
			subagents: data.agents, jobs: data.jobs, tokensPerSecond: data.rate,
			plan: modes?.plan.status === "active", prewalk: !!live?.getPrewalkState(), vibe: modes?.vibe.status === "active",
			precise: modes?.precise.status === "active",
			goal: modes && modes.goal.status !== "inactive" ? {
				enabled: true, paused: modes.goal.status === "paused", status: goal?.status,
				tokensUsed: goal?.tokensUsed, tokenBudget: goal?.tokenBudget, showBudget: !!read("goal.statusInFooter"),
			} : undefined,
			loop: modes && modes.loop.status !== "inactive" ? { state: modes.loop.status === "active" ? "running" : "paused" } : undefined,
			vim: state?.mode ? {
				mode: state.mode, selectedLines: state.selectedLines, pending: read("tui.vimShowCommand") === false ? "" : state.pending,
				display: display === "none" || display === "icon" ? display : "text",
			} : undefined,
			// The frame owns its elapsed meter and extension statuses; wall time isn't active time.
			activeMs: 0, hooks: [], turnStartedAt: live?.runStartedAt,
		},
	};
}
