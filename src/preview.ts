import { clip, width, type Lang, type Layout, type Segment } from "./model.ts";
import { sessionPreview } from "./session-preview.ts";
import type { SessionView } from "./session.ts";

const mint = "89;223;188";
const lavender = "182;161;255";
const warm = "255;189;116";
const muted = "134;149;173";
const white = "224;232;244";
const reset = "\x1b[0m";
const dividers = {
	block: " ▪ ", pipe: " │ ", slash: " / ", powerline: " ▶ ", "powerline-thin": " › ", ascii: " | ", none: " ",
};

function paint(text: string, color: string): string {
	return text ? `\x1b[38;2;${color}m${text}${reset}` : "";
}

// A fictional session: 48k of 128k context, 24k cache reads and 6k writes.
export function preview(layout: Layout, columns: number, lang: Lang, session?: SessionView): string {
	if (columns <= 0) return "";
	const ru = lang === "ru";
	const { model, path, git, time, pi, usage } = layout.segmentOptions;
	const accent = layout.sessionAccent ? lavender : mint;
	const divider = paint(dividers[layout.separator], muted);
	const embedded = layout.contextLine === "embedded";
	let percent = false;
	let capacity = false;

	function segment(id: Segment): string {
		switch (id) {
			case "pi": return paint(pi?.showProfile !== false ? "π demo" : "π", accent);
			case "status": return paint(ru ? "● работа" : "● running", mint)
				+ (layout.showHookStatus ? paint(" · lint", muted) : "");
			case "model": {
				const name = model?.display === "id" ? "nova-pro-v2" : model?.display === "full" ? "nova-pro-v2 (Nova Pro)" : "Nova Pro";
				const provider = model?.showProvider ? "demo/" : "";
				const level = model?.showThinkingLevel === false ? "" : layout.compactThinkingLevel ? " · H" : " · high";
				const title = provider + name;
				return paint(model?.maxLength === undefined ? title : clip(title, model.maxLength), lavender) + paint(level, muted);
			}
			case "mode": return paint("plan", warm);
			case "path": {
				const home = path?.abbreviate === false ? "/home/demo" : "~";
				const label = home + (path?.stripWorkPrefix === false ? "/work" : "") + "/demo/studio";
				const max = path?.maxLength ?? 40;
				if (label.length <= max) return paint(label, white);
				return paint(path?.truncate === "end" || max <= 1 ? clip(label, max) : "…" + label.slice(1 - max), white);
			}
			case "git": {
				const parts = [];
				if (git?.showBranch !== false) parts.push(paint("feat/demo", mint));
				if (git?.showStaged !== false) parts.push(paint("+3", mint));
				if (git?.showUnstaged !== false) parts.push(paint("~2", warm));
				if (git?.showUntracked !== false) parts.push(paint("?1", muted));
				return parts.join(" ");
			}
			case "pr": return paint("PR #42", lavender);
			case "subagents": return paint(ru ? "2 агента" : "2 agents", lavender);
			case "token_in": return paint("↑ 36k", white);
			case "token_out": return paint("↓ 6k", white);
			case "token_total": return paint("Σ 48k", white);
			case "token_rate": return paint(ru ? "64 ток/с" : "64 tok/s", mint);
			case "cost": return paint("$0.84", warm);
			case "context_pct":
				percent = true;
				return embedded ? "" : paint("38%", mint);
			case "context_total":
				capacity = true;
				return embedded ? "" : paint("128k", white);
			case "time_spent": return paint(ru ? "12м 08с" : "12m 08s", white);
			case "time": {
				const twelve = time?.format === "12h";
				return paint((twelve ? "2" : "14") + ":32" + (time?.showSeconds ? ":08" : "") + (twelve ? " PM" : ""), white);
			}
			case "session": return paint("#d3a0", accent);
			case "hostname": return paint("demo.local", muted);
			case "cache_read": return paint(ru ? "чт. 24k" : "read 24k", mint);
			case "cache_write": return paint(ru ? "зап. 6k" : "write 6k", white);
			case "cache_hit": return paint(ru ? "попад. 80%" : "hit 80%", mint);
			case "cache": return paint(ru ? "● кеш" : "● cache", mint);
			case "session_name": return paint("demo-run", accent);
			case "usage": return paint("5h 27% (3h)" + (usage?.showResetCredits !== false ? " ✦ 2" : ""), warm);
			case "collab": return paint(ru ? "группа 3" : "team 3", white);
			case "stream": return paint(ru ? "≈ поток" : "≈ live", mint);
			case "vim": return paint("NORMAL", lavender);
			case "tree": return paint(ru ? "ветка 2/4" : "fork 2/4", muted);
		}
	}

	if (session) return sessionPreview(layout, columns, lang, session, id => {
		const sample = segment(id);
		return sample ? paint("~", muted) + sample : "";
	});
	const left = layout.leftSegments.map(segment).filter(Boolean).join(divider);
	const right = layout.rightSegments.map(segment).filter(Boolean).join(divider);
	const leftWidth = width(left);
	const rightWidth = width(right);
	const gap = columns - leftWidth - rightWidth;
	const room = gap - Number(!!left) - Number(!!right);
	if (layout.contextLine !== "off") {
		let label = "";
		if (embedded) label = percent && capacity ? "38% · 128k" : percent ? "38%" : capacity ? "128k" : "";
		else label = layout.contextLine === "percentage" ? "38%" : "48k/128k · 38%";
		const spare = room - width(label) - (embedded ? 2 : 3);
		if (spare >= 0) {
			const filled = Math.round(spare * 48 / 128);
			const bar = paint("[", muted) + paint("━".repeat(filled), mint)
				+ (embedded ? paint(label, white) : "") + paint("─".repeat(spare - filled) + "]", muted)
				+ (embedded ? "" : paint(" " + label, white));
			return (left ? left + " " : "") + bar + (right ? " " + right : "");
		}
		if (!left && !right) return paint(clip(label || "─", columns), mint);
		if (label && room >= width(label)) {
			return left + " ".repeat(gap - width(label) - Number(!!right)) + paint(label, mint) + (right ? " " + right : "");
		}
	}
	if (!right) return clip(left, columns);
	if (gap > 0 || (!left && gap === 0)) return left + " ".repeat(gap) + right;
	if (!left || columns < 3) return clip(left || right, columns);

	// Keep small right-hand readouts intact before truncating a long project path.
	const budget = columns - 1;
	const rightLimit = Math.min(rightWidth, Math.max(Math.floor(budget / 2), budget - leftWidth));
	const first = clip(left, budget - rightLimit);
	const last = clip(right, rightLimit);
	return first + " ".repeat(columns - width(first) - width(last)) + last;
}
