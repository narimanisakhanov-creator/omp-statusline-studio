import { isDeepStrictEqual as equal } from "node:util";
import { hint, lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { segmentFields, styleFields } from "./fields.ts";
import { clip, segments, width, type Layout, type Segment } from "./model.ts";
import type { Library } from "./storage.ts";

export type ZeroColor = Library["zeroColor"];
export const zeroColors = [undefined, "accent", "success", "warning"] as const;
const colorNames = [["Приглушённый", "Dim"], ["Акцент", "Accent"], ["Успех", "Success"], ["Внимание", "Warning"]] as const;
export function zeroLabel(color: ZeroColor, lang: 0 | 1) {
	return colorNames[zeroColors.indexOf(color)]![lang];
}

export interface LineState {
	layout: Layout;
	showZeros: boolean;
	zeroColor?: ZeroColor;
}

// A virtual viewport can narrow the painter, never stretch it beyond the host.
function comparisonWidths(columns: number) {
	return [columns, ...[50, 80, 120].filter(w => w < columns)];
}

function differences(before: LineState, after: LineState, lang: 0 | 1): string[] {
	const a = before.layout, b = after.layout;
	const lines: string[] = [];
	const change = (label: string, from: string, to: string) => {
		if (from !== to) lines.push(`${white(label)}  ${muted(from)} → ${mint(to)}`);
	};
	for (const side of ["leftSegments", "rightSegments"] as const) {
		if (equal(a[side], b[side])) continue;
		const label = side === "leftSegments" ? (lang ? "Left" : "Слева") : (lang ? "Right" : "Справа");
		const list = (l: Layout) => l[side].map(id => segments[id][lang]).join(" · ") || "—";
		lines.push(`${white(label)}  ${muted(list(a))}`, `  → ${mint(list(b))}`);
	}
	for (const field of styleFields) change(field.label[lang], field.value(a, lang), field.value(b, lang));
	for (const id of Object.keys(segments) as Segment[]) {
		for (const field of segmentFields(id)) {
			change(`${segments[id][lang]} · ${field.label[lang]}`, field.value(a, lang), field.value(b, lang));
		}
	}
	const on = (value: boolean) => value ? (lang ? "On" : "Вкл") : (lang ? "Off" : "Выкл");
	change(lang ? "Zero counters" : "Нулевые счётчики", on(before.showZeros), on(after.showZeros));
	change(lang ? "Zero colour" : "Цвет нулей", zeroLabel(before.zeroColor, lang), zeroLabel(after.zeroColor, lang));
	return lines;
}

export class Comparison {
	private widths: number[] = [];
	private requested?: number;
	private offset = 0;
	private last = 0;
	private changes?: { lang: 0 | 1; lines: string[] };

	input(key: string) {
		if (key === "up" || key === "down") this.offset = Math.max(0, Math.min(this.last, this.offset + (key === "up" ? -1 : 1)));
		if ((key === "left" || key === "right") && this.widths.length) {
			const i = this.requested ? this.widths.indexOf(this.requested) : 0;
			const n = this.widths.length;
			const index = (Math.max(0, i) + (key === "right" ? 1 : -1) + n) % n;
			this.requested = index ? this.widths[index] : undefined;
		}
	}

	render(columns: number, rows: number, lang: 0 | 1, source: string, before: LineState, after: LineState,
		paint: (state: LineState, cells: number) => string[]) {
		if (this.widths[0] !== columns) this.widths = comparisonWidths(columns);
		const cells = Math.min(this.requested ?? columns, columns);
		const n = columns - 2;
		const t = (ru: string, en: string) => lang ? en : ru;
		const label = (text: string) => " " + clip(text, n);
		const lines: string[] = [];
		const footer = label(hint("Esc", t("Назад", "Back")) + "   " + hint("V", source) + "   " + hint("L", lang ? "RU" : "EN"));
		const title = mint(t("Сравнение", "Compare"));
		const size = (this.widths.length > 1 ? warm("←→ ") : "") + white(`${cells} / ${columns}`);
		if (rows >= 6) lines.push(label(pad(title, n - width(size)) + size));
		for (const state of [before, after]) {
			lines.push(label(state === before ? lavender(t("До · профиль", "Before · profile")) : mint(t("После · черновик", "After · draft"))));
			const bars = paint(state, cells);
			if (!bars.length) lines.push(label(muted(t("Нет данных или места", "No data or space"))));
			else lines.push(...bars);
		}
		if (lines.length >= rows) {
			for (let i = lines.length - 1; i >= 0 && lines.length >= rows; i--) if (!lines[i]) lines.splice(i, 1);
		}
		const room = rows - lines.length - 1;
		if (room > 0) {
			// The draft cannot be edited until this comparison is dismissed.
			if (this.changes?.lang !== lang) {
				const details = differences(before, after, lang);
				if (!details.length) details.push(muted(t("Нет изменений в отображении", "No display changes")));
				this.changes = { lang, lines: details };
			}
			const changes = this.changes.lines;
			const scroll = changes.length > room;
			const count = Math.max(1, room - Number(scroll));
			this.last = Math.max(0, changes.length - count);
			this.offset = Math.min(this.offset, this.last);
			if (scroll && room > 1) lines.push(label(hint("↑↓", `${this.offset + 1}–${this.offset + count}/${changes.length}`)));
			for (let i = this.offset; i < Math.min(this.offset + count, changes.length); i++) lines.push(label(changes[i]!));
		}
		lines.length = Math.min(rows - 1, lines.length);
		lines.push(footer);
		return lines;
	}
}
