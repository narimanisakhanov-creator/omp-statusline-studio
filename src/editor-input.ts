import { styleFields } from "./fields.ts";
import { segments } from "./model.ts";
import { ToolsPanel } from "./tools-panel.ts";
import { isDeepStrictEqual as equal } from "node:util";
import { builtins } from "./presets.ts";
import { PresetSearch } from "./preset-search.ts";
import { demo } from "./preview.ts";
import { Comparison, zeroColors } from "./comparison.ts";
import { type EditorModel, tabs } from "./editor-model.ts";
import type { Action } from "./editor.ts";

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
	з: "p", е: "t", ф: "a", а: "f",
	"?": "h", р: "h", п: "g", о: "j", л: "k", щ: "o", ц: "w",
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
				if (points.length > 32) return { key: "invalidText" };
				let value = "";
				for (const field of points) {
					const point = Number(field);
					if (!point || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return { key: "invalidText" };
					value += String.fromCodePoint(point);
				}
				return { key: "", text: value };
			}
			key = code === "57368" ? "refresh" : kittyKeys[Number(code) - 57344];
			if (!key) {
				const point = Number(text || (shifted && shiftCode) || code);
				if (!point || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return { key: "invalidText" };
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
	if (repeat && ["e", " ", "s", "d", "x", "b", "r", "p", "t", "a", "f", "/", "h", "g", "j", "k", "o", "w", "*"].includes(shortcut)) return { key: "", text: raw };
	return { key: shortcut, text: raw };
}

function openTool(m: EditorModel, key: string): undefined {
	const lang = m.language === "ru" ? 0 : 1;
	const position = m.cursor[m.tab];
	const segment = m.tab === "segments" ? m.order[position]!.id : undefined;
	const context = m.saveError !== undefined ? "failure" : m.confirmingRestore ? "restore"
		: m.comparison ? (m.comparison.previous ? "previous" : "comparison")
		: m.dialogs.context ?? (m.inspector ? "inspector" : m.tab);
	const detail = m.inspector ? m.inspector.fields[m.inspector.index]!.label[lang] : segment ? segments[segment][lang]
		: m.tab === "presets" ? m.preset(position).name : styleFields[position]?.label[lang]
			?? (position === styleFields.length ? (lang ? "Zero colour" : "Цвет нулей") : (lang ? "Zero counters" : "Нулевые счётчики"));
	m.tools = new ToolsPanel(key, {
		draft: { layout: m.draft, showZeros: m.showZeros, zeroColor: m.zeroColor },
		history: m.history, diagnostics: m.diagnostics, view: m.demo ? m.sample : m.session ?? m.sample,
		columns: m.columns, lang, tab: m.tab, position, context, detail, saved: m.saved, segment, fieldIndex: m.inspector?.index,
	});
}

export function input(m: EditorModel, raw: string): Action | undefined {
	const stroke = decode(raw);
	if (!stroke) return;
	const { key, text } = stroke;
	if (m.search) {
		const choice = m.search.input(key, text);
		if (choice !== undefined) {
			if (choice !== "cancel") m.cursor.presets = choice;
			m.search = undefined;
		}
		return;
	}
	if (key === "invalidText" || ((key === "clearName" || key === "eraseWord") && !m.dialogs.naming)) return;
	if (m.tools) {
		const result = m.tools.input(key);
		if (result !== undefined) {
			m.tools = undefined;
			if (result !== "close") m.stage(result);
		}
		return;
	}
	if (key === "h" && !m.dialogs.naming) return openTool(m, key);
	if (m.saveError !== undefined) {
		if (key === "escape" || key === "enter") m.saveError = undefined;
		return;
	}
	if (m.confirmingRestore) {
		if (key === "escape") m.confirmingRestore = false;
		if (key === " ") return { type: "restore", lang: m.language };
		return;
	}
	if (m.comparison?.previous) {
		if (key === "escape") m.comparison = undefined;
		else if (key === " " && m.comparison.canRestore) return { type: "previous", lang: m.language };
		else if (key === "up" || key === "down") m.comparison.input(key);
		return;
	}
	if (key === "p" && !m.dialogs.open && !m.inspector && !m.comparison) {
		if (m.previous) m.comparison = new Comparison(undefined, false, false, m.previous);
		return;
	}
	m.notice = undefined;
	if (m.dialogs.open) {
		const edit = m.dialogs.answer(key, text, m.saved, m.preset(m.cursor.presets), m.draft);
		if (!edit) return;
		if (edit === "discard") return { type: "cancel" };
		if (edit !== "saveExit") {
			m.changeLibrary(edit);
			if (!edit.exit) return;
		}
		const profile = edit === "saveExit" && !m.layoutChanged ? m.draftPreset(false) : m.active;
		return { type: "apply", libraryOnly: true, ...m.opening, presets: m.saved, favorites: m.favorites, lang: m.language,
			...m.identity(profile) };
	}
	switch (key) {
		case "v": if (m.session) m.demo = !m.demo; return;
		case "refresh":
			if (!m.demo && m.refresh) {
				m.session = m.refresh();
				m.sample = { ...demo, shape: m.session.shape, theme: m.session.theme };
				m.notice = ["Снимок обновлён", "Snapshot refreshed"];
			}
			return;
		case "l": m.language = m.language === "ru" ? "en" : "ru"; return;
		case "b": {
			if (m.comparison?.candidate) {
				m.comparison = undefined;
				return;
			}
			// Only offer undo for an edit made since jumping out of this comparison.
			const undo = !m.inspector && m.repairDraft !== undefined && m.draft !== m.repairDraft
				&& m.past.at(-1)?.draft === m.repairDraft;
			m.comparison = m.comparison ? undefined : new Comparison(m.repairWidth, !m.inspector, undo);
			if (!m.inspector) {
				m.repairWidth = undefined;
				m.repairDraft = undefined;
			}
			return;
		}
	}
	if (m.comparison) {
		if (key === "a" && m.comparison.candidate) {
			m.comparison = undefined;
			return;
		}
		const action = m.comparison.input(key, m.demo ? m.sample : m.session ?? m.sample);
		if (!action) return;
		if (action === "undo") {
			m.travel(true);
			return;
		}
		m.comparison = undefined;
		if (action !== "close") {
			m.tab = "segments";
			m.cursor.segments = action.position;
			m.repairWidth = action.cells;
			m.repairDraft = m.draft;
		}
		return;
	}
	if (m.inspector) {
		m.editField(m.inspector, key);
		return;
	}
	const tab = m.tab;
	const index = m.cursor[tab];
	switch (key) {
		case "g": case "j": case "o": case "w": return openTool(m, key);
		case "k": case "*":
			if (tab !== "presets") return;
			if (key === "k") m.toggleFavorite();
			else m.nextFavorite();
			return;
		case "f": case "/":
			if (tab === "presets") m.search = new PresetSearch(index, m.saved);
			return;
		case "a":
			if (tab === "presets") m.comparison = new Comparison(undefined, false, false, undefined, m.preset(index));
			return;
		case "t":
			if (tab === "segments" && (m.demo || !m.session)) m.showDemoResets = !m.showDemoResets;
			return;
		case "escape": case "enter": {
			const layout = m.layoutChanged, zeros = m.zerosChanged;
			const preset = m.draftPreset(layout);
			const alias = preset !== m.active;
			const library = m.libraryChanged;
			if (!layout && !alias && !zeros && !library && (key === "escape" || m.language === m.savedLang)) return { type: "cancel" };
			if (key === "escape") {
				const staged = preset && m.saved.includes(preset) && !m.originalPresets.includes(preset);
				m.dialogs.confirmExit(layout ? !staged : !alias && !library, zeros);
				return;
			}
			return {
				type: "apply", layout: m.draft, presets: m.saved, favorites: m.favorites, lang: m.language, showZeros: m.showZeros, zeroColor: m.zeroColor,
				...m.identity(preset),
			};
		}
		case "r": m.confirmingRestore = m.canRestore; return;
		case "s": m.dialogs.start("s", m.preset(m.cursor.presets), m.cursor.presets >= builtins.length); return;
		case "z": case "y": m.travel(key === "z"); return;
		case "tab": case "backTab":
			m.tab = tabs[(tabs.indexOf(tab) + (key === "tab" ? 1 : -1) + tabs.length) % tabs.length]!;
			return;
		case "home": m.cursor[tab] = 0; return;
		case "end": m.cursor[tab] = m.count - 1; return;
		case "pageUp": m.cursor[tab] = Math.max(index - m.page, 0); return;
		case "pageDown": m.cursor[tab] = Math.min(index + m.page, m.count - 1); return;
		case "up": case "down":
			m.cursor[tab] = (index + (key === "up" ? -1 : 1) + m.count) % m.count;
			return;
	}
	if (tab === "segments") m.editSegment(key);
	else if (tab === "style") {
		if (key !== "left" && key !== "right" && key !== " ") return;
		m.repairDraft = undefined;
		m.remember();
		if (index === styleFields.length + 1) m.showZeros = !m.showZeros;
		else if (index === styleFields.length) {
			const step = key === "left" ? -1 : 1;
			m.zeroColor = zeroColors[(zeroColors.indexOf(m.zeroColor) + step + zeroColors.length) % zeroColors.length];
		} else {
			m.draft = { ...m.draft };
			styleFields[index]!.change(m.draft, key === "left" ? -1 : 1, m.source);
		}
	} else if (key === " ") {
		const selected = m.preset(index);
		if (m.preferred !== selected || !equal(m.draft, selected.layout) || m.order.some(slot => slot.previous)) {
			m.repairDraft = undefined;
			m.remember();
			m.preferred = selected;
			m.source = m.draft = selected.layout;
			m.arrange();
		}
		m.notice = ["Пресет загружен", "Preset loaded"];
	} else m.dialogs.start(key, m.preset(index), index >= builtins.length);
}
