import { segments, type Lang, type Layout, type Preset, type Segment, type Side } from "./model.ts";
import { LibraryDialogs, type Exchange, type LibraryEdit } from "./library.ts";
import { segmentFields, styleFields, type Words, type Setting } from "./fields.ts";
import type { SegmentSlot } from "./segment-panel.ts";
import { isDeepStrictEqual as equal } from "node:util";
import { builtins } from "./presets.ts";
import type { PresetSearch } from "./preset-search.ts";
import { demo } from "./preview.ts";
import type { Comparison, LineState, ZeroColor } from "./comparison.ts";
import type { ToolsPanel } from "./tools-panel.ts";
import type { SessionView } from "./session.ts";

export interface Preferences {
	history?: LineState[];
	favorites?: string[];
	diagnostics?: string[][];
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

// Rule out mismatches before walking the full options tree. Equality remains exact.
function matches(a: Layout, b: Layout) {
	if (a === b) return true;
	if (a.leftSegments.length !== b.leftSegments.length || a.rightSegments.length !== b.rightSegments.length
		|| a.separator !== b.separator || a.contextLine !== b.contextLine || a.adaptive?.threshold !== b.adaptive?.threshold) return false;
	for (let i = 0; i < a.leftSegments.length; i++) if (a.leftSegments[i] !== b.leftSegments[i]) return false;
	for (let i = 0; i < a.rightSegments.length; i++) if (a.rightSegments[i] !== b.rightSegments[i]) return false;
	if (a.segmentOptions !== b.segmentOptions) {
		// Imported presets often share all slots but override individual fields.
		for (const name in a.segmentOptions) {
			const option = name as keyof Layout["segmentOptions"];
			if (!equal(a.segmentOptions[option], b.segmentOptions[option])) return false;
		}
	}
	return equal(a, b);
}

// v1.0 stored only layouts. Never trust a stale name or guess between identical aliases.
function matchingPreset(layout: Layout, saved: Preset[], preferred?: string): Preset | undefined {
	if (preferred) {
		const named = saved.find(p => p.name === preferred) ?? builtins.find(p => p.name === preferred);
		if (named && matches(named.layout, layout)) return named;
	}
	let match: Preset | undefined;
	for (const preset of saved) {
		if (!matches(preset.layout, layout)) continue;
		if (match) return;
		match = preset;
	}
	return match ?? builtins.find(p => matches(p.layout, layout));
}

type Inspector = { index: number; before: Layout; fields: readonly Setting[] };
export const tabs = ["presets", "segments", "style"] as const;
const ids = Object.keys(segments) as Segment[];
const historyLimit = 64;

interface Revision {
	favorites: string[];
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

export class EditorModel {
	tools?: ToolsPanel;
	columns = 80;
	readonly history: LineState[];
	readonly diagnostics: string[][];
	readonly originalFavorites: string[];
	favorites: string[];
	draft: Layout;
	source: Layout;
	saved: Preset[];
	tab: typeof tabs[number] = "presets";
	readonly cursor = { presets: 0, segments: 0, style: 0 };
	order: SegmentSlot[] = [];
	page = 5;
	readonly dialogs: LibraryDialogs;
	readonly past: Revision[] = [];
	readonly future: Revision[] = [];
	inspector?: Inspector;
	notice?: Words;
	active?: Preset;
	preferred?: Preset;
	readonly openingName?: string;
	readonly nativeName?: string;
	readonly originalPresets: Preset[];
	readonly savedLang: Lang;
	readonly namedProfile: boolean;
	readonly wasLinkedOrDetached: boolean;
	saveError?: string;
	readonly opening: LineState;
	comparison?: Comparison;
	search?: PresetSearch;
	repairWidth?: number;
	repairDraft?: Layout;
	confirmingRestore = false;
	showZeros: boolean;
	zeroColor?: ZeroColor;
	session?: SessionView;
	readonly refresh?: () => SessionView;
	demo = false;
	showDemoResets = false;
	sample: SessionView;

