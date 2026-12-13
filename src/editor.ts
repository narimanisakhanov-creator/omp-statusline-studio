import {
	clip, gauges, segments, separators, validName, width,
	type Lang, type Layout, type Preset, type Segment, type Side,
} from "./model.ts";
import { isDeepStrictEqual as equal } from "node:util";
import { builtins } from "./presets.ts";
import { preview } from "./preview.ts";
import type { SessionView } from "./session.ts";
import { zeroLine } from "./zeros.ts";

interface Preferences {
	activePreset?: string;
	showZeros?: boolean;
	session?: SessionView;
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
	| { type: "apply"; layout: Layout; presets: Preset[]; lang: Lang; activePreset?: string; showZeros: boolean }
	| { type: "restore" };

type Words = readonly [ru: string, en: string];
type Dialog = { kind: "name"; text: string; error?: Words } | { kind: "replace" | "delete"; index: number };
const tabs = ["presets", "segments", "style"] as const;
const ids = Object.keys(segments) as Segment[];
const maxPresets = 100;

const color = (rgb: string) => (text: string) => `\x1b[38;2;${rgb}m${text}\x1b[0m`;
const mint = color("89;223;188");
const lavender = color("182;161;255");
const warm = color("255;189;116");
const muted = color("134;149;173");
const white = color("224;232;244");

const ansi: Record<string, string> = {
	A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", Z: "backTab",
	"1~": "home", "3~": "delete", "4~": "end", "5~": "pageUp", "6~": "pageDown", "7~": "home", "8~": "end",
};
const controls: Record<string, string> = {
	"\x1b": "escape", "\r": "enter", "\n": "enter", "\t": "tab", "\b": "backspace", "\x7f": "backspace",
};
const kittyKeys = ["escape", "enter", "tab", "backspace", "insert", "delete", "left", "right", "up", "down", "pageUp", "pageDown", "home", "end"];
const shortcuts: Record<string, string> = { д: "l", ы: "s", в: "d", к: "r", м: "v", "=": "+" };

// Keep text separate from shortcuts: a Cyrillic name must survive the keyboard mapping.
function decode(raw: string): { key: string; text?: string } | undefined {
	if (raw.startsWith("\x1b[200~") && raw.endsWith("\x1b[201~")) return { key: "", text: raw.slice(6, -6) };
	let shifted = false;
	let repeat = false;
	let key: string | undefined;
	if (raw.length > 1 && raw.startsWith("\x1b")) {
		const match = /^\x1b(?:\[|O)(\d*)(?::(\d*)(?::\d*)?)?(?:;(\d*)(?::(\d))?)?(?:;(\d+)(?::\d+)*)?([u~ABCDHFZ])$/.exec(raw);
		if (!match) return;
		const [, code, shiftCode, modifiers, event, text, suffix] = match;
		const flags = (Number(modifiers || 1) - 1) & 63;
		if (event === "3" || flags > 1) return;
		shifted = flags === 1;
		repeat = event === "2";
		if (suffix === "u") {
			key = kittyKeys[Number(code) - 57344];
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
		if (repeat && (key === "enter" || key === "escape" || key === "tab")) return;
		if (shifted && key === "tab") key = "backTab";
		if (shifted && key === "up") key = "-";
		if (shifted && key === "down") key = "+";
		return { key };
	}
	const letter = raw.length === 1 ? raw.toLowerCase() : "";
	return { key: shortcuts[letter] ?? letter, text: raw };
}

interface Setting {
	label: Words;
	value: (draft: Layout, language: 0 | 1) => string;
	change: (draft: Layout, delta: number) => void;
}

function flag(label: Words, read: (l: Layout) => boolean, write: (l: Layout, v: boolean) => void): Setting {
	return {
		label,
		value: (l, i) => read(l) ? (i ? "On" : "Вкл") : (i ? "Off" : "Выкл"),
		change: l => write(l, !read(l)),
	};
}

function choice<T extends string>(label: Words, values: readonly T[], names: Record<T, Words>,
	read: (l: Layout) => T, write: (l: Layout, v: T) => void): Setting {
	return {
		label,
		value: (l, i) => names[read(l)][i],
		change: (l, d) => write(l, values[(values.indexOf(read(l)) + d + values.length) % values.length]!),
	};
}

function limit(label: Words, id: "model" | "path"): Setting {
	const read = (l: Layout) => l.segmentOptions[id]?.maxLength ?? (id === "path" ? 40 : undefined);
	return {
		label,
		value: (l, i) => String(read(l) ?? (i ? "No limit" : "Без лимита")),
		change(l, d) {
			const old = read(l);
			const options: { maxLength?: number } = l.segmentOptions[id] ??= {};
			if (old === undefined) options.maxLength = d > 0 ? 8 : 80;
			else if (old + d >= 8 && old + d <= 80) options.maxLength = old + d;
			else if (id === "model") delete options.maxLength;
			else options.maxLength = d > 0 ? 8 : 80;
		},
	};
}

const settings: Setting[] = [
	choice(["Разделитель", "Separator"], separators, {
		block: ["Блок", "Block"], pipe: ["Черта", "Pipe"], slash: ["Слеш", "Slash"], powerline: ["Powerline", "Powerline"],
		"powerline-thin": ["Тонкий Powerline", "Powerline thin"], ascii: ["ASCII", "ASCII"], none: ["Нет", "None"],
	}, l => l.separator, (l, v) => l.separator = v),
	choice(["Шкала контекста", "Context gauge"], gauges, {
		embedded: ["В строке", "Embedded"], percentage: ["Проценты", "Percentage"], annotated: ["С подписью", "Annotated"], off: ["Выкл", "Off"],
	}, l => l.contextLine, (l, v) => l.contextLine = v),
	flag(["Краткий уровень мышления", "Compact thinking level"], l => l.compactThinkingLevel, (l, v) => l.compactThinkingLevel = v),
	flag(["Показывать уровень мышления", "Show thinking level"], l => l.segmentOptions.model?.showThinkingLevel ?? true, (l, v) => (l.segmentOptions.model ??= {}).showThinkingLevel = v),
	flag(["Провайдер модели", "Model provider"], l => l.segmentOptions.model?.showProvider ?? false, (l, v) => (l.segmentOptions.model ??= {}).showProvider = v),
	limit(["Ширина модели", "Model width"], "model"),
	limit(["Ширина пути", "Path width"], "path"),
	flag(["Прозрачный фон", "Transparent background"], l => l.transparent, (l, v) => l.transparent = v),
	flag(["Цвет сессии", "Session accent"], l => l.sessionAccent, (l, v) => l.sessionAccent = v),
	flag(["Статус хуков", "Hook status"], l => l.showHookStatus, (l, v) => l.showHookStatus = v),
	choice(["Имя модели", "Model display"], ["name", "id", "full"] as const, {
		name: ["Название", "Name"], id: ["ID", "ID"], full: ["Полное", "Full"],
	}, l => l.segmentOptions.model?.display ?? "name", (l, v) => (l.segmentOptions.model ??= {}).display = v),
	flag(["Сокращать путь", "Abbreviate path"], l => l.segmentOptions.path?.abbreviate ?? true, (l, v) => (l.segmentOptions.path ??= {}).abbreviate = v),
	choice(["Обрезать путь", "Truncate path"], ["start", "end"] as const, {
		start: ["С начала", "At start"], end: ["С конца", "At end"],
	}, l => l.segmentOptions.path?.truncate ?? "start", (l, v) => (l.segmentOptions.path ??= {}).truncate = v),
	flag(["Убрать рабочий префикс", "Strip work prefix"], l => l.segmentOptions.path?.stripWorkPrefix ?? true, (l, v) => (l.segmentOptions.path ??= {}).stripWorkPrefix = v),
	flag(["Git · ветка", "Git · branch"], l => l.segmentOptions.git?.showBranch ?? true, (l, v) => (l.segmentOptions.git ??= {}).showBranch = v),
	flag(["Git · в индексе", "Git · staged"], l => l.segmentOptions.git?.showStaged ?? true, (l, v) => (l.segmentOptions.git ??= {}).showStaged = v),
	flag(["Git · вне индекса", "Git · unstaged"], l => l.segmentOptions.git?.showUnstaged ?? true, (l, v) => (l.segmentOptions.git ??= {}).showUnstaged = v),
	flag(["Git · неотслеживаемые", "Git · untracked"], l => l.segmentOptions.git?.showUntracked ?? true, (l, v) => (l.segmentOptions.git ??= {}).showUntracked = v),
	choice(["Формат времени", "Time format"], ["24h", "12h"] as const, {
		"24h": ["24 ч", "24h"], "12h": ["12 ч", "12h"],
	}, l => l.segmentOptions.time?.format ?? "24h", (l, v) => (l.segmentOptions.time ??= {}).format = v),
	flag(["Секунды", "Show seconds"], l => l.segmentOptions.time?.showSeconds ?? false, (l, v) => (l.segmentOptions.time ??= {}).showSeconds = v),
	flag(["Профиль OMP", "OMP profile"], l => l.segmentOptions.pi?.showProfile ?? true, (l, v) => (l.segmentOptions.pi ??= {}).showProfile = v),
	flag(["Сброс кредитов", "Credit reset"], l => l.segmentOptions.usage?.showResetCredits ?? true, (l, v) => (l.segmentOptions.usage ??= {}).showResetCredits = v),
];

export class Editor {
	private draft: Layout;
	private readonly saved: Preset[];
	private tab: typeof tabs[number] = "presets";
	private readonly cursor = { presets: 0, segments: 0, style: 0 };
	private order: Segment[] = [];
	private page = 5;
	private dialog?: Dialog;
	private notice?: Words;
	private readonly active?: Preset;
	private preferred?: string;
	private showZeros: boolean;
	private readonly session?: SessionView;
	private demo = false;

	constructor(current: Layout, saved: Preset[], private language: Lang, private readonly canRestore: boolean, options: Preferences = {}) {
		this.draft = structuredClone(current);
		this.saved = saved.slice();
		this.showZeros = options.showZeros ?? false;
		this.session = options.session;
		this.active = matchingPreset(current, saved, options.activePreset);
		if (this.active) {
			this.preferred = this.active.name;
			const personal = saved.indexOf(this.active);
			this.cursor.presets = personal >= 0 ? builtins.length + personal : builtins.findIndex(p => p === this.active);
		}
		this.arrange();
	}

	private get count(): number {
		if (this.tab === "presets") return builtins.length + this.saved.length;
		return this.tab === "segments" ? ids.length : settings.length + 1;
	}

	private preset(index: number): Preset {
		return builtins[index] ?? this.saved[index - builtins.length]!;
	}

	private arrange(focus?: Segment) {
		this.order = [...this.draft.leftSegments, ...this.draft.rightSegments];
		for (const id of ids) if (!this.order.includes(id)) this.order.push(id);
		this.cursor.segments = focus ? this.order.indexOf(focus) : 0;
	}

	private side(index: number): Side | undefined {
		if (index < this.draft.leftSegments.length) return "leftSegments";
		if (index < this.draft.leftSegments.length + this.draft.rightSegments.length) return "rightSegments";
		return undefined;
	}

	private editSegment(key: string) {
		const cursor = this.cursor.segments;
		const id = this.order[cursor]!;
		const side = this.side(cursor);
		if (key === "+" || key === "-") {
			if (!side) return;
			const list = this.draft[side];
			const index = list.indexOf(id);
			const next = index + (key === "+" ? 1 : -1);
			if (next < 0 || next >= list.length) return;
			list[index] = list[next]!;
			list[next] = id;
		} else {
			if (key !== " " && key !== "left" && key !== "right") return;
			const target = key === "right" ? "rightSegments" : key === " " && side ? undefined : "leftSegments";
			if (target === side) return;
			if (side) this.draft[side].splice(this.draft[side].indexOf(id), 1);
			if (target) this.draft[target].push(id);
		}
		this.arrange(id);
	}

	private store(name: string, index: number) {
		this.saved[index] = { name, layout: structuredClone(this.draft) };
		this.preferred = name;
		this.cursor.presets = builtins.length + index;
		this.notice = ["Пресет сохранён в черновике", "Preset staged"];
		this.dialog = undefined;
	}

	private answer(dialog: Dialog, key: string, text?: string) {
		if (key === "escape") {
			this.dialog = undefined;
			return;
		}
		if (dialog.kind !== "name") {
			if (key !== " ") return;
			if (dialog.kind === "replace") this.store(this.saved[dialog.index]!.name, dialog.index);
			else {
				this.saved.splice(dialog.index, 1);
				this.cursor.presets = Math.min(this.cursor.presets, this.count - 1);
				this.notice = ["Пресет удалён в черновике", "Deletion staged"];
				this.dialog = undefined;
			}
			return;
		}
		const invalid: Words = ["Введите от 1 до 32 печатных знаков", "Use 1 to 32 printable characters"];
		if (key === "enter") {
			if (dialog.error) return;
			const name = dialog.text.trim();
			const folded = name.toLowerCase();
			if (!validName(name)) dialog.error = invalid;
			else if (builtins.some(p => p.name.toLowerCase() === folded)) dialog.error = ["Имя встроенного пресета занято", "Built-in preset name is reserved"];
			else {
				const index = this.saved.findIndex(p => p.name.toLowerCase() === folded);
				if (index >= 0) this.dialog = { kind: "replace", index };
				else if (this.saved.length >= maxPresets) dialog.error = ["Уже 100 пресетов. Замените один из них", "100 presets saved. Replace an existing one"];
				else this.store(name, this.saved.length);
			}
		} else if (key === "backspace") {
			dialog.text = dialog.text.replace(/.$/u, "");
			dialog.error = undefined;
		} else if (text) {
			if (text.length > 32 * 2 || !validName(dialog.text + text)) dialog.error = invalid;
			else {
				dialog.text += text;
				dialog.error = undefined;
			}
		}
	}

	input(raw: string): Action | undefined {
		const stroke = decode(raw);
		if (!stroke) return;
		const { key, text } = stroke;
		this.notice = undefined;
		if (this.dialog) {
			this.answer(this.dialog, key, text);
			return;
		}
		const tab = this.tab;
		const index = this.cursor[tab];
		switch (key) {
			case "escape": return { type: "cancel" };
			case "enter": return {
				type: "apply", layout: this.draft, presets: this.saved, lang: this.language, showZeros: this.showZeros,
				activePreset: matchingPreset(this.draft, this.saved, this.preferred)?.name,
			};
			case "v": if (this.session) this.demo = !this.demo; return;
			case "r": return this.canRestore ? { type: "restore" } : undefined;
			case "l": this.language = this.language === "ru" ? "en" : "ru"; return;
			case "s": this.dialog = { kind: "name", text: "" }; return;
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
			if (index === settings.length) this.showZeros = !this.showZeros;
			else settings[index]!.change(this.draft, key === "left" ? -1 : 1);
		} else if (key === " ") {
			const selected = this.preset(index);
			this.preferred = selected.name;
			this.draft = structuredClone(selected.layout);
			this.arrange();
			this.notice = ["Пресет загружен", "Preset loaded"];
		} else if ((key === "d" || key === "delete") && index >= builtins.length) {
			this.dialog = { kind: "delete", index: index - builtins.length };
		}
	}

	private description(index: number): string {
		if (index < builtins.length) return builtins[index]![this.language];
		const l = this.preset(index).layout;
		const left = l.leftSegments.length, right = l.rightSegments.length;
		return this.language === "ru" ? `Свой · ${left} слева, ${right} справа` : `Personal · ${left} left, ${right} right`;
	}

	render(columns: number, rows: number): string[] {
		if (columns < 3 || rows < 1) return [];
		const n = columns - 2;
		const wide = n >= 76;
		const ru = this.language === "ru";
		const lang = ru ? 0 : 1;
		const t = (a: string, b: string) => ru ? a : b;
		const pad = (s: string, size: number) => clip(s, size) + " ".repeat(Math.max(0, size - width(s)));
		const pair = (a: string, b: string) => pad(a, Math.max(0, n - width(b))) + b;
		const rule = (label: string, info: string) => {
			const title = clip(info, Math.max(0, n - width(label) - 6));
			return `${label} ${muted("─".repeat(Math.max(1, n - width(label) - width(title) - 2)))} ${title}`;
		};
		const hint = (key: string, label: string) => `${warm(key)} ${white(label)}`;
		const header: string[] = [];
		const body: string[] = [];
		const footer: string[] = [];
		const position = this.cursor[this.tab];
		const dialog = this.dialog;
		const session = this.demo ? undefined : this.session;
		if (rows >= 11) {
			const title = `${mint("╱╱")} ${white(this.session && !wide ? "Studio" : "OMP Statusline Studio")}`;
			const view = this.session ? hint(t("V/М", "V"), session ? t("Сессия", "Session") : t("Демо", "Demo")) + "   " : "";
			header.push(dialog ? title : pair(title, view + hint(t("L/Д", "L"), t("RU → EN", "EN → RU"))));
		}
		if (!dialog && rows >= 10) {
			const labels = ru ? ["Пресеты", "Состав", "Стиль"] : ["Presets", "Segments", "Style"];
			const nav = labels.map((label, i) => tabs[i] === this.tab ? mint(`› ${label}`) : muted(`  ${label}`)).join(" ");
			const guides = wide ? `${muted("Home/End  PgUp/PgDn")}   ` : "";
			header.push(pair(`${nav}  ${warm("Tab")}`, `${guides}${white(`${position + 1}/${this.count}`)}`));
		}
		if (rows >= 20) header.push("");
		const l = this.draft.leftSegments.length, r = this.draft.rightSegments.length;
		const counts = t(`${l} слева   ${r} справа`, `${l} left   ${r} right`);
		const draft = matchingPreset(this.draft, this.saved, this.preferred);
		const draftName = draft ? ` · ${draft.name}` : "";
		header.push(rule(mint(t("Черновик", "Draft") + clip(draftName, Math.max(0, n - 28))), this.notice ? warm(this.notice[lang]) : muted(counts)));
		const empty = session ? t("Нет данных в сессии", "No session data") : t("Пустая строка", "Empty status line");
		header.push(preview(this.draft, n, this.language, session) || muted(empty));
		if (session && this.showZeros && rows >= 15) {
			const zeros = zeroLine(this.draft, session, this.language);
			if (zeros) header.push(muted(zeros));
		}

		if (dialog) {
			const naming = dialog.kind === "name";
			const title = naming ? t("Имя пресета", "Preset name") : dialog.kind === "replace"
				? t("Заменить пресет?", "Replace preset?") : t("Удалить пресет?", "Delete preset?");
			header.push(rule(warm(title), naming ? muted("1–32") : ""));
			const name = naming ? dialog.text : this.saved[dialog.index]!.name;
			let line = "";
			for (const char of name) {
				if (width(line + char) > n - 4) {
					body.push(`  ${white(line)}`);
					line = "";
				}
				line += char;
			}
			body.push(`  ${white(line)}${naming ? mint("▏") : ""}`);
			if (naming && dialog.error) body.push(warm(dialog.error[lang]));
			else body.push(muted(t("Изменения вступят в силу после применения", "Changes take effect only when you apply")));
			const action = naming ? hint("Enter", t("Сохранить в черновике", "Save to draft")) : hint("Space", dialog.kind === "replace" ? t("Заменить", "Replace") : t("Удалить", "Delete"));
			footer.push(pair(action, hint("Esc", t("Назад", "Back"))));
		} else {
			const pick = hint("↑↓", t("Выбор", "Select"));
			if (this.tab === "presets") {
				const selected = this.preset(position);
				header.push(rule(lavender(t("Просмотр", "Preview")), lavender(selected.name)));
				header.push(preview(selected.layout, n, this.language, session) || muted(empty));
				if (!wide) header.push(lavender(this.description(position)));
				const remove = position >= builtins.length ? `   ${hint(t("D/В", "D"), t("Удалить", "Delete"))}` : "";
				footer.push(`${pick}   ${hint("Space", t("В черновик", "Load into draft"))}${remove}`);
			} else if (this.tab === "segments") {
				const side = this.side(position);
				const edit = side ? `${hint("Space", t("Выкл", "Off"))}  ${hint("←→", t("Сторона", "Side"))}  ${hint("-/+", t("Порядок", "Move"))}`
					: `${hint("Space", t("Вкл", "On"))}  ${hint("←", t("Слева", "Left"))}  ${hint("→", t("Справа", "Right"))}`;
				footer.push(`${pick}  ${edit}`);
			} else footer.push(`${pick}   ${hint("←→ / Space", t("Изменить", "Change"))}`);
			const restore = this.canRestore ? hint(t("R/К", "R"), t("Вернуть исходное", "Restore original")) : "";
			footer.push(pair(hint(t("S/Ы", "S"), t("Сохранить черновик", "Save draft as preset")), restore));
			footer.push(pair(hint("Enter", t("Применить глобально", "Apply globally")), hint("Esc", t("Отмена", "Cancel"))));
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
				} else if (this.tab === "segments") {
					const id = this.order[i]!;
					const side = this.side(i);
					const tint = id === "model" ? lavender : id === "cost" ? warm : white;
					const label = (focused ? mint : side ? tint : muted)(segments[id][lang]);
					const name = pointer + label;
					const info = side === "leftSegments" ? `${t("Слева", "Left")}  ${i + 1}/${l}` : `${t("Справа", "Right")}  ${i + 1 - l}/${r}`;
					body.push(pair(wide ? pad(name, 36) + muted(id) : name, side ? ink(info) : muted(t("Выкл", "Off"))));
				} else {
					const field = settings[i];
					const label = field ? field.label[lang] : t("Нулевые счётчики", "Zero counters");
					const value = field ? field.value(this.draft, lang) : this.showZeros ? t("Вкл", "On") : t("Выкл", "Off");
					body.push(pair(pointer + ink(label), focused ? mint(`‹ ${value} ›`) : muted(`${value}  `)));
				}
			}
		}
		header.push(...body, ...footer);
		header.length = Math.min(header.length, rows);
		for (let i = 0; i < header.length; i++) header[i] = " " + clip(header[i]!, n);
		return header;
	}
}
