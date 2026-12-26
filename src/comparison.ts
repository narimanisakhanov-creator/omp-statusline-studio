import { isDeepStrictEqual as equal } from "node:util";
import { hint, lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { segmentFields, styleFields } from "./fields.ts";
import { clip, layoutAt, segments, width, type Layout, type Preset, type Segment } from "./model.ts";
import { lossSummary, widthImpact, type LossTarget, type WidthImpact } from "./preview.ts";
import type { SessionView } from "./session.ts";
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

export function differences(before: LineState, after: LineState, lang: 0 | 1, plain = false): string[] {
	const a = before.layout, b = after.layout;
	const lines: string[] = [];
	const change = (label: string, from: string, to: string) => {
		if (from !== to) lines.push(plain ? `${label}  ${from} → ${to}` : `${white(label)}  ${muted(from)} → ${mint(to)}`);
	};
	for (const side of ["leftSegments", "rightSegments"] as const) {
		if (equal(a[side], b[side])) continue;
		const label = side === "leftSegments" ? (lang ? "Left" : "Слева") : (lang ? "Right" : "Справа");
		const list = (l: Layout) => l[side].map(id => segments[id][lang]).join(" · ") || "—";
		if (plain) lines.push(`${label}  ${list(a)}`, `→ ${list(b)}`);
		else lines.push(`${white(label)}  ${muted(list(a))}`, `  → ${mint(list(b))}`);
	}
	for (const field of styleFields) change(field.label[lang], field.value(a, lang), field.value(b, lang));
	for (const id of Object.keys(segments) as Segment[]) {
		for (const field of segmentFields(id)) {
			change(`${segments[id][lang]} · ${field.label[lang]}`, field.value(a, lang), field.value(b, lang));
		}
	}
	if (!equal(a.adaptive, b.adaptive)) {
		const label = lang ? "Narrow" : "Узкая";
		const threshold = (l: Layout) => l.adaptive ? `< ${l.adaptive.threshold}` : (lang ? "Off" : "Выкл");
		change(label, threshold(a), threshold(b));
		const from = a.adaptive?.narrow ?? a, to = b.adaptive?.narrow ?? b;
		const details = differences({ layout: from, showZeros: false }, { layout: to, showZeros: false }, lang, plain);
		if (details.length) lines.push(`${label}:`, ...details);
	}
	const on = (value: boolean) => value ? (lang ? "On" : "Вкл") : (lang ? "Off" : "Выкл");
	change(lang ? "Zero counters" : "Нулевые счётчики", on(before.showZeros), on(after.showZeros));
	change(lang ? "Zero colour" : "Цвет нулей", zeroLabel(before.zeroColor, lang), zeroLabel(after.zeroColor, lang));
	return lines;
}

interface WidthMeasurements {
	view: SessionView;
	facts: SessionView["facts"];
	lang: 0 | 1;
	byWidth: Map<number, { before: WidthImpact; after: WidthImpact }>;
}

export class Comparison {
	private widths: number[] = [];
	private readonly targets: LossTarget[] = [];
	private targetView?: SessionView;
	private targetFacts?: SessionView["facts"];
	private selected = 0;
	private overview = false;
	private measurements?: WidthMeasurements;
	private offset = 0;
	private last = 0;
	private source?: string;
	private changes?: { lang: 0 | 1; lines: string[] };
	private changesWidth = 0;

	canRestore = false;
	private pageSize = 0;
	private pageAnchor = 0;
	private lineStarts?: number[];
	private pagePending = false;

	constructor(private requested?: number, private readonly canJump = true, private canUndo = false,
		readonly previous?: LineState, readonly candidate?: Preset) {
		if (candidate) this.canJump = this.canUndo = false;
	}

	// Keep the reading anchor, but only a displayed page can accept arrows or Space.
	hidePage() {
		this.canRestore = this.pagePending = false;
		this.pageSize = 0;
	}

	input(key: string, view = this.targetView) {
		if (key === "escape" || (key === "enter" && !this.overview)) return "close";
		if (this.previous) {
			if (this.pageSize && !this.pagePending && (key === "up" || key === "down")) {
				const next = Math.min(this.last, Math.max(0, this.offset + (key === "up" ? -1 : 1)));
				// Use the last displayed geometry even when resize precedes the redraw.
				if (next !== this.offset) {
					this.offset = next;
					this.pageAnchor = this.lineStarts![next * this.pageSize]!;
				}
				this.pagePending = true;
				this.canRestore = false;
			}
			return;
		}
		if (key === "z" && this.canUndo) {
			this.canUndo = false;
			this.changes = this.measurements = undefined;
			this.targets.length = this.selected = this.offset = this.last = 0;
			return "undo";
		}
		if (key === "tab" || key === "backTab" || key === "enter") {
			this.overview = !this.overview;
			return;
		}
		// Input can outrun a redraw after V, F5 or an asynchronous checkout.
		if (!this.overview && this.targets.length && view === this.targetView && view?.facts === this.targetFacts) {
			if (key === "e") return { position: this.targets[this.selected]!.position, cells: this.requested ?? this.widths[0]! };
			if (key === "+" || key === "-") {
				const count = this.targets.length;
				this.selected = (this.selected + (key === "+" ? 1 : -1) + count) % count;
				return;
			}
		}
		const vertical = key === "up" || key === "down";
		const step = key === "right" || key === "down" ? 1 : -1;
		if (vertical && !this.overview) this.offset = Math.max(0, Math.min(this.last, this.offset + step));
		else if ((vertical || key === "left" || key === "right") && this.widths.length) {
			const i = this.requested ? this.widths.indexOf(this.requested) : 0;
			const n = this.widths.length;
			const index = (i + step + n) % n;
			this.requested = index ? this.widths[index] : undefined;
			this.targets.length = this.selected = 0;
			this.offset = 0;
		}
	}

	private targetHint(n: number, lang: 0 | 1) {
		const target = this.targets[this.selected];
		if (!target) return;
		const suffix = target.copy ? `#${target.copy}` : "";
		let pick = "";
		let key = lang ? "E" : "E/У";
		if (this.targets.length > 1) {
			const index = `${this.selected + 1}/${this.targets.length}`;
			const keyRoom = n - `-/+ ${index}  ${suffix}`.length;
			if (keyRoom < key.length) key = "E";
			pick = (keyRoom < key.length ? white(index) : hint("-/+", index)) + " ";
		}
		const jump = hint(key, lang ? "Segments" : "Состав");
		const room = n - width(pick);
		if (width(jump) + 2 + width(target.name) <= room) return pick + jump + "  " + mint(target.name);
		const available = room - width(key) - 1;
		if (width(target.name) <= available) return pick + warm(key) + " " + mint(target.name);
		// The copy number and the position in the loss list are different; preserve both.
		const space = available - suffix.length;
		const label = space > 1 && suffix ? clip(target.name, space - 1) + " " : clip(target.name, space);
		return pick + warm(key) + " " + mint(label + suffix);
	}

	private renderWidths(columns: number, rows: number, lang: 0 | 1, source: string, before: Layout, after: Layout, view: SessionView) {
		// Undo clears measurements; F5, V and asynchronous checkout can replace facts.
		if (this.measurements?.view !== view || this.measurements.facts !== view.facts || this.measurements.lang !== lang) {
			this.measurements = { view, facts: view.facts, lang, byWidth: new Map() };
		}
		const { byWidth } = this.measurements;
		const t = (ru: string, en: string) => lang ? en : ru;
		const n = columns - 2;
		const lines: string[] = [];
		const add = (text: string) => lines.push(" " + clip(text, n));
		const compact = n < 27;
		const col = compact ? Math.floor((n - 6) / 2) : 10;
		const example = n >= 35;
		const row = (cells: string, dropped: string, clipped: string, name: string) =>
			pad(cells, 6) + " " + pad(dropped, col - 1) + " " + pad(clipped, col - 1) + (example ? " " + name : "");
		if (rows >= 4) {
			const order = this.candidate
				? lavender(t("Черновик", "Draft")) + " → " + mint((compact ? "" : t("Пресет: ", "Preset: ")) + this.candidate.name)
				: lavender(t("До", "Before")) + " → " + mint(t("После", "After"));
			const title = mint(t("Ширины", "Widths")) + "  " + order;
			const mode = hint("V", source) + (n >= 40 ? "  " + hint("L", lang ? "RU" : "EN") : "");
			const room = n - width(mode) - 1;
			add(room >= width(order) ? pad(room >= width(title) ? title : order, room) + " " + mode : order);
		}
		if (rows >= 3) add(row(muted(t("Яч.", "Cols")), white(compact ? t("Нет", "Drop") : t("Не влезли", "No space")),
			white(compact ? t("Срез", "Cut") : t("Обрезано", "Clipped")), muted(this.candidate ? t("Пресет", "Preset") : t("Черновик", "Draft"))));
		const estimates = rows >= 5 && this.widths.some(cells => cells > columns);
		const page = Math.max(1, rows - lines.length - Number(estimates) - 1);
		const selected = this.widths.indexOf(this.requested ?? columns);
		const start = Math.max(0, Math.min(selected - Math.floor(page / 2), this.widths.length - page));
		const counts = (a: number, b: number) => {
			const ink = b > a ? warm : b < a ? mint : white;
			return ink(compact ? `${a}→${b}` : `${a} → ${b}`);
		};
		for (let i = start; i < Math.min(start + page, this.widths.length); i++) {
			const cells = this.widths[i]!;
			let pair = byWidth.get(cells);
			if (!pair) {
				const left = layoutAt(before, cells), right = layoutAt(after, cells);
				const prior = widthImpact(left, cells, view, lang);
				pair = { before: prior, after: left === right ? prior : widthImpact(right, cells, view, lang) };
				byWidth.set(cells, pair);
			}
			const { before: a, after: b } = pair;
			const size = (cells > columns ? "~" : "") + cells;
			add(row(i === selected ? mint(`› ${size}`) : white(`  ${size}`), counts(a.dropped, b.dropped),
				counts(a.clipped, b.clipped), b.example ? white(b.example) : muted("—")));
		}
		if (estimates) add(muted(t("~ Расчёт для окна шире", "~ Wider than this window")));
		if (rows > 1) add(warm("?  ") + (n < 23 ? warm("↑↓  Enter  Esc") : (n >= 36 ? hint("↑↓", t("Выбор", "Width")) : warm("↑↓"))
			+ "  " + hint("Enter", t("Детали", "Details")) + "  " + (compact ? warm("Esc") : hint("Esc", t("Назад", "Back")))));
		return lines;
	}

	render(columns: number, rows: number, lang: 0 | 1, source: string, before: LineState, after: LineState,
		paint: (state: LineState, cells: number) => string[], view: SessionView) {
		if (this.previous) {
			const n = columns - 2;
			const oldSize = this.pageSize;
			this.hidePage();
			if (rows < 1 || n < 1) return [];
			const cancel = hint("Esc", lang ? "Cancel" : "Отмена");
			const restore = hint("Space", lang ? "Restore" : "Вернуть");
			const heading = lang ? "Current → Previous" : "Текущая → Предыдущая";
			if (rows < 7 || width(heading) > n) {
				return [" " + clip(cancel + warm("  ?"), n)];
			}
			const rewrap = this.widths[0] !== columns || this.changes?.lang !== lang;
			if (rewrap) {
				this.widths = [columns];
				if (this.changes?.lang !== lang) this.pageAnchor = 0;
				const lines: string[] = [];
				const starts = this.lineStarts ??= [];
				starts.length = 0;
				let sourceEnd = 0;
				const append = (value: string, partEnd = sourceEnd) => {
					starts.push(partEnd - value.length);
					while (width(value) > n) {
						let end = 0, split = 0;
						for (const ch of value) {
							if (ch === " ") split = end;
							if (width(value.slice(0, end + ch.length)) > n) break;
							end += ch.length;
						}
						const cut = split || end;
						lines.push(value.slice(0, cut).trimEnd());
						value = value.slice(cut).trimStart();
						starts.push(partEnd - value.length);
					}
					lines.push(value);
				};
				for (const text of differences(before, after, lang, true)) {
					sourceEnd += text.length;
					let rest = text;
					const separator = rest.indexOf(" · ");
					if (separator > 0 && separator < rest.indexOf("  ") && width(rest.split("  ")[0]!) > n) {
						append(rest.slice(0, separator), sourceEnd - rest.length + separator);
						rest = rest.slice(separator + 3);
					}
					const labelEnd = rest.indexOf("  ");
					if (labelEnd > 0 && width(rest.split(" → ")[0]!) > n) {
						append(rest.slice(0, labelEnd), sourceEnd - rest.length + labelEnd);
						rest = rest.slice(labelEnd + 2);
					}
					const arrow = rest.indexOf(" → ");
					if (arrow > 0 && width(rest) > n && width(rest.slice(0, arrow)) <= n) {
						append(rest.slice(0, arrow), sourceEnd - rest.length + arrow);
						rest = rest.slice(arrow + 1);
					}
					append(rest);
				}
				this.changes = { lang, lines };
			}
			const changes = this.changes!.lines;
			const combined = width(restore) + width(cancel) + 2 <= n;
			const count = rows - (combined ? 3 : 4);
			this.pageSize = count;
			if (rewrap || oldSize !== count) {
				this.last = Math.max(0, Math.ceil(changes.length / count) - 1);
				// Never round the anchor itself: reflow may put it midway through a page.
				this.offset = 0;
				while (this.offset < this.last && this.lineStarts![(this.offset + 1) * count]! <= this.pageAnchor) this.offset++;
			}
			this.canRestore = changes.length > 0 && this.offset === this.last;
			const page = changes.slice(this.offset * count, (this.offset + 1) * count);
			if (!changes.length) page.push(lang ? "No display changes" : "Нет изменений");
			const nav = this.canRestore ? restore : this.last ? hint("↑↓", `${this.offset + 1}/${this.last + 1}`) : "";
			const help = warm("  ?");
			const actions = combined ? [nav + "  " + cancel] : [nav, cancel + help];
			const warning = warm(lang ? "Edits will be lost" : "Правки пропадут");
			return [mint(heading), ...page, combined ? warning + help : warning, ...actions].map(line => " " + line);
		}
		if (this.widths[0] !== columns) {
			// The overview can return to details and receive E before details redraw.
			if (this.requested === undefined) this.targets.length = this.selected = 0;
			this.widths = [columns, ...[30, 50, 80, 120, 160].filter(w => w !== columns)];
			// A repair may return to a former window width outside the standard sizes.
			if (this.requested && !this.widths.includes(this.requested)) this.widths.push(this.requested);
			this.measurements = undefined;
			this.offset = 0;
		}
		if (this.source !== source || this.changes?.lang !== lang) {
			this.source = source;
			this.offset = 0;
		}
		if (this.overview) return this.renderWidths(columns, rows, lang, source, before.layout, after.layout, view);
		const cells = this.requested ?? columns;
		const measured = cells > columns;
		const n = columns - 2;
		const t = (ru: string, en: string) => lang ? en : ru;
		const label = (text: string) => " " + clip(text, n);
		const lines: string[] = [];
		const undo = this.canUndo ? hint(t("Z/Я", "Z"), t("Отменить", "Undo")) + "  " : "";
		let footer: string;
		{
			const widths = hint("Tab", t("Ширины", "Widths"));
			const back = hint("Enter", t("Назад", "Back"));
			const modes = hint("V", source) + "  " + hint("L", lang ? "RU" : "EN");
			const roomForKeys = undo ? n - width(undo) : n;
			const controls = widths + "  " + (roomForKeys < 24 ? warm("Esc") : back) + "  " + (roomForKeys < 40 ? warm("V L") : modes);
			footer = undo + (undo && roomForKeys < 16 ? warm("Esc") : controls);
		}
		const size = warm("←→ ") + white(`${cells} / ${columns}`);
		const estimate = t("Только расчёт", "Estimate only");
		const title = measured ? warm(n - width(size) < width(estimate) ? t("Расчёт", "Est.") : estimate) : mint(t("Сравнение", "Compare"));
		this.targets.length = 0;
		this.targetView = view;
		this.targetFacts = view.facts;
		const left = layoutAt(before.layout, cells), right = layoutAt(after.layout, cells);
		// A narrow variant has its own segment order; E edits only the wide draft.
		const draft = lossSummary(right, cells, view, lang, this.canJump && right === after.layout ? this.targets : undefined);
		const prior = left === right ? draft : lossSummary(left, cells, view, lang);
		if (this.selected >= this.targets.length) this.selected = 0;
		if (rows >= 4) lines.push(label(pad(title, n - width(size)) + size));
		let jump = this.targetHint(n, lang);
		// Share the footer rather than dropping the estimate, headings or first detail.
		if (jump && rows >= 4 && rows <= 5) {
			const room = n - width(jump) - 2;
			if (width(footer) <= room) footer = jump + "  " + footer;
			else {
				const shortUndo = undo ? t("Z/Я ", "Z ") : "";
				if (room >= width(shortUndo + "Esc")) {
					const backKeys = room >= width(shortUndo + "Tab Esc") ? "Tab Esc" : "Esc";
					footer = jump + "  " + warm(shortUndo + backKeys);
				} else {
					// Keep the selection and copy number visible while cycling with +/-.
					footer = undo ? warm("Z ") + this.targetHint(n - 2, lang) : jump;
				}
			}
			jump = undefined;
		}
		const footerRows = jump && rows > 1 ? 2 : 1;
		const compact = rows <= 4 ? this.candidate : undefined;
		let a = measured || compact ? [] : paint(left === before.layout ? before : { ...before, layout: left }, cells);
		let b = measured || compact ? [] : paint(right === after.layout ? after : { ...after, layout: right }, cells);
		const available = rows - lines.length - 2 - footerRows;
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
		const current = this.candidate ? t("Черновик", "Draft") : t("До", "Before");
		const target = this.candidate ? t("Пресет", "Preset") : t("После", "After");
		explain(both ? white(t("Оба", "Both")) : mint(target), draft);
		if (!both) explain(lavender(current), prior);
		const fits = available > a.length + b.length;
		if (compact) {
			// Share one heading so a difference always fits above the return key at 3–4 rows.
			lines.push(label(lavender(current) + " → " + mint(compact.name)));
			footer = warm("Esc  ↑↓  Tab");
			if (measured && rows < 4) {
				footer = warm("Esc  ↑↓  ") + warm(n >= width(estimate) + 9 ? estimate : t("Расчёт", "Est."));
			}
		} else for (const [opening, losses, bars] of [[true, prior, a], [false, draft, b]] as const) {
			const heading = this.candidate
				? (opening ? lavender(current) : mint(`→ ${target}: ${this.candidate.name}`))
				: opening ? lavender(n < 32 ? current : t("До · профиль", "Before · profile"))
					: mint(n < 32 ? target : t("После · черновик", "After · draft"));
			const status = !losses.length ? muted(t(" · без потерь", " · no losses"))
				: warm(` · ${t("причин", "reasons")}: ${losses.length}`);
			lines.push(label(heading + status));
			if (fits) lines.push(...bars);
		}
		const room = rows - lines.length - footerRows;
		if (room > 0) {
			if (this.changes?.lang !== lang || this.changesWidth !== columns) {
				this.changesWidth = columns;
				const details = differences(before, after, lang).flatMap(line => {
					if (width(line) <= n || n < 1) return [line];
					const parts: string[] = [];
					let part = "";
					for (const char of line.replace(/\x1b\[[0-9;]*m/g, "")) {
						if (width(part + char) > n && part) { parts.push(part); part = ""; }
						part += char;
					}
					return [...parts, part];
				});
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
		lines.length = Math.min(rows - footerRows, lines.length);
		if (jump && rows > 1) lines.push(label(jump));
		lines.push(label(rows >= 6 ? warm("?  ") + footer : footer));
		return lines;
	}
}
