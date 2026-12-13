import { stripVTControlCharacters } from "node:util";
import { clip, width, type Lang, type Layout, type Segment } from "./model.ts";
import type { SessionView } from "./session.ts";

const mint = "89;223;188";
const lavender = "182;161;255";
const muted = "134;149;173";
const white = "224;232;244";
const reset = "\x1b[0m";
const dividers = { block: "▪", pipe: "│", slash: "/", powerline: "▶", "powerline-thin": "›", ascii: "|", none: "" };

function paint(text: string, color: string): string {
	return text ? `\x1b[38;2;${color}m${text}${reset}` : "";
}

function clean(text: string): string {
	return stripVTControlCharacters(text).replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, "").trim();
}

function count(value: number): string {
	if (value < 1_000) return String(value);
	// Switch units before rounding to 1000K or 1000M, as in OMP's formatNumber.
	const unit = value < 999_500 ? 1_000 : value < 999_500_000 ? 1_000_000 : 1_000_000_000;
	const scaled = value / unit;
	const short = scaled < 10 ? Number(scaled.toFixed(1)) : Math.round(scaled);
	return `${short}${unit === 1_000 ? "K" : unit === 1_000_000 ? "M" : "B"}`;
}

function agents(n: number, lang: Lang): string {
	if (lang === "en") return `${n} ${n === 1 ? "agent" : "agents"}`;
	const last = n % 100 >= 11 && n % 100 <= 14 ? 0 : n % 10;
	return `${n} ${last === 1 ? "агент" : last >= 2 && last <= 4 ? "агента" : "агентов"}`;
}

function modelLabel(layout: Layout, model: NonNullable<SessionView["model"]>): string {
	const options = layout.segmentOptions.model;
	const id = model.id;
	const name = (model.name || id).replace(/^Claude /, "");
	const display = options?.display === "id" ? id : options?.display === "full" && id !== name ? `${id} (${name})` : name;
	let label = clean(options?.showProvider && model.provider ? `${model.provider}/${display}` : display);
	if (options?.maxLength !== undefined) label = clip(label, options.maxLength);
	const effort = options?.showThinkingLevel !== false && model.thinking ? clean(model.thinkingIcon) : "";
	const compact = layout.compactThinkingLevel && !!effort;
	const icon = compact ? effort.split(" ", 1)[0] : clean(model.icon);
	const title = (icon ? icon + " " : "") + label;
	return paint(title, lavender) + (effort && !compact ? paint(` · ${effort}`, muted) : "");
}

function rule(cells: number, layout: Layout, view: SessionView, embedded: boolean): string {
	const accent = layout.sessionAccent ? lavender : mint;
	if (layout.contextLine === "off" || (view.percent === null && !view.window)) return paint("─".repeat(cells), accent);
	const pct = view.percent ?? 0;
	const mark = embedded && view.percent !== null ? `${pct > 0 && pct < 1 ? pct.toFixed(1) : Math.round(pct)}%` : "";
	const limit = embedded ? count(view.window) : "";
	// OMP reserves the window at the right edge before scaling the filled portion.
	const fits = embedded && cells >= limit.length + 2 + (mark ? mark.length + 2 : 0);
	if (fits && pct > 100) {
		return paint("─".repeat(cells - limit.length - mark.length - 1), accent) + paint(limit, white) + paint(`─${mark}`, mint);
	}
	const scale = fits ? cells - limit.length : cells;
	const used = Math.min(scale, Math.max(1, Math.round(scale * pct / 100)));
	const label = fits ? mark : "";
	const filled = label ? Math.min(used, scale - label.length - 1) : used;
	return paint("─".repeat(filled), accent) + paint(label, mint)
		+ paint("─".repeat(scale - filled - label.length), muted) + (fits ? paint(limit, white) : "");
}

interface Group {
	text: string;
	size: number;
	items: string[];
	divider: string;
	side: "left" | "right";
}

function group(items: string[], layout: Layout, view: SessionView, side: Group["side"]): Group {
	const symbol = items.length > 1 ? clean(view.divider?.(layout.separator, side) ?? dividers[layout.separator]) : "";
	const divider = symbol ? paint(` ${symbol} `, muted) : " ";
	const text = items.join(divider);
	return { text, size: width(text), items, divider, side };
}

