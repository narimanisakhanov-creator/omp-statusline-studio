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
	private source?: string;
	private changes?: { lang: 0 | 1; lines: string[] };

	input(key: string) {
		if (key === "up" || key === "down") this.offset = Math.max(0, Math.min(this.last, this.offset + (key === "up" ? -1 : 1)));
		if ((key === "left" || key === "right") && this.widths.length) {
			const i = this.requested ? this.widths.indexOf(this.requested) : 0;
			const n = this.widths.length;
			const index = (Math.max(0, i) + (key === "right" ? 1 : -1) + n) % n;
			this.requested = index ? this.widths[index] : undefined;
			this.offset = 0;
		}
	}

	render(columns: number, rows: number, lang: 0 | 1, source: string, before: LineState, after: LineState,
		paint: (state: LineState, cells: number) => string[], describe: (state: LineState, cells: number) => string[]) {
		if (this.widths[0] !== columns) {
			this.widths = [columns, ...[30, 50, 80, 120, 160].filter(w => w !== columns)];
			this.offset = 0;
		}
		if (this.source !== source || this.changes?.lang !== lang) {
			this.source = source;
			this.offset = 0;
		}
		const cells = this.requested ?? columns;
		const measured = cells > columns;
		const n = columns - 2;
		const t = (ru: string, en: string) => lang ? en : ru;
		const label = (text: string) => " " + clip(text, n);
		const lines: string[] = [];
		const footer = label(hint("Enter", t("Назад", "Back")) + "  " + hint("V", source) + "  " + hint("L", lang ? "RU" : "EN"));
		const title = measured ? warm(t("Только расчёт", "Estimate only")) : mint(t("Сравнение", "Compare"));
		const size = warm("←→ ") + white(`${cells} / ${columns}`);
		if (rows >= 4) lines.push(label(pad(title, n - width(size)) + size));
		const prior = describe(before, cells);
		const draft = describe(after, cells);
		let a = measured ? [] : paint(before, cells), b = measured ? [] : paint(after, cells);
		const available = rows - lines.length - 3;
		if (a.length + b.length >= available) {
			a = a.filter(Boolean);
			b = b.filter(Boolean);
		}
		const details: string[] = [];
		function explain(prefix: string, losses: string[]) {
			for (const loss of losses) {
				let line = prefix;
				for (const word of loss.split(" ")) {
					if (width(line) + width(word) + 1 > n) {
						details.push(line);
						line = " ";
					}
					line += " " + word;
				}
				details.push(line);
			}
		}
		const both = equal(prior, draft);
		explain(both ? white(t("Оба", "Both")) : mint(t("После", "After")), draft);
		if (!both) explain(lavender(t("До", "Before")), prior);
		const fits = available >= a.length + b.length + Number(details.length > 0);
		for (const [opening, losses, bars] of [[true, prior, a], [false, draft, b]] as const) {
			const heading = opening ? lavender(n < 32 ? t("До", "Before") : t("До · профиль", "Before · profile"))
				: mint(n < 32 ? t("После", "After") : t("После · черновик", "After · draft"));
			const status = !losses.length ? muted(t(" · без потерь", " · no losses"))
				: warm(` · ${t("причин", "reasons")}: ${losses.length}`);
			lines.push(label(heading + status));
			if (fits) lines.push(...bars);
		}
		const room = rows - lines.length - 1;
		if (room > 0) {
			// The draft cannot be edited until this comparison is dismissed.
			if (this.changes?.lang !== lang) {
				const details = differences(before, after, lang);
				if (!details.length) details.push(muted(t("Нет изменений в отображении", "No display changes")));
				this.changes = { lang, lines: details };
			}
			const changes = details.length ? details.concat(this.changes.lines) : this.changes.lines;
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
