import { clip, segments, width, type Lang, type Layout, type Preset, type Segment, type Side } from "./model.ts";
import { LibraryDialogs, type Exchange, type LibraryEdit } from "./library.ts";
import { hint, lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { segmentFields, styleFields, type Words, type Setting } from "./fields.ts";
import { inspectorWidth, segmentPanel, type SegmentSlot } from "./segment-panel.ts";
import { segmentMap } from "./segment-map.ts";
import { isDeepStrictEqual as equal } from "node:util";
import { builtins } from "./presets.ts";
import { demo, preview, previewSegment, resetPreview, visibilityHint } from "./preview.ts";
import { Comparison, zeroColors, zeroLabel, type LineState, type ZeroColor } from "./comparison.ts";
import type { SessionView } from "./session.ts";
import { zeroLine } from "./zeros.ts";

interface Preferences {
	savedLang?: Lang;
	nativePreset?: string;
	exchange?: Exchange;
	activePreset?: string;
	detached?: boolean;
	showZeros?: boolean;
	zeroColor?: ZeroColor;
	session?: SessionView;
	refresh?: () => SessionView;
}

// v1.0 stored only layouts. Never trust a stale name or guess between identical aliases.
function matchingPreset(layout: Layout, saved: Preset[], preferred?: string): Preset | undefined {
	if (preferred) {
		const named = saved.find(p => p.name === preferred) ?? builtins.find(p => p.name === preferred);
		if (named && equal(named.layout, layout)) return named;
	}
	let match: Preset | undefined;
	for (const preset of saved) {
		if (!equal(preset.layout, layout)) continue;
		if (match) return;
		match = preset;
	}
	return match ?? builtins.find(p => equal(p.layout, layout));
}

export type Action =
	| { type: "cancel" }
	| ({ type: "apply"; presets: Preset[]; lang: Lang; activePreset?: string; detached?: true; libraryOnly?: true } & LineState)
	| { type: "restore"; lang: Lang }
	| { type: "previous"; lang: Lang };

type Inspector = { index: number; before: Layout; fields: readonly Setting[] };
const tabs = ["presets", "segments", "style"] as const;
const ids = Object.keys(segments) as Segment[];
const historyLimit = 64;

interface Revision {
	draft: Layout;
	source: Layout;
	saved: Preset[];
	order: SegmentSlot[];
	cursor: Record<typeof tabs[number], number>;
	active?: Preset;
	preferred?: Preset;
	showZeros: boolean;
	zeroColor?: ZeroColor;
}

const ansi: Record<string, string> = {
	A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", Z: "backTab",
	"1~": "home", "3~": "delete", "4~": "end", "5~": "pageUp", "6~": "pageDown", "7~": "home", "8~": "end",
	"15~": "refresh",
};
const controls: Record<string, string> = {
	"\x1b": "escape", "\r": "enter", "\n": "enter", "\t": "tab", "\b": "backspace", "\x7f": "backspace",
};
const kittyKeys = ["escape", "enter", "tab", "backspace", "insert", "delete", "left", "right", "up", "down", "pageUp", "pageDown", "home", "end"];
const shortcuts: Record<string, string> = {
	з: "p", е: "t",
	д: "l", ы: "s", в: "d", к: "r", м: "v", у: "e", "=": "+", ь: "m", с: "c", т: "n", ч: "x", ш: "i", я: "z", н: "y", и: "b",
};

// Keep text separate from shortcuts: a Cyrillic name must survive the keyboard mapping.
function decode(raw: string): { key: string; text?: string } | undefined {
	if (raw === "\x15") return { key: "clearName" };
	if (raw === "\x17") return { key: "eraseWord" };
	if (raw.startsWith("\x1b[200~") && raw.endsWith("\x1b[201~")) return { key: "", text: raw.slice(6, -6) };
	let shifted = false;
	let repeat = false;
	let key: string | undefined;
	if (raw.length > 1 && raw.startsWith("\x1b")) {
		const match = /^\x1b(?:\[|O)(\d*)(?::(\d*)(?::\d*)?)?(?:;(\d*)(?::(\d))?)?(?:;(\d+(?::\d+)*))?([u~ABCDHFZ])$/.exec(raw);
		if (!match) return;
		const [, code, shiftCode, modifiers, event, text, suffix] = match;
		const flags = (Number(modifiers || 1) - 1) & 63;
		if (flags === 4 && raw[1] === "[" && suffix === "u" && !text && (!event || event === "1")) {
			if (code === "117") return { key: "clearName" };
			if (code === "119") return { key: "eraseWord" };
		}
		if (event === "3" || flags > 1) return;
		shifted = flags === 1;
		repeat = event === "2";
		if (suffix === "u") {
			if (text?.includes(":")) {
				// One extra field detects overflow without splitting an unbounded event.
				const points = text.split(":", 33);
				if (points.length > 32) return;
				let value = "";
				for (const field of points) {
					const point = Number(field);
					if (!point || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return;
					value += String.fromCodePoint(point);
				}
				return { key: "", text: value };
			}
			key = code === "57368" ? "refresh" : kittyKeys[Number(code) - 57344];
			if (!key) {
				const point = Number(text || (shifted && shiftCode) || code);
				if (!point || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return;
				raw = String.fromCodePoint(point);
				if (shifted && !text && !shiftCode) raw = raw.toUpperCase();
			}
		} else {
			key = ansi[suffix === "~" ? `${code}~` : suffix!];
			if (!key) return;
		}
	}
	key ??= raw.length === 1 ? controls[raw] : undefined;
	if (key) {
		// Holding Enter after naming a preset must never apply the entire draft.
		if (repeat && (key === "enter" || key === "escape" || key === "tab" || key === "refresh")) return;
		if (shifted && key === "tab") key = "backTab";
		if (shifted && key === "up") key = "-";
		if (shifted && key === "down") key = "+";
		return { key };
	}
	const letter = raw.length === 1 ? raw.toLowerCase() : "";
	const shortcut = shortcuts[letter] ?? letter;
	if (repeat && ["e", " ", "s", "d", "x", "b", "r", "p", "t"].includes(shortcut)) return { key: "", text: raw };
	return { key: shortcut, text: raw };
}

interface Painted {
	view: SessionView;
	facts: SessionView["facts"];
	columns: number;
	rows: string[];
	selected?: { position: number; lang: 0 | 1; sample?: string; visibility?: string; inspector: boolean };
}

export class Editor {
	private draft: Layout;
	private source: Layout;
	private saved: Preset[];
	private tab: typeof tabs[number] = "presets";
	private readonly cursor = { presets: 0, segments: 0, style: 0 };
	private order: SegmentSlot[] = [];
	private page = 5;
	private readonly dialogs: LibraryDialogs;
	private readonly past: Revision[] = [];
	private readonly future: Revision[] = [];
	private inspector?: Inspector;
	private notice?: Words;
	private active?: Preset;
	private preferred?: Preset;
	private readonly openingName?: string;
	private readonly nativeName?: string;
	private readonly originalPresets: Preset[];
	private readonly savedLang: Lang;
	private readonly namedProfile: boolean;
	private readonly wasLinkedOrDetached: boolean;
	private saveError?: string;
	private readonly opening: LineState;
	private comparison?: Comparison;
	private repairWidth?: number;
	private repairDraft?: Layout;
	private confirmingRestore = false;
	private showZeros: boolean;
	private zeroColor?: ZeroColor;
	private session?: SessionView;
	private readonly refresh?: () => SessionView;
	private demo = false;
	private showDemoResets = false;
	private resetLines?: { lang: 0 | 1; compact: boolean; lines: string[] };
	private readonly painted = new WeakMap<Layout, Painted>();
	private sample: SessionView;

	constructor(current: Layout, saved: Preset[], private language: Lang, private readonly canRestore: boolean,
		options: Preferences = {}, private readonly previous?: LineState) {
		this.source = current;
		this.draft = current;
		this.originalPresets = this.saved = saved;
		this.savedLang = options.savedLang ?? language;
		this.dialogs = new LibraryDialogs(options.exchange);
		this.showZeros = options.showZeros ?? false;
		this.zeroColor = options.zeroColor;
		this.opening = { layout: current, showZeros: this.showZeros, zeroColor: this.zeroColor };
		this.session = options.session;
		this.refresh = options.refresh;
		this.sample = this.session ? { ...demo, shape: this.session.shape, theme: this.session.theme } : demo;
		this.active = options.detached ? undefined : matchingPreset(current, saved, options.activePreset);
		this.wasLinkedOrDetached = !!(this.active || options.detached);
		this.nativeName = options.nativePreset === "custom" ? undefined : options.nativePreset;
		this.openingName = this.active?.name ?? this.nativeName;
		this.namedProfile = !!this.active && this.active.name === options.activePreset;
		if (this.active) {
			this.preferred = this.active;
			const personal = saved.indexOf(this.active);
			this.cursor.presets = personal >= 0 ? builtins.length + personal : builtins.findIndex(p => p === this.active);
		}
		this.arrange();
	}

	// Revisions share untouched layouts, slots and presets. Copy only the part being edited.
	private revision(draft = this.draft): Revision {
		return { draft, source: this.source, saved: this.saved, order: this.order, cursor: { ...this.cursor },
			active: this.active, preferred: this.preferred, showZeros: this.showZeros, zeroColor: this.zeroColor };
	}

	private remember(draft = this.draft) {
		if (this.past.length === historyLimit) this.past.shift();
		this.past.push(this.revision(draft));
		this.future.length = 0;
	}

	private travel(undo: boolean) {
		const state = (undo ? this.past : this.future).pop();
		if (!state) return;
		// History can revisit the same preset layout. Keep the comparison width, not the repair anchor.
		this.repairDraft = undefined;
		(undo ? this.future : this.past).push(this.revision());
		this.draft = state.draft;
		this.source = state.source;
		this.saved = state.saved;
		this.order = state.order;
		Object.assign(this.cursor, state.cursor);
		this.active = state.active;
		this.preferred = state.preferred;
		this.showZeros = state.showZeros;
		this.zeroColor = state.zeroColor;
		this.notice = undo ? ["Правка отменена", "Undone"] : ["Правка повторена", "Redone"];
	}

	private paint(layout: Layout, view: SessionView, columns: number): Painted {
		const last = this.painted.get(layout);
		// An asynchronous checkout replaces the snapshot's facts, not the SessionView itself.
		if (last?.view === view && last.facts === view.facts && last.columns === columns) return last;
		const next = { view, facts: view.facts, columns, rows: preview(layout, columns, view) };
		this.painted.set(layout, next);
		return next;
	}

	private get count(): number {
		if (this.tab === "presets") return builtins.length + this.saved.length;
		return this.tab === "segments" ? this.order.length : styleFields.length + 2;
	}

	private preset(index: number): Preset {
		return builtins[index] ?? this.saved[index - builtins.length]!;
	}

	private arrange() {
		this.order = [];
		const enabled = new Set<Segment>();
		for (const side of [this.draft.leftSegments, this.draft.rightSegments]) {
			for (const id of side) {
				this.order.push({ id });
				enabled.add(id);
			}
		}
		for (const id of ids) if (!enabled.has(id)) this.order.push({ id });
		this.cursor.segments = 0;
	}

	private side(index: number): Side | undefined {
		if (index < this.draft.leftSegments.length) return "leftSegments";
		if (index < this.draft.leftSegments.length + this.draft.rightSegments.length) return "rightSegments";
		return undefined;
	}

	private editSegment(key: string) {
		const cursor = this.cursor.segments;
		const slot = this.order[cursor]!;
		const { id } = slot;
		const side = this.side(cursor);
		const index = side === "rightSegments" ? cursor - this.draft.leftSegments.length : cursor;
		if (key === "e") {
			const fields = segmentFields(id);
			if (fields.length) this.inspector = { index: 0, before: this.draft, fields };
			else this.notice = ["Нет отдельных настроек", "No extra settings"];
			return;
		}
		if (key === "+" || key === "-") {
			if (!side) return;
			const delta = key === "+" ? 1 : -1;
			const next = index + delta;
			if (next < 0 || next >= this.draft[side].length) return;
			if (this.draft[side][next] === id) {
				this.cursor.segments += delta;
				return;
			}
			this.remember();
			this.order = this.order.slice();
			const list = this.draft[side].slice();
			this.draft = { ...this.draft, [side]: list };
			list[index] = list[next]!;
			list[next] = id;
			this.order[cursor] = this.order[cursor + delta]!;
			this.order[cursor + delta] = slot;
			this.cursor.segments += delta;
		} else {
			if (key !== " " && key !== "left" && key !== "right") return;
			const restore = key === " " ? slot.previous : undefined;
			const target = key === "right" ? "rightSegments" : key === "left" ? "leftSegments"
				: side ? undefined : restore?.side ?? "leftSegments";
			if (target === side) return;
			this.remember();
			this.order = this.order.slice();
			this.order.splice(cursor, 1);
			this.draft = { ...this.draft };
			if (side) this.draft[side] = this.draft[side].toSpliced(index, 1);
			if (target) {
				const list = this.draft[target].slice();
				this.draft[target] = list;
				const rank = restore ? Math.min(restore.index, list.length) : list.length;
				list.splice(rank, 0, id);
				this.cursor.segments = rank + (target === "rightSegments" ? this.draft.leftSegments.length : 0);
				this.order.splice(this.cursor.segments, 0, { id });
			} else if (side) {
				// Park this occurrence, not its type. Space again restores it without touching a neighbour.
				this.cursor.segments = this.draft.leftSegments.length + this.draft.rightSegments.length;
				this.order.splice(this.cursor.segments, 0, { id, previous: { side, index } });
			}
		}
	}

	private editField(panel: Inspector, key: string) {
		const { index, fields, before } = panel;
		switch (key) {
			case "escape": case "enter": case "e":
				if (key === "escape" || equal(this.draft, before)) this.draft = before;
				else this.remember(before);
				this.inspector = undefined;
				return;
			case "up": case "down":
				panel.index = (index + (key === "up" ? -1 : 1) + fields.length) % fields.length;
				return;
			case "home": case "pageUp": panel.index = 0; return;
			case "end": case "pageDown": panel.index = fields.length - 1; return;
			case "left": case "right": case " ":
				if (this.draft === before) this.draft = { ...before, segmentOptions: structuredClone(before.segmentOptions) };
				fields[index]!.change(this.draft, key === "left" ? -1 : 1, this.source);
				this.painted.delete(this.draft);
		}
	}

	private changeLibrary(edit: LibraryEdit & { exit?: true }) {
		const { index, kind } = edit;
		const old = this.saved[index];
		if (kind === "rename" && old?.name === edit.preset.name) return;
		if (kind === "save" && old && old === this.preferred && equal(old.layout, this.draft)) {
			this.cursor.presets = builtins.length + index;
			this.notice = ["Без изменений", "No changes"];
			return;
		}
		this.repairDraft = undefined;
		this.remember();
		this.saved = this.saved.slice();
		if (kind === "delete") {
			this.saved.splice(index, 1);
			if (old === this.active) this.active = undefined;
			if (old === this.preferred) this.preferred = undefined;
			this.cursor.presets = Math.min(this.cursor.presets, this.count - 1);
			this.notice = ["Удалён в черновике", "Deletion staged"];
			return;
		}
		const { preset } = edit;
		this.saved[index] = preset;
		this.cursor.presets = builtins.length + index;
		if (kind === "save") {
			// Saving a copy on exit is not an alias selection, even if the write must be retried.
			if (edit.exit && !this.layoutChanged) {
				this.preferred = old && old === this.active ? preset : this.active;
				this.source = this.opening.layout;
			} else {
				this.source = preset.layout;
				this.preferred = preset;
			}
			this.notice = ["Пресет сохранён в черновике", "Preset staged"];
		} else if (kind === "rename") {
			if (old === this.preferred) this.preferred = preset;
			this.notice = ["Имя изменено", "Renamed"];
		} else this.notice = kind === "copy" ? ["Копия добавлена", "Copy added"] : ["Импорт в черновик", "Import staged"];
		if (old && old === this.active) this.active = equal(old.layout, preset.layout) ? preset : undefined;
	}

	// A cursor move is never an edit. Renaming or deleting the opening preset
	// updates both references together, without loading a different alias.
	private get layoutChanged() {
		return !equal(this.draft, this.opening.layout);
	}

	private get zerosChanged() {
		return this.showZeros !== this.opening.showZeros || this.zeroColor !== this.opening.zeroColor;
	}

	private draftPreset(layoutChanged: boolean) {
		if (this.preferred && equal(this.draft, this.preferred.layout)) return this.preferred;
		return layoutChanged ? undefined : this.active;
	}

	private identity(preset: Preset | undefined) {
		if (preset) return { activePreset: preset !== this.active || this.namedProfile ? preset.name : undefined };
		return this.wasLinkedOrDetached ? { detached: true as const } : {};
	}

	saveFailed(message: string): void {
		this.confirmingRestore = false;
		this.comparison = undefined;
		this.saveError = message.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ");
	}

	input(raw: string): Action | undefined {
		const stroke = decode(raw);
		if (!stroke) return;
		const { key, text } = stroke;
		if ((key === "clearName" || key === "eraseWord") && !this.dialogs.naming) return;
		if (this.saveError !== undefined) {
			if (key === "escape" || key === "enter") this.saveError = undefined;
			return;
		}
		if (this.confirmingRestore) {
			if (key === "escape") this.confirmingRestore = false;
			if (key === " ") return { type: "restore", lang: this.language };
			return;
		}
		if (this.comparison?.previous) {
			if (key === "escape") this.comparison = undefined;
			else if (key === " " && this.comparison.canRestore) return { type: "previous", lang: this.language };
			else if (key === "up" || key === "down") this.comparison.input(key);
			return;
		}
		if (key === "p" && !this.dialogs.open && !this.inspector && !this.comparison) {
			if (this.previous) this.comparison = new Comparison(undefined, false, false, this.previous);
			return;
		}
		this.notice = undefined;
		if (this.dialogs.open) {
			const edit = this.dialogs.answer(key, text, this.saved, this.preset(this.cursor.presets), this.draft);
			if (!edit) return;
			if (edit === "discard") return { type: "cancel" };
			if (edit !== "saveExit") {
				this.changeLibrary(edit);
				if (!edit.exit) return;
			}
			const profile = edit === "saveExit" && !this.layoutChanged ? this.draftPreset(false) : this.active;
			return { type: "apply", libraryOnly: true, ...this.opening, presets: this.saved, lang: this.language,
				...this.identity(profile) };
		}
		switch (key) {
			case "v": if (this.session) this.demo = !this.demo; return;
			case "refresh":
				if (!this.demo && this.refresh) {
					this.session = this.refresh();
					this.sample = { ...demo, shape: this.session.shape, theme: this.session.theme };
					this.notice = ["Снимок обновлён", "Snapshot refreshed"];
				}
				return;
			case "l": this.language = this.language === "ru" ? "en" : "ru"; return;
			case "b": {
				// Only offer undo for an edit made since jumping out of this comparison.
				const undo = !this.inspector && this.repairDraft !== undefined && this.draft !== this.repairDraft
					&& this.past.at(-1)?.draft === this.repairDraft;
				this.comparison = this.comparison ? undefined : new Comparison(this.repairWidth, !this.inspector, undo);
				if (!this.inspector) {
					this.repairWidth = undefined;
					this.repairDraft = undefined;
				}
				return;
			}
		}
		if (this.comparison) {
			const action = this.comparison.input(key, this.demo ? this.sample : this.session ?? this.sample);
			if (!action) return;
			if (action === "undo") {
				this.travel(true);
				return;
			}
			this.comparison = undefined;
			if (action !== "close") {
				this.tab = "segments";
				this.cursor.segments = action.position;
				this.repairWidth = action.cells;
				this.repairDraft = this.draft;
			}
			return;
		}
		if (this.inspector) {
			this.editField(this.inspector, key);
			return;
		}
		const tab = this.tab;
		const index = this.cursor[tab];
		switch (key) {
			case "t":
				if (tab === "segments" && (this.demo || !this.session)) this.showDemoResets = !this.showDemoResets;
				return;
			case "escape": case "enter": {
				const layout = this.layoutChanged, zeros = this.zerosChanged;
				const preset = this.draftPreset(layout);
				const alias = preset !== this.active;
				const library = !equal(this.saved, this.originalPresets);
				if (!layout && !alias && !zeros && !library && (key === "escape" || this.language === this.savedLang)) return { type: "cancel" };
				if (key === "escape") {
					const staged = preset && this.saved.includes(preset) && !this.originalPresets.includes(preset);
					this.dialogs.confirmExit(layout ? !staged : !alias && !library, zeros);
					return;
				}
				return {
					type: "apply", layout: this.draft, presets: this.saved, lang: this.language, showZeros: this.showZeros, zeroColor: this.zeroColor,
					...this.identity(preset),
				};
			}
			case "r": this.confirmingRestore = this.canRestore; return;
			case "s": this.dialogs.start("s", this.preset(this.cursor.presets), this.cursor.presets >= builtins.length); return;
			case "z": case "y": this.travel(key === "z"); return;
			case "tab": case "backTab":
				this.tab = tabs[(tabs.indexOf(tab) + (key === "tab" ? 1 : -1) + tabs.length) % tabs.length]!;
				return;
			case "home": this.cursor[tab] = 0; return;
			case "end": this.cursor[tab] = this.count - 1; return;
			case "pageUp": this.cursor[tab] = Math.max(index - this.page, 0); return;
			case "pageDown": this.cursor[tab] = Math.min(index + this.page, this.count - 1); return;
			case "up": case "down":
				this.cursor[tab] = (index + (key === "up" ? -1 : 1) + this.count) % this.count;
				return;
		}
		if (tab === "segments") this.editSegment(key);
		else if (tab === "style") {
			if (key !== "left" && key !== "right" && key !== " ") return;
			this.repairDraft = undefined;
			this.remember();
			if (index === styleFields.length + 1) this.showZeros = !this.showZeros;
			else if (index === styleFields.length) {
				const step = key === "left" ? -1 : 1;
				this.zeroColor = zeroColors[(zeroColors.indexOf(this.zeroColor) + step + zeroColors.length) % zeroColors.length];
			} else {
				this.draft = { ...this.draft };
				styleFields[index]!.change(this.draft, key === "left" ? -1 : 1, this.source);
			}
		} else if (key === " ") {
			const selected = this.preset(index);
			if (this.preferred !== selected || !equal(this.draft, selected.layout) || this.order.some(slot => slot.previous)) {
				this.repairDraft = undefined;
				this.remember();
				this.preferred = selected;
				this.source = this.draft = selected.layout;
				this.arrange();
			}
			this.notice = ["Пресет загружен", "Preset loaded"];
		} else this.dialogs.start(key, this.preset(index), index >= builtins.length);
	}

	private description(index: number): string {
		if (index < builtins.length) return builtins[index]![this.language];
		const l = this.preset(index).layout;
		const left = l.leftSegments.length, right = l.rightSegments.length;
		return this.language === "ru" ? `Свой · ${left} слева, ${right} справа` : `Personal · ${left} left, ${right} right`;
	}

	private zeros(session: SessionView, layout: Layout, color: ZeroColor, cells: number) {
		const { usage, tokensPerSecond, subagents } = session.facts;
		const { input, output, cacheWrite, orchestrationInput = 0, orchestrationOutput = 0 } = usage;
		const text = zeroLine(layout, { ...usage, total: input + output + cacheWrite + orchestrationInput + orchestrationOutput,
			agents: subagents, rate: tokensPerSecond ?? undefined }, this.language);
		return text ? session.theme.fg(color ?? "dim", clip(text, cells)) : "";
	}

	render(columns: number, rows: number): string[] {
		if (columns < 3 || rows < 1) {
			if (this.comparison?.previous) this.comparison.hidePage();
			return [];
		}
		const n = columns - 2;
		const wide = n >= 76;
		const ru = this.language === "ru";
		const lang = ru ? 0 : 1;
		const t = (a: string, b: string) => ru ? a : b;
		const pair = (a: string, b: string) => pad(a, Math.max(0, n - width(b))) + b;
		const rule = (label: string, info: string) => {
			const title = clip(info, Math.max(0, n - width(label) - 6));
			return `${label} ${muted("─".repeat(Math.max(1, n - width(label) - width(title) - 2)))} ${title}`;
		};
		const header: string[] = [];
		const body: string[] = [];
		const footer: string[] = [];
		const position = this.cursor[this.tab];
		const dialog = this.dialogs.open;
		const session = this.demo ? undefined : this.session;
		const view = session ?? this.sample;
		const source = session ? t("Снимок", "Snapshot") : t("Демо", "Demo");
		if (this.saveError !== undefined) {
			const lines: string[] = [];
			if (rows >= 4) lines.push(warm(t("Не удалось сохранить", "Save failed")));
			const tip = t("S → Пресеты → X Экспорт", "S → Presets → X Export");
			const limit = Math.max(1, rows - (rows >= 3 ? 2 : 1));
			let line = "";
			for (const char of this.saveError) {
				if (width(line + char) > n) {
					lines.push(white(line));
					if (lines.length >= limit) break;
					line = "";
				}
				line += char;
			}
			if (lines.length < limit) lines.push(white(line));
			if (rows >= 3) lines.push(muted(tip));
			if (rows >= 2) lines.push(hint("Esc / Enter", t("К правкам", "Back to edits")));
			return lines.map(s => " " + clip(s, n));
		}
		if (this.confirmingRestore) {
			const question = warm(t("Вернуть исходную строку?", "Restore the original line?"));
			const actions = pair(hint("Space", t("Вернуть", "Restore")), hint("Esc", t("Назад", "Back")));
			const lines = [question, muted(t("На момент первого сохранения библиотеки.", "As of the first library save.")),
				white(t("Правки строки и библиотеки будут потеряны.", "Draft and library edits will be lost.")), actions];
			if (rows < 4) lines.splice(1, 4 - rows);
			return lines.slice(0, rows).map(s => " " + clip(s, n));
		}
		if (this.comparison) {
			const after = this.comparison.previous ?? { layout: this.draft, showZeros: this.showZeros, zeroColor: this.zeroColor };
			return this.comparison.render(columns, rows, lang, source, this.opening, after, (state, cells) => {
				const bars = this.paint(state.layout, view, cells).rows;
				const extra = session && state.showZeros && this.zeros(session, state.layout, state.zeroColor, cells);
				return extra ? [...bars, extra] : bars;
			}, view);
		}
		const custom = t("Своя", "Custom");
		const profile = `${t("Профиль", "Profile")}: ${this.openingName ?? custom}`;
		const layout = this.layoutChanged, zeros = this.zerosChanged;
		const preset = this.draftPreset(layout);
		const target = preset?.name ?? (!layout ? this.nativeName : undefined) ?? custom;
		const libraryChanged = !equal(this.saved, this.originalPresets);
		const dirty = layout || zeros || preset !== this.active;
		const exit = n < 36 ? warm("Esc") : hint("Esc", t("Выход", "Exit"));
		const scope = layout ? t("глобально", "globally") : zeros ? t("нули глобально", "zeros globally") : t("библиотека", "library");
		const action = dirty ? `${clip(target, Math.max(1, n - width(exit) - width(scope) - 8))} ${scope}`
			: libraryChanged ? t("Сохранить библиотеку", "Save library")
			: this.language !== this.savedLang ? t("Сохранить язык", "Save language") : t("Закрыть без записи", "Close without saving");
		const apply = pair(hint("Enter", action), exit);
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
		const recheck = this.repairWidth && !dialog ? hint(t("B/И", "B"), t(`Назад к ${this.repairWidth}`, `Back to ${this.repairWidth}`)) : undefined;
		if (rows >= 11) {
			const title = wide ? `${mint("╱╱")} ${white("Studio")}  ${lavender(profile)}` : lavender(profile);
			const change = this.session ? hint(wide ? t("V/М", "V") : "V", source) + "  " : "";
			const refresh = session && this.refresh ? hint("F5", wide ? t("Обновить", "Refresh") : "↻") + "  " : "";
			const language = wide ? hint(t("L/Д", "L"), t("RU → EN", "EN → RU")) : hint("L", t("EN", "RU"));
			const compare = recheck ?? hint(wide ? t("B/И", "B") : "B", wide ? t("Сравнить", "Compare") : t("До/после", "Compare"));
			const previous = this.previous && !this.inspector && !dialog ? hint(t("P/З", "P"), t("Предыдущая", "Previous")) + "  " : "";
			const controls = previous + compare + "  " + refresh + change + language;
			const compact = previous + `${recheck ?? warm("B")} ${session && this.refresh ? warm("F5 ") : ""}${this.session ? warm("V ") : ""}${language}`;
			header.push(pair(title, dialog ? muted(source) : width(title) + width(controls) + 1 <= n ? controls : compact));
		}
		if (!dialog && rows >= 10) {
			const labels = ru ? ["Пресеты", "Состав", "Стиль"] : ["Presets", "Segments", "Style"];
			if (libraryChanged) labels[0] += "*";
			const nav = labels.map((label, i) => tabs[i] === this.tab ? mint(`› ${label}`) : muted(`  ${label}`)).join(" ");
			const counter = this.inspector ? `${t("Поле", "Field")} ${this.inspector.index + 1}/${this.inspector.fields.length}` : `${position + 1}/${this.count}`;
			let guides = "";
			if (!this.inspector) {
				const room = n - width(nav) - width(counter) - 6;
				if (this.past.length || this.future.length) {
					const history = [this.past.length ? hint(t("Z/Я", "Z"), t("Отменить", "Undo")) : "",
						this.future.length ? hint(t("Y/Н", "Y"), t("Повторить", "Redo")) : ""].filter(Boolean).join("  ");
					guides = width(history) + 2 <= room ? history + "  " :
						(this.past.length ? warm("Z↶ ") : "") + (this.future.length ? warm("Y↷ ") : "");
				} else if (room >= 22) guides = muted("Home/End  PgUp/PgDn   ");
			}
			header.push(pair(this.inspector ? nav : `${nav}  ${warm("Tab")}`, guides + white(counter)));
		}
		if (rows >= 20) header.push("");
		const l = this.draft.leftSegments.length, r = this.draft.rightSegments.length;
		const counts = t(`${l} слева   ${r} справа`, `${l} left   ${r} right`);
		const heading = mint(`${t("Черновик", "Draft")}${dirty ? "*" : ""} · ${target}`);
		if (rows < 11) header.push(pair(heading, this.previous && !dialog && !this.inspector
			? hint(t("P/З", "P"), t("Предыдущая", "Previous")) : recheck ?? lavender(clip(profile, Math.floor(n / 2)))));
		else if (width(heading) + 12 > n || n < 42) header.push(pair(heading, warm(source)));
		else header.push(rule(heading, this.notice ? warm(this.notice[lang]) : muted(counts)));
		const bars = this.paint(this.draft, view, columns).rows;
		const resetControl = !session && !dialog && this.tab === "segments" && !this.inspector;
		const compactResets = n < 27;
		let resets: string[] | undefined;
		if (resetControl && this.showDemoResets) {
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
		if (session && this.showZeros && rows >= 15) {
			const zeros = this.zeros(session, this.draft, this.zeroColor, n);
			if (zeros) header.push(zeros);
		}

		if (dialog) {
			body.push(...this.dialogs.render(this.preset(this.cursor.presets), this.cursor.presets >= builtins.length,
				lang, n, rows - header.length));
		} else if (this.tab === "segments") {
			const { id } = this.order[position]!;
			const side = this.side(position);
			const editing = this.inspector?.index;
			if (editing !== undefined) {
				footer.push(`${hint("↑↓", t("Поле", "Field"))}   ${hint("←→ / Space", t("Изменить", "Change"))}`);
				footer.push(pair(hint("Enter", t("В черновик", "Keep in draft")), hint("Esc", t("Отменить правки", "Discard edits"))));
			} else {
				const select = hint("↑↓", t("Выбор", "Select"));
				const directions = side ? `${hint("←→", t("Сторона", "Side"))}  ${hint("-/+", t("Порядок", "Move"))}`
					: `${hint("←", t("Слева", "Left"))}  ${hint("→", t("Справа", "Right"))}`;
				footer.push(`${select}  ${directions}  ${hint("Space", side ? t("Выкл", "Off") : t("Вкл", "On"))}`);
				const edit = segmentFields(id).length ? hint(t("E/У", "E"), t("Настроить", "Edit field")) + "   " : "";
				const restore = this.canRestore ? hint(t("R/К", "R"), t("Вернуть", "Restore")) : "";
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
			const bar = this.paint(this.draft, view, columns);
			if (bar.selected?.position !== position || bar.selected.lang !== lang) {
				bar.selected = { position, lang, inspector: false, visibility: visibilityHint(this.draft, position, columns, view, lang) };
			}
			if ((wide || this.inspector) && !bar.selected.inspector) {
				bar.selected.sample = previewSegment(id, this.draft, inspectorWidth(n), view);
				bar.selected.inspector = true;
			}
			const { sample, visibility } = bar.selected;
			if (!wide && !this.inspector && visibility && rows > header.length + footer.length + 1) header.push(warm(visibility));
			if (rows - header.length - footer.length >= 3) header.push(segmentMap(this.draft, position, lang, n));
			if (rows >= 20) header.push("");
			this.page = Math.max(1, rows - header.length - footer.length);
			body.push(...segmentPanel({ draft: this.draft, order: this.order, position, lang, columns: n, rows: this.page,
				editing, sample, visibility, shared: this.order.some((slot, i) => i !== position && slot.id === id) }));
		} else {
			const pick = hint("↑↓", t("Выбор", "Select"));
			if (this.tab === "presets") {
				const selected = this.preset(position);
				// Keep the selected row and both primary actions even for a three-row rule composer.
				const free = rows - (rows < 10 ? 3 : 4);
				const same = equal(selected.layout, this.draft);
				const selectedBars = !same && header.length + 2 <= free ? this.paint(selected.layout, view, columns).rows : undefined;
				const showSample = selectedBars && header.length + 1 + Math.max(1, selectedBars.length) <= free;
				const describe = !wide && rows >= 12 && header.length < free;
				if (showSample || ((describe || wide) && header.length < free && (!same || selected !== preset))) {
					header.push(rule(lavender(t("Просмотр", "Preview")), lavender(selected.name)));
					if (showSample) show(selectedBars);
				}
				if (describe && header.length < free && (showSample || (same && selected === preset))) {
					header.push(lavender(this.description(position)));
				}
				const load = hint("Space", t("В черновик", "Load draft"));
				const actions = hint(t("M/Ь", "M"), t("Действия", "Actions"));
				footer.push(n < 36 ? pair(load, warm("M")) : pair(`${hint("↑↓", t("Просмотр", "Preview"))}  ${load}`, actions));
			} else footer.push(`${pick}   ${hint("←→ / Space", t("Изменить", "Change"))}`);
			const restore = this.canRestore ? hint(t("R/К", "R"), t("Вернуть исходное", "Restore original")) : "";
			footer.push(pair(hint(t("S/Ы", "S"), wide ? t("Сохранить черновик", "Save draft as preset") : t("Сохранить", "Save draft")), restore));
			footer.push(apply);
			if (rows < 10) {
				footer.splice(1, 1);
				if (rows < 7) footer.shift();
			}
			if (rows >= 20) {
				header.push("");
				footer.unshift("");
			}
			this.page = Math.max(1, rows - header.length - footer.length);
			const start = Math.max(0, Math.min(position - Math.floor(this.page / 2), this.count - this.page));
			for (let i = start; i < Math.min(start + this.page, this.count); i++) {
				const focused = i === position;
				const pointer = focused ? mint("› ") : "  ";
				const ink = focused ? mint : white;
				if (this.tab === "presets") {
					const preset = this.preset(i);
					const name = pointer + ink(preset.name);
					const active = preset === this.active;
					const mark = mint(t("Активен", "Active"));
					if (wide) {
						const row = pad(name, 36) + (focused ? lavender : muted)(this.description(i));
						body.push(active ? pair(row + "  ", mark) : row);
					} else body.push(active ? pair(name, mark) : i < builtins.length ? name : pair(name, muted(t("Свой", "Personal"))));
				} else {
					const field = styleFields[i];
					const color = i === styleFields.length;
					const label = field ? field.label[lang] : color ? t("Цвет нулей", "Zero colour") : t("Нулевые счётчики", "Zero counters");
					const value = field ? field.value(this.draft, lang) : color ? zeroLabel(this.zeroColor, lang) : this.showZeros ? t("Вкл", "On") : t("Выкл", "Off");
					const paint = color ? (s: string) => view.theme.fg(this.zeroColor ?? "dim", s) : focused ? mint : muted;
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
