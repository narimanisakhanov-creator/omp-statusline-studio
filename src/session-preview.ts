import * as auth from "@oh-my-pi/pi-catalog/compat/auth";
import { sanitizeStatusText } from "@oh-my-pi/pi-coding-agent/modes/view-model/chrome/shared";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import type { LookPiece, SegLook } from "@oh-my-pi/pi-coding-agent/ui/status/look";
import { shortenPath } from "@oh-my-pi/pi-coding-agent/utils/render-utils";
import { truncate, truncateStart } from "@oh-my-pi/pi-tui/text/width";
import { formatDuration, formatNumber, sanitizeText } from "@oh-my-pi/pi-utils";
import { homedir, tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { costLabel } from "./billing.ts";
import type { Layout, Segment } from "./model.ts";
import type { SessionView } from "./session.ts";

// The catalog module exists on 19.6.x, but those hosts export no display-name helper and show IDs.
const providerDisplayName = "providerDisplayName" in auth && typeof auth.providerDisplayName === "function"
	? auth.providerDisplayName : undefined;

// Sanitize before styling; in particular never allow an OSC hyperlink from a title, path or branch.
function clean(text: string): string {
	return sanitizeText(text).replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, "");
}

// OMP bundles modes/* but not ui/status/segments. Keep the look-only adapter
// aligned with segmentView in SDK contract tests; never emit clickable links.
function statusText(text: string): string {
	return sanitizeStatusText(text.replace(/[\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, ""));
}

function modelPieces(row: Layout, f: StatusFacts, s: string): LookPiece[] {
	const opts = row.segmentOptions.model;
	const id = f.model?.id || "no-model";
	const name = (f.model?.name || id).replace(/^Claude /, "");
	let label = opts?.display === "id" ? id : opts?.display === "full" && name !== id ? `${id} (${name})` : name;
	if (opts?.showProvider && f.model?.provider) {
		const provider = f.model.provider;
		const prefix = opts.display === "id" || opts.display === "full" ? provider : providerDisplayName?.(provider) ?? provider;
		label = `${prefix}/${label}`;
	}
	label = statusText(label);
	if (opts?.maxLength !== undefined) label = truncate(label, opts.maxLength);
	const effort = f.model?.thinking && opts?.showThinkingLevel !== false;
	const level = f.thinkingLevel ?? "off";
	const icon = f.autoThinking ? "thinking.autoPending" : level === "off" ? "status.disabled" : `thinking.${level}`;
	const pieces: LookPiece[] = [];
	if (effort && row.compactThinkingLevel) {
		pieces.push({ icon, lead: true, s, else: clean(level) });
		if (f.autoThinking && f.autoResolvedLevel) {
			const resolved = f.autoResolvedLevel;
			pieces.push({ icon: resolved === "off" ? "status.disabled" : `thinking.${resolved}`, lead: true, s, else: `${clean(resolved)} ` });
		}
	} else pieces.push({ icon: "model", s });
	pieces.push({ t: label, s });
	if (f.advisor) {
		const colors = { error: "error", quota_exhausted: "warning", running: "success", idle: "dim" };
		pieces.push({ icon: f.advisor.yielded ? ["advisorClosed", "advisor"] : "advisor", s: colors[f.advisor.status], space: "before" });
	}
	if (f.fastTier) pieces.push({ icon: f.fastTier === "ultrafast" ? "rocket" : "fast", space: "before", s });
	if (effort && !row.compactThinkingLevel) {
		pieces.push({ icon: "sep.dot", space: "none", s });
		if (f.autoThinking || level === "off") pieces.push({ icon, s }, { t: f.autoThinking ? clean(f.autoResolvedLevel ?? "auto") : "off", s });
		else pieces.push({ icon, s, space: "none", else: clean(level) });
	}
	if (f.slowModeLabel) pieces.push({ icon: "sep.dot", s: "warning", space: "none" }, { t: clean(f.slowModeLabel), s: "warning" });
	return pieces;
}

function directory(f: StatusFacts, title: string | undefined, opts: Layout["segmentOptions"]["path"] = {}): SegLook {
	let text = f.cwd, icon = "folder";
	const strip = opts.stripWorkPrefix !== false;
	if (strip && f.worktree) {
		const { projectName, worktreeName } = f.worktree;
		text = f.git?.branch === worktreeName ? projectName : `${projectName}/${worktreeName}`;
		icon = "worktree";
	} else {
		const home = f.home ?? homedir();
		if (strip) {
			const dir = resolve(text);
			const scratch = [tmpdir(), join(home, "tmp"), "/tmp", "/var/tmp"];
			if (process.platform === "darwin") scratch.push("/private/tmp", "/private/var/tmp");
			const roots = [...scratch, join(home, "Projects"), join(home, "repos"), "/work"];
			for (const [i, root] of roots.entries()) {
				const prefix = resolve(root) + sep;
				if (dir.startsWith(prefix) || dir === prefix.slice(0, -1)) {
					text = dir.slice(prefix.length) || text;
					if (i < scratch.length) icon = "scratchFolder";
					break;
				}
			}
		}
		if (opts.abbreviate !== false) text = shortenPath(text, home);
	}
	const cut = opts.truncate === "end" ? truncate : truncateStart;
	const s = "statusLinePath";
	const pieces: LookPiece[] = [{ icon, s }, { t: cut(clean(text), opts.maxLength ?? 40), s }];
	if (f.activeRepoRoot && icon !== "worktree") pieces.push({ t: ` ↳ ${clean(f.activeRepoRoot)}`, s });
	return { pieces, title, truncate: opts.truncate ?? "start" };
}

function gitPieces(f: StatusFacts, opts: Layout["segmentOptions"]["git"] = {}): LookPiece[] {
	const branch = opts.showBranch !== false && f.git?.branch;
	const status = f.git?.status;
	const dirty = status && (status.staged || status.unstaged || status.untracked);
	const s = dirty ? "statusLineGitDirty" : "statusLineGitClean";
	const pieces: LookPiece[] = [];
	if (branch) pieces.push({ icon: "branch", s }, { t: clean(branch), s });
	if (status) {
		const counts = [
			[opts.showUnstaged, status.unstaged, "*", "statusLineDirty"],
			[opts.showStaged, status.staged, "+", "statusLineStaged"],
			[opts.showUntracked, status.untracked, "?", "statusLineUntracked"],
		] as const;
		for (const [show, n, prefix, color] of counts) {
			if (!n || show === false) continue;
			if (pieces.length) pieces.push({ t: " ", s: branch && pieces.length === 2 ? s : undefined });
			else if (opts.showBranch === false) pieces.push({ icon: "git", s });
			pieces.push({ t: prefix + n, s: color });
		}
	}
	return pieces;
}

function vimPieces(vim: NonNullable<StatusFacts["vim"]>): LookPiece[] {
	const { mode, selectedLines, pending, display } = vim;
	const pieces: LookPiece[] = [];
	const s = mode === "insert" ? "success" : mode.startsWith("visual") ? "warning" : "accent";
	const count = selectedLines > 1 ? ` ${selectedLines}L` : "";
	if (display === "icon") {
		const icons = { insert: "vimInsert", normal: "vimNormal", visual: "vimVisual", "visual-line": "vimVisualLine", replace: "vimReplace" };
		pieces.push({ icon: icons[mode], space: "none", s });
		if (count) pieces.push({ t: count, s });
	} else if (display === "text") pieces.push({ t: (mode === "visual-line" ? "V-LINE" : mode.toUpperCase()) + count, s });
	if (pending) pieces.push({ t: (pieces.length ? " " : "") + clean(pending), s: "muted" });
	return pieces;
}

function pair(icon: string, t: string, s?: string): LookPiece[] {
	return [{ icon, s }, { t, s }];
}

function pieces(id: Exclude<Segment, "path" | "subagents" | "session_name">, row: Layout, view: SessionView, accent: string | undefined): LookPiece[] {
	const f = view.facts;
	const { usage: u, context: c } = f;
	const opts = row.segmentOptions;
	const stat = (n: number, icon: string, s: string) => n ? pair(icon, formatNumber(n), s) : [];
	switch (id) {
		case "pi": return [{ brand: f.turnStartedAt ?? null, s: f.turnStartedAt === undefined ? "dim" : accent ?? "accent",
			profile: opts.pi?.showProfile !== false && f.profile ? statusText(f.profile) || undefined : undefined }];
		case "model": return modelPieces(row, f, accent ?? "statusLineModel");
		case "vim": return f.vim ? vimPieces(f.vim) : [];
		case "mode": {
			if (f.plan) return pair("plan", "Plan", accent ?? "accent");
			if (f.prewalk) return pair("prewalk", "Prewalk", accent ?? "accent");
			const goal = f.goal;
			if (goal && (goal.paused || goal.enabled)) {
				const state = goal.status ?? (goal.paused ? "paused" : "active");
				const [icon, s] = ({
					active: ["goal", accent ?? "accent"], paused: [["pause", "status.pending"], "warning"],
					complete: ["status.success", "success"], "budget-limited": ["status.warning", "warning"], dropped: ["status.aborted", "dim"],
				} as const)[state];
				let t = "Goal";
				if (goal.showBudget && goal.tokensUsed !== undefined) {
					t += ` ${formatNumber(goal.tokensUsed)}`;
					if (goal.tokenBudget !== undefined) t += `/${formatNumber(goal.tokenBudget)}`;
				}
				return [{ icon, s }, { t, s }];
			}
			if (f.vibe) return pair("agents", "Vibe", accent ?? "accent");
			if (f.precise) return pair("precise", "Precise", accent ?? "accent");
			if (f.loop) return f.loop.state === "paused" ? pair("pause", "Loop paused", "warning") : pair("loop", "Loop running", "customMessageLabel");
			return [];
		}
		case "git": return gitPieces(f, opts.git);
		case "pr": return f.git?.pr ? pair("pr", `#${f.git.pr.number}`, accent ?? "accent") : [];
		case "token_in": return stat(u.input, "input", "statusLineSpend");
		case "token_out": return stat(u.output, "output", "statusLineOutput");
		case "token_total": return stat(u.input + u.output + u.cacheWrite + (u.orchestrationInput ?? 0) + (u.orchestrationOutput ?? 0), "tokens", "statusLineSpend");
		case "token_rate": return f.tokensPerSecond ? pair("throughput", `${f.tokensPerSecond.toFixed(1)} tok/s`, "statusLineOutput") : [];
		case "cache_write": return stat(u.cacheWrite, "cache", "statusLineOutput");
		case "cache_read": return stat(u.cacheRead, "cache", "statusLineSpend");
		case "cache_hit": {
			const cache = u.agentCache ?? u;
			const total = cache.input + cache.cacheWrite + cache.cacheRead;
			if (!cache.cacheRead || !total) return [];
			const rate = cache.cacheRead / total;
			return [{ icon: "cache" }, { t: `${(rate * 100).toFixed(2)}%`, s: "statusLineSpend" }];
		}
		case "cache": {
			if (!f.promptCache) return [];
			const warm = f.promptCache.state === "warm";
			return [{ icon: warm ? "cacheWarm" : "cacheCold", s: warm ? "dim" : "warning", space: "none" }];
		}
		case "cost": {
			const text = costLabel(f, view.theme.symbols);
			return text ? [{ t: text, s: "statusLineCost" }] : [];
		}
		case "context_pct": {
			const pct = c.percent ?? 0;
			// Match OMP's contextLevel: converting percentages back to tokens can round down at the boundary.
			const knownWindow = c.window > 0 && Number.isFinite(c.window);
			const s = pct >= 90 || (knownWindow && pct >= (500_000 / c.window) * 100) ? "error"
				: pct >= 70 || (knownWindow && pct >= (270_000 / c.window) * 100) ? "thinkingHigh"
				: pct >= 50 || (knownWindow && pct >= (150_000 / c.window) * 100) ? "warning" : "statusLineContext";
			const t = !c.window ? `${formatNumber(c.tokens)}/?` : (c.percent === null ? "" : `${pct.toFixed(1)}%/`) + formatNumber(c.window);
			const out: LookPiece[] = [{ icon: "context" }, { t, s }];
			if (f.autoCompact) out.push({ icon: "auto", space: "before", bare: true,
				s: f.speculation && f.speculation !== "idle" ? accent ?? "accent" : s });
			return out;
		}
		case "context_total": {
			if (!c.window) return [];
			const out = pair("context", formatNumber(c.window), "statusLineContext");
			if (c.compactions) out.push({ t: ` ×${c.compactions}`, s: "dim" });
			return out;
		}
		case "time_spent": return f.activeMs >= 1000 ? pair("time", formatDuration(f.activeMs)) : [];
		case "time": {
			const date = new Date(f.now), h = date.getHours();
			const twelve = opts.time?.format === "12h";
			const clock = date.toTimeString().slice(2, opts.time?.showSeconds ? 8 : 5);
			return pair("time", `${twelve ? h % 12 || 12 : h}${clock}${twelve ? h >= 12 ? "pm" : "am" : ""}`);
		}
		case "session": return pair("session", clean(f.sessionId ?? "").slice(0, 13) || "new");
		case "hostname": return f.hostname ? pair("host", clean(f.hostname), accent) : [];
		case "tree": {
			const position = f.treePosition ?? view.readTreePosition?.();
			if (!position) return [];
			const { branch, ahead } = position;
			const label = [branch && `${branch.index}/${branch.count}`, ahead > 0 && `${ahead} ahead`].filter(Boolean).join(" · ");
			return label ? [...pair("tree", label, "accent"), { t: " " }, { t: "/tree", s: "dim" }] : [];
		}
		case "status": {
			if (!f.hooks.length) return [];
			const statuses = f.hooks.map(statusText).filter(Boolean);
			return statuses.length ? [{ statuses, s: accent ?? "accent" }] : [];
		}
		case "usage": {
			const window = f.quota?.fiveHour;
			if (!window) return [];
			const color = window.percent >= 80 ? "error" : window.percent >= 50 ? "warning" : "muted";
			const out: LookPiece[] = [{ icon: "time" }, { t: "5h " }, { t: `${Math.round(window.percent)}%`, s: color }];
			const minutes = window.resetMinutes;
			if (minutes !== undefined) {
				const time = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h` + (minutes % 60 ? ` ${minutes % 60}m` : "");
				out.push({ t: ` (${time})`, s: "muted" });
			}
			const credits = f.quota?.resetCredits;
			if (opts.usage?.showResetCredits !== false && credits) {
				const { bankedCount, redeemableCount } = credits;
				const t = `✦ ${bankedCount}` + (redeemableCount === bankedCount ? "" : ` (${redeemableCount} usable)`);
				out.push({ icon: "sep.dot", space: "none" }, { t, s: redeemableCount > 0 ? "success" : "warning" });
			}
			return out;
		}
		case "collab": return f.collab ? [{ t: `⇄ collab${f.collab.role === "guest" ? " guest" : ""}:${f.collab.participantCount}`, s: accent ?? "accent" }] : [];
		case "stream": return f.stream ? [{ t: `● LIVE ${f.stream.viewers}`, s: "thinkingHigh" }] : [];
	}
}

// Only for an enabled slot without a look. A supplied reading always beats a snapshot limitation.
export function emptySegmentReason(id: Segment, row: Layout, f: StatusFacts): "git" | "vim" | "demo" | "zero" | "missing" {
	if (id === "git") {
		const git = row.segmentOptions.git;
		const allOff = git?.showBranch === false && git.showStaged === false && git.showUnstaged === false && git.showUntracked === false;
		if (allOff || gitPieces(f).length) return "git";
	}
	if (id === "vim" && f.vim?.display === "none") return "vim";
	if (id === "pr" || id === "usage" || id === "time_spent" || id === "status" || id === "collab" || id === "stream") {
		return "demo";
	}
	if (id === "cache_hit") {
		const cache = f.usage.agentCache ?? f.usage;
		return cache.input || cache.cacheWrite ? "zero" : "missing";
	}
	if (id === "token_in" || id === "token_out" || id === "token_total" || id === "cache_read" || id === "cache_write"
		|| id === "cost" || id === "subagents" || (id === "token_rate" && f.tokensPerSecond === 0)) return "zero";
	return "missing";
}

// The accent seed is read by each segment. Already normalized names need no further processing.
function sessionLabel(text: string): string {
	return /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]|^\s|\s$|  /u.test(text) ? statusText(text) : text;
}

export function segmentLook(id: Segment, row: Layout, view: SessionView): SegLook | undefined {
	if (id === "subagents") return; // OMP promotes this to a single right-hand badge.
	const { sessionName, pinned } = view.facts;
	const name = (row.sessionAccent || id === "session_name") && sessionName ? sessionLabel(sessionName) : undefined;
	const title = row.sessionAccent ? name || undefined : undefined;
	if (id === "path") return directory(view.facts, title, row.segmentOptions.path);
	const accent = title ? "sessionAccent" : undefined;
	if (id === "session_name") {
		if (!name) return;
		const label = { t: name, s: accent ?? "accent" };
		return { title, pieces: pinned ? [{ icon: "pin", s: "accent", bare: true }, label] : [label] };
	}
	const parts = pieces(id, row, view, accent);
	return parts.length ? { pieces: parts, title } : undefined;
}