	constructor(current: Layout, saved: Preset[], public language: Lang, readonly canRestore: boolean,
		options: Preferences = {}, readonly previous?: LineState) {
		this.source = current;
		this.draft = current;
		this.originalPresets = this.saved = saved;
		this.originalFavorites = this.favorites = options.favorites ?? [];
		this.history = options.history ?? [];
		this.diagnostics = options.diagnostics ?? [];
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
	revision(draft = this.draft): Revision {
		return { draft, source: this.source, saved: this.saved, favorites: this.favorites, order: this.order, cursor: { ...this.cursor },
			active: this.active, preferred: this.preferred, showZeros: this.showZeros, zeroColor: this.zeroColor };
	}

	remember(draft = this.draft) {
		if (this.past.length === historyLimit) this.past.shift();
		this.past.push(this.revision(draft));
		this.future.length = 0;
	}

	travel(undo: boolean) {
		const state = (undo ? this.past : this.future).pop();
		if (!state) return;
		// History can revisit the same preset layout. Keep the comparison width, not the repair anchor.
		this.repairDraft = undefined;
		(undo ? this.future : this.past).push(this.revision());
		this.draft = state.draft;
		this.source = state.source;
		this.saved = state.saved;
		this.favorites = state.favorites;
		this.order = state.order;
		Object.assign(this.cursor, state.cursor);
		this.active = state.active;
		this.preferred = state.preferred;
		this.showZeros = state.showZeros;
		this.zeroColor = state.zeroColor;
		this.notice = undo ? ["Правка отменена", "Undone"] : ["Правка повторена", "Redone"];
	}

	get count(): number {
		if (this.tab === "presets") return builtins.length + this.saved.length;
		return this.tab === "segments" ? this.order.length : styleFields.length + 2;
	}

	preset(index: number): Preset {
		return builtins[index] ?? this.saved[index - builtins.length]!;
	}

	arrange() {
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

	side(index: number): Side | undefined {
		if (index < this.draft.leftSegments.length) return "leftSegments";
		if (index < this.draft.leftSegments.length + this.draft.rightSegments.length) return "rightSegments";
		return undefined;
	}

	editSegment(key: string) {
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

	editField(panel: Inspector, key: string) {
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
				// Fresh identity invalidates the preview; only the inspector owns these options.
				this.draft = this.draft === before ? { ...before, segmentOptions: structuredClone(before.segmentOptions) } : { ...this.draft };
				fields[index]!.change(this.draft, key === "left" ? -1 : 1, this.source);
		}
	}

	get libraryChanged() {
		return !equal(this.saved, this.originalPresets) || (this.favorites !== this.originalFavorites &&
			(this.favorites.length !== this.originalFavorites.length || this.favorites.some(name => !this.originalFavorites.includes(name))));
	}

	toggleFavorite() {
		const name = this.preset(this.cursor.presets).name;
		const index = this.favorites.indexOf(name);
		this.remember();
		this.favorites = index < 0 ? [...this.favorites, name] : this.favorites.toSpliced(index, 1);
	}

	nextFavorite() {
		for (let i = 1; i <= this.count; i++) {
			const index = (this.cursor.presets + i) % this.count;
			if (this.favorites.includes(this.preset(index).name)) {
				this.cursor.presets = index;
				return;
			}
		}
		this.notice = ["Нет избранных · K/Л добавить", "No favorites · K to add"];
	}

	stage(state: LineState) {
		if (this.showZeros === state.showZeros && this.zeroColor === state.zeroColor && equal(this.draft, state.layout)) return;
		this.remember();
		this.repairDraft = this.preferred = undefined;
		this.source = this.draft = state.layout;
		this.showZeros = state.showZeros;
		this.zeroColor = state.zeroColor;
		this.arrange();
	}

	changeLibrary(edit: LibraryEdit & { exit?: true }) {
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
		if (old && (kind === "rename" || kind === "delete")) {
			const favorite = this.favorites.indexOf(old.name);
			if (favorite >= 0) this.favorites = kind === "delete" ? this.favorites.toSpliced(favorite, 1)
				: this.favorites.with(favorite, edit.preset.name);
		}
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
	get layoutChanged() {
		return !equal(this.draft, this.opening.layout);
	}

	get zerosChanged() {
		return this.showZeros !== this.opening.showZeros || this.zeroColor !== this.opening.zeroColor;
	}

	draftPreset(layoutChanged: boolean) {
		// The active preset was matched against the opening layout already.
		if (!layoutChanged && this.preferred === this.active) return this.active;
		if (this.preferred && matches(this.draft, this.preferred.layout)) return this.preferred;
		return layoutChanged ? undefined : this.active;
	}

	identity(preset: Preset | undefined) {
		if (preset) return { activePreset: preset !== this.active || this.namedProfile ? preset.name : undefined };
		return this.wasLinkedOrDetached ? { detached: true as const } : {};
	}

	saveFailed(message: string): void {
		this.confirmingRestore = false;
		this.comparison = undefined;
		this.saveError = message.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ");
	}

}
