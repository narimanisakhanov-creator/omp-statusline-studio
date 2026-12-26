import { clip, layoutAt, width, type Layout } from "./model.ts";
import { hint, lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { segmentFields, styleFields } from "./fields.ts";
import { inspectorWidth, segmentPanel } from "./segment-panel.ts";
import { segmentMap } from "./segment-map.ts";
import { isDeepStrictEqual as equal } from "node:util";
import { builtins } from "./presets.ts";
import { preview, previewSegment, resetPreview, visibilityHint } from "./preview.ts";
import { zeroLabel, type ZeroColor } from "./comparison.ts";
import type { SessionView } from "./session.ts";
import { zeroLine } from "./zeros.ts";
import { type EditorModel, tabs } from "./editor-model.ts";

interface Painted {
	view: SessionView;
	facts: SessionView["facts"];
	columns: number;
	rows: string[];
	selected?: { position: number; lang: 0 | 1; sample?: string; visibility?: string; inspector: boolean };
}

export class EditorView {
	private resetLines?: { lang: 0 | 1; compact: boolean; lines: string[] };
	private readonly painted = new WeakMap<Layout, Painted>();

	private paint(layout: Layout, view: SessionView, columns: number): Painted {
		const last = this.painted.get(layout);
		// An asynchronous checkout replaces the snapshot's facts, not the SessionView itself.
		if (last?.view === view && last.facts === view.facts && last.columns === columns) return last;
		const next = { view, facts: view.facts, columns, rows: preview(layout, columns, view) };
		this.painted.set(layout, next);
		return next;
	}

	private description(m: EditorModel, index: number): string {
		if (index < builtins.length) return builtins[index]![m.language];
		const l = m.preset(index).layout;
		const left = l.leftSegments.length, right = l.rightSegments.length;
		return m.language === "ru" ? `Свой · ${left} слева, ${right} справа` : `Personal · ${left} left, ${right} right`;
	}

	private zeros(m: EditorModel, session: SessionView, layout: Layout, color: ZeroColor, cells: number) {
		const { usage, tokensPerSecond, subagents } = session.facts;
		const { input, output, cacheWrite, orchestrationInput = 0, orchestrationOutput = 0 } = usage;
		const text = zeroLine(layout, { ...usage, total: input + output + cacheWrite + orchestrationInput + orchestrationOutput,
			agents: subagents, rate: tokensPerSecond ?? undefined }, m.language);
		return text ? session.theme.fg(color ?? "dim", clip(text, cells)) : "";
	}

	render(m: EditorModel, columns: number, rows: number): string[] {
		if (columns < 3 || rows < 1) {
			if (m.comparison?.previous) m.comparison.hidePage();
			return [];
		}
		m.columns = columns;
		if (m.tools) return m.tools.render(columns, rows);
		const n = columns - 2;
		const wide = n >= 76;
		const ru = m.language === "ru";
		const lang = ru ? 0 : 1;
		if (m.search) return m.search.render(lang, n, rows);
		const t = (a: string, b: string) => ru ? a : b;
		const pair = (a: string, b: string) => pad(a, Math.max(0, n - width(b))) + b;
		const rule = (label: string, info: string) => {
			const title = clip(info, Math.max(0, n - width(label) - 6));
			return `${label} ${muted("─".repeat(Math.max(1, n - width(label) - width(title) - 2)))} ${title}`;
		};
		const header: string[] = [];
		const body: string[] = [];
		const footer: string[] = [];
		const position = m.cursor[m.tab];
		const dialog = m.dialogs.open;
		const session = m.demo ? undefined : m.session;
		const view = session ?? m.sample;
		const source = session ? t("Снимок", "Snapshot") : t("Демо", "Demo");
		if (m.saveError !== undefined) {
			const lines: string[] = [];
			if (rows >= 4) lines.push(warm(t("Не удалось сохранить", "Save failed")));
			const tip = t("S → Пресеты → X Экспорт", "S → Presets → X Export");
			const limit = Math.max(1, rows - (rows >= 3 ? 2 : 1));
			let line = "";
			for (const char of m.saveError) {
				if (width(line + char) > n) {
					lines.push(white(line));
					if (lines.length >= limit) break;
					line = "";
				}
				line += char;
			}
			if (lines.length < limit) lines.push(white(line));
			if (rows >= 3) lines.push(muted(tip));
			if (rows >= 2) lines.push(warm("?  ") + hint("Esc / Enter", t("К правкам", "Back to edits")));
			return lines.map(s => " " + clip(s, n));
		}
		if (m.confirmingRestore) {
			const question = warm(t("Вернуть исходную строку?", "Restore the original line?"));
			const actions = pair(hint("Space", t("Вернуть", "Restore")), warm("? ") + (n < 30 ? warm("Esc") : hint("Esc", t("Назад", "Back"))));
			const lines = [question, muted(t("На момент первого сохранения библиотеки.", "As of the first library save.")),
				white(t("Правки строки и библиотеки будут потеряны.", "Draft and library edits will be lost.")), actions];
			if (rows < 4) lines.splice(1, 4 - rows);
			return lines.slice(0, rows).map(s => " " + clip(s, n));
		}
		if (m.comparison) {
			const { candidate, previous } = m.comparison;
			const draft = { layout: m.draft, showZeros: m.showZeros, zeroColor: m.zeroColor };
			const before = candidate ? draft : m.opening;
			const after = candidate ? { ...draft, layout: candidate.layout } : previous ?? draft;
			return m.comparison.render(columns, rows, lang, source, before, after, (state, cells) => {
				const bars = this.paint(state.layout, view, cells).rows;
				const extra = session && state.showZeros && this.zeros(m, session, state.layout, state.zeroColor, cells);
				return extra ? [...bars, extra] : bars;
			}, view);
		}
		const custom = t("Своя", "Custom");
		const profile = `${t("Профиль", "Profile")}: ${m.openingName ?? custom}`;
		const layout = m.layoutChanged, zeros = m.zerosChanged;
		const preset = m.draftPreset(layout);
		const target = preset?.name ?? (!layout ? m.nativeName : undefined) ?? custom;
		const libraryChanged = m.libraryChanged;
		const dirty = layout || zeros || preset !== m.active;
		const help = wide ? hint("?", t("Помощь", "Help")) : warm("?");
		const exit = n < 36 ? warm("Esc") : hint("Esc", t("Выход", "Exit"));
		const scope = layout ? t("глобально", "globally") : zeros ? t("нули глобально", "zeros globally") : t("библиотека", "library");
		const action = dirty ? `${clip(target, Math.max(1, n - width(exit) - width(scope) - 8))} ${scope}`
			: libraryChanged ? t("Сохранить библиотеку", "Save library")
			: m.language !== m.savedLang ? t("Сохранить язык", "Save language") : t("Закрыть без записи", "Close without saving");
		const shortAction = dirty ? t("Применить", "Apply") : libraryChanged || m.language !== m.savedLang
			? t("Сохранить", "Save") : t("Закрыть", "Close");
		const fullExit = help + "  " + exit;
		const compactApply = rows >= 10 && width(action) + 10 <= n && width(action) + 7 + width(fullExit) > n;
		const apply = compactApply ? pair(hint("Enter", action), warm(" Esc"))
			: n < 21 ? pair(hint("↵", shortAction), " " + help + " " + exit)
			: width(action) + 7 + width(fullExit) > n ? pair(hint("Enter", shortAction), " " + warm("? Esc"))
			: pair(hint("Enter", action), fullExit);
		const fullWidth = new Set<number>();
		const show = (bars: string[]) => {
			if (bars.length === 0) {
				header.push(muted(session ? t("Нет данных или места · V Демо", "No data or space · V Demo") : t("Пустая строка", "Empty status line")));
			}
			for (const bar of bars) {
				fullWidth.add(header.length);
				header.push(bar);
			}
		};
		const recheck = m.repairWidth && !dialog ? hint(t("B/И", "B"), t(`Назад к ${m.repairWidth}`, `Back to ${m.repairWidth}`)) : undefined;
		if (rows >= 11) {
			const title = wide ? `${mint("╱╱")} ${white("Studio")}  ${lavender(profile)}` : lavender(profile);
			const change = m.session ? hint(wide ? t("V/М", "V") : "V", source) + "  " : "";
			const refresh = session && m.refresh ? hint("F5", wide ? t("Обновить", "Refresh") : "↻") + "  " : "";
			const language = wide ? hint(t("L/Д", "L"), t("RU → EN", "EN → RU")) : hint("L", t("EN", "RU"));
			const compare = recheck ?? hint(wide ? t("B/И", "B") : "B", wide ? t("Сравнить", "Compare") : t("До/после", "Compare"));
			const previous = m.previous && !m.inspector && !dialog ? hint(t("P/З", "P"), t("Предыдущая", "Previous")) + "  " : "";
			const controls = previous + compare + "  " + refresh + change + language;
			const compact = previous + `${recheck ?? warm("B")} ${session && m.refresh ? warm("F5 ") : ""}${m.session ? warm("V ") : ""}${language}`;
			header.push(pair(title, dialog ? muted(source) : width(title) + width(controls) + 1 <= n ? controls : compact));
		}
		if (!dialog && rows >= 10) {
			const labels = ru ? ["Пресеты", "Состав", "Стиль"] : ["Presets", "Segments", "Style"];
			if (libraryChanged) labels[0] += "*";
			const nav = n < 40 ? mint(`› ${labels[tabs.indexOf(m.tab)]}`)
				: labels.map((label, i) => tabs[i] === m.tab ? mint(`› ${label}`) : muted(`  ${label}`)).join(" ");
			const counter = m.inspector ? `${t("Поле", "Field")} ${m.inspector.index + 1}/${m.inspector.fields.length}` : `${position + 1}/${m.count}`;
			let guides = "";
			if (!m.inspector) {
				const room = n - width(nav) - width(counter) - 6;
				if (m.past.length || m.future.length) {
					const history = [m.past.length ? hint(t("Z/Я", "Z"), t("Отменить", "Undo")) : "",
						m.future.length ? hint(t("Y/Н", "Y"), t("Повторить", "Redo")) : ""].filter(Boolean).join("  ");
					guides = width(history) + 2 <= room ? history + "  " :
						(m.past.length ? warm("Z↶ ") : "") + (m.future.length ? warm("Y↷ ") : "");
				}
			}
			header.push(pair(m.inspector ? nav : `${nav}  ${warm("Tab")}`, (compactApply ? warm("? ") : "") + guides + white(counter)));
		}
		if (rows >= 20) header.push("");
		const visible = layoutAt(m.draft, columns);
		const l = visible.leftSegments.length, r = visible.rightSegments.length;
		const variant = !m.draft.adaptive ? "" : visible === m.draft ? t("Широкая · ", "Wide · ") : t("Узкая · ", "Narrow · ");
		const counts = variant + t(`${l} слева   ${r} справа`, `${l} left   ${r} right`);
		const heading = mint(`${t("Черновик", "Draft")}${dirty ? "*" : ""} · ${target}`);
		const compactHelp = dialog && !m.dialogs.naming ? warm("? ") : "";
		if (rows < 11 && m.notice && !dialog) header.push(warm(m.notice[lang]));
		else if (rows < 11) header.push(pair(compactHelp + (n < 24 ? mint(`${dirty ? "* " : ""}${target}`) : heading), m.previous && !dialog && !m.inspector
			? (n < 27 ? warm(" P") : hint(t("P/З", "P"), t("Предыдущая", "Previous"))) : recheck ?? (n < 36 ? warm(" Tab") : lavender(clip(profile, Math.floor(n / 2))))));
		else if (width(heading) + 12 > n || n < 42) header.push(pair(compactHelp + heading, warm(source)));
		else header.push(rule(compactHelp + heading, m.notice ? warm(m.notice[lang]) : muted(counts)));
		const bars = this.paint(visible, view, columns).rows;
		const resetControl = !session && !dialog && m.tab === "segments" && !m.inspector;
		const compactResets = n < 27;
		let resets: string[] | undefined;
		if (resetControl && m.showDemoResets) {
			if (this.resetLines?.lang !== lang || this.resetLines.compact !== compactResets) {
				this.resetLines = { lang, compact: compactResets, lines: resetPreview(lang, compactResets) };
			}
			resets = this.resetLines.lines;
			// Reserve the toggle, selected segment and three action rows before showing the native bar.
			const space = rows - header.length - 5;
			if (space < resets.length + Math.max(1, bars.length)) {
				const packed = resets.join("  ");
				if (width(packed) <= n) resets = [packed];
			}
			while (header.length && header.length + resets.length + 5 > rows) header.pop();
		}
		const reserve = resets ? resets.length + 5 : 3;
		if (header.length + Math.max(1, bars.length) + reserve <= rows) show(bars);
		if (session && m.showZeros && rows >= 15) {
			const zeros = this.zeros(m, session, visible, m.zeroColor, n);
			if (zeros) header.push(zeros);
		}

		if (dialog) {
			// A picker needs room for the selection, the reason and the retry key.
			if (rows <= 3) header.length = 0;
			body.push(...m.dialogs.render(m.preset(m.cursor.presets), m.cursor.presets >= builtins.length,
				lang, n, rows - header.length));
		} else if (m.tab === "segments") {
			const { id } = m.order[position]!;
			const side = m.side(position);
			const editing = m.inspector?.index;
			if (editing !== undefined) {
				footer.push(`${hint("↑↓", t("Поле", "Field"))}   ${hint("←→ / Space", t("Изменить", "Change"))}`);
				footer.push(pair(hint("Enter", t("В черновик", "Keep in draft")), help + "  " + (n < 40 ? warm("Esc") : hint("Esc", t("Отменить правки", "Discard edits")))));
			} else {
				const select = hint("↑↓", t("Выбор", "Select"));
				const directions = side ? `${hint("←→", t("Сторона", "Side"))}  ${hint("-/+", t("Порядок", "Move"))}`
					: `${hint("←", t("Слева", "Left"))}  ${hint("→", t("Справа", "Right"))}`;
				footer.push(`${select}  ${directions}  ${hint("Space", side ? t("Выкл", "Off") : t("Вкл", "On"))}`);
				const edit = segmentFields(id).length ? hint(t("E/У", "E"), t("Настроить", "Edit field")) + "   " : "";
				const restore = m.canRestore ? hint(t("R/К", "R"), t("Вернуть", "Restore")) : "";
				footer.push(pair(edit + hint(t("S/Ы", "S"), t("Сохранить", "Save preset")), restore));
				footer.push(apply);
			}
			if (rows >= 20) footer.unshift("");
			const panelRows = resets ? resets.length + 1 : 0;
			while (footer.length > 1 && header.length + panelRows + footer.length >= rows) footer.shift();
			if (resetControl && rows > header.length + footer.length + 1) {
				const state = resets ? mint(t("Вкл", "On")) : muted(t("Выкл", "Off"));
				const name = compactResets ? t("Сбросы", "Free resets") : n >= 34 ? t("Бесплатные сбросы лимита", "Free limit resets") : t("Бесплатные сбросы", "Free limit resets");
				if (resets && (n < 18 || header.length + panelRows + footer.length >= rows)) {
					header.push(hint("T", t("Нужно 20×6", "Need 20×6")));
				} else {
					header.push(pair(hint(t("T/Е", "T"), name), state));
					if (resets) for (const line of resets) header.push(lavender(line));
				}
			}
			if (rows >= 20) header.push("");
			const bar = this.paint(visible, view, columns);
			if (bar.selected?.position !== position || bar.selected.lang !== lang) {
				bar.selected = { position, lang, inspector: false, visibility: visible === m.draft
					? visibilityHint(m.draft, position, columns, view, lang) : t("Правка широкой строки", "Editing wide layout") };
			}
			if ((wide || m.inspector) && !bar.selected.inspector) {
				bar.selected.sample = previewSegment(id, m.draft, inspectorWidth(n), view);
				bar.selected.inspector = true;
			}
			const { sample, visibility } = bar.selected;
			if (!wide && !m.inspector && visibility && rows > header.length + footer.length + 1) header.push(warm(visibility));
			if (rows - header.length - footer.length >= 3) header.push(segmentMap(m.draft, position, lang, n));
			if (rows >= 20) header.push("");
			m.page = Math.max(1, rows - header.length - footer.length);
			body.push(...segmentPanel({ draft: m.draft, order: m.order, position, lang, columns: n, rows: m.page,
				editing, sample, visibility, shared: m.order.some((slot, i) => i !== position && slot.id === id) }));
		} else {
			const pick = hint("↑↓", t("Выбор", "Select"));
			if (m.tab === "presets") {
				const selected = m.preset(position);
				// Keep the selected row and both primary actions even for a three-row rule composer.
				const free = rows - (rows < 10 ? 3 : 4);
				const same = selected === preset || equal(selected.layout, m.draft);
				const selectedBars = !same && header.length + 2 <= free ? this.paint(layoutAt(selected.layout, columns), view, columns).rows : undefined;
				const showSample = selectedBars && header.length + 1 + Math.max(1, selectedBars.length) <= free;
				const describe = !wide && rows >= 12 && header.length < free;
				if (showSample || ((describe || wide) && header.length < free && (!same || selected !== preset))) {
					header.push(rule(lavender(t("Просмотр", "Preview")), lavender(selected.name)));
					if (showSample) show(selectedBars);
				}
				if (describe && header.length < free && (showSample || (same && selected === preset))) {
					header.push(lavender(this.description(m, position)));
				}
				const load = hint("Space", t("В черновик", "Load draft"));
				const actions = hint(t("M/Ь", "M"), t("Действия", "Actions"));
				const compare = hint(wide ? t("A/Ф", "A") : "A", t("С черновиком", "vs draft"));
				const find = hint(wide ? t("F/А", "F") : "F", t("Поиск", "Find"));
				const tools = `${compare}  ${find}  ${actions}`;
				const select = `${hint("↑↓", t("Просмотр", "Preview"))}  ${load}`;
				if (width(select) + width(tools) + 2 <= n) footer.push(pair(select, tools));
				else if (width(load) + width(tools) + 2 <= n) footer.push(pair(load, tools));
				else footer.push(pair(load, n >= 36 ? `${warm("A")}  ${find}  ${warm("M")}` : warm("A F M")));
			} else footer.push(`${pick}   ${hint("←→ / Space", t("Изменить", "Change"))}`);
			const restore = m.canRestore ? hint(t("R/К", "R"), n < 42 ? t("Вернуть", "Restore") : t("Вернуть исходное", "Restore original")) : "";
			const favorite = wide && m.tab === "presets" ? "   " + hint(t("K/Л", "K"), t("Избранное", "Favorite")) : "";
			footer.push(pair(hint(t("S/Ы", "S"), wide ? t("Сохранить черновик", "Save draft as preset") : t("Сохранить", "Save draft")) + favorite, restore));
			footer.push(apply);
			if (rows < 10) {
				footer.splice(1, 1);
				if (rows < 7) footer.shift();
			}
			if (rows >= 20) {
				header.push("");
				footer.unshift("");
			}
			m.page = Math.max(1, rows - header.length - footer.length);
			const start = Math.max(0, Math.min(position - Math.floor(m.page / 2), m.count - m.page));
			for (let i = start; i < Math.min(start + m.page, m.count); i++) {
				const focused = i === position;
				const pointer = focused ? mint("› ") : "  ";
				const ink = focused ? mint : white;
				if (m.tab === "presets") {
					const preset = m.preset(i);
					const name = pointer + (m.favorites.includes(preset.name) ? warm("★ ") : "") + ink(preset.name);
					const active = preset === m.active;
					const mark = mint(t("Активен", "Active"));
					if (wide) {
						const row = pad(name, 36) + (focused ? lavender : muted)(this.description(m, i));
						body.push(active ? pair(row + "  ", mark) : row);
					} else body.push(active ? pair(name, mark) : i < builtins.length ? name : pair(name, muted(t("Свой", "Personal"))));
				} else {
					const field = styleFields[i];
					const color = i === styleFields.length;
					const label = field ? field.label[lang] : color ? t("Цвет нулей", "Zero colour") : t("Нулевые счётчики", "Zero counters");
					const value = field ? field.value(m.draft, lang) : color ? zeroLabel(m.zeroColor, lang) : m.showZeros ? t("Вкл", "On") : t("Выкл", "Off");
					const paint = color ? (s: string) => view.theme.fg(m.zeroColor ?? "dim", s) : focused ? mint : muted;
					body.push(pair(pointer + ink(label), paint(focused ? `‹ ${value} ›` : `${value}  `)));
				}
			}
		}
		header.push(...body, ...footer);
		header.length = Math.min(header.length, rows);
		for (let i = 0; i < header.length; i++) if (!fullWidth.has(i)) header[i] = " " + clip(header[i]!, n);
		return header;
	}
}