// Fit from the outside in: keep a short trailing readout intact before clipping an earlier one.
function fit(group: Group, cells: number): string {
	if (group.size <= cells) return group.text;
	const { items, divider, side } = group;
	const gap = width(divider);
	let line = "";
	for (let i = 0; i < items.length; i++) {
		if (i) cells -= gap;
		if (cells <= 0) break;
		const item = items[side === "left" ? i : items.length - 1 - i];
		const part = clip(item, cells);
		if (!line) line = part;
		else line = side === "left" ? line + divider + part : part + divider + line;
		if (part !== item) break;
		cells -= width(part);
	}
	return line;
}

export function sessionPreview(layout: Layout, columns: number, lang: Lang, view: SessionView, fallback: (segment: Segment) => string): string {
	if (columns <= 0) return "";
	const framed = view.shape === "band" || view.shape === "box";
	const ru = lang === "ru";
	let hasContext = false;
	let hasOrdinary = false;
	let hasAgents = false;

	function segment(id: Segment): string {
		switch (id) {
			case "vim": return view.vim ? paint(clean(view.vim), lavender) : "";
			case "model": return view.model ? modelLabel(layout, view.model) : "";
			case "token_in": return view.input > 0 ? paint(`↑ ${count(view.input)}`, white) : "";
			case "token_out": return view.output > 0 ? paint(`↓ ${count(view.output)}`, white) : "";
			case "token_total": return view.total > 0 ? paint(`Σ ${count(view.total)}`, white) : "";
			case "cache_read": return view.cacheRead > 0 ? paint(`${ru ? "чт." : "read"} ${count(view.cacheRead)}`, mint) : "";
			case "cache_write": return view.cacheWrite > 0 ? paint(`${ru ? "зап." : "write"} ${count(view.cacheWrite)}`, white) : "";
			case "token_rate": return view.rate && view.rate > 0 ? paint(`${view.rate.toFixed(1)} tok/s`, mint) : "";
			default: {
				if (id === "session_name" && view.shape === "band") return "";
				const text = fallback(id);
				return text.includes("\x1b") && !text.endsWith(reset) ? text + reset : text;
			}
		}
	}

	// Resolve visibility before moving the context: a configured but inactive Vim isn't a neighbour.
	const labels: Partial<Record<Segment, string>> = {};
	for (const ids of [layout.leftSegments, layout.rightSegments]) {
		for (const id of ids) {
			if (id === "context_pct" || id === "context_total") hasContext = true;
			else if (id === "subagents") hasAgents = true;
			else {
				const text = segment(id);
				if (text) {
					labels[id] = text;
					hasOrdinary = true;
				}
			}
		}
	}
	const embedded = framed && layout.contextLine === "embedded" && view.window > 0 && hasContext && hasOrdinary;
	if (hasContext && !embedded) {
		const capacity = view.window > 0 ? count(view.window) : "";
		labels.context_total = paint(capacity, white);
		labels.context_pct = paint(view.percent === null ? capacity : `${view.percent.toFixed(1)}%${capacity ? "/" + capacity : ""}`, mint);
	}
	function values(ids: Segment[]): string[] {
		const items: string[] = [];
		for (const id of ids) {
			const text = labels[id];
			if (text) items.push(text);
		}
		return items;
	}
	const left = group(values(layout.leftSegments), layout, view, "left");
	const readings = values(layout.rightSegments);
	if (hasAgents && view.agents > 0) readings.unshift(paint(agents(view.agents, lang), lavender));
	const right = group(readings, layout, view, "right");
	const gap = columns - left.size - right.size;
	const room = gap - Number(!!left.text) - Number(!!right.text);
	if (framed && room > 0) {
		return (left.text ? left.text + " " : "") + rule(room, layout, view, embedded) + (right.text ? " " + right.text : "");
	}
	if (!right.text) return fit(left, columns);
	if (gap > 0 || (!left.text && gap === 0)) return left.text + " ".repeat(gap) + right.text;
	if (!left.text) {
		const last = fit(right, columns);
		return " ".repeat(columns - width(last)) + last;
	}
	if (columns < 3) return fit(left, columns);

	const budget = columns - 1;
	const rightLimit = Math.min(right.size, Math.max(Math.floor(budget / 2), budget - left.size));
	const last = fit(right, rightLimit);
	const first = fit(left, budget - width(last));
	return first + " ".repeat(columns - width(first) - width(last)) + last;
}
