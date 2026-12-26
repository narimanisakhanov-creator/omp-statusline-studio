import { hint, mint, muted, pad, warm, white } from "./chrome.ts";
import { ExchangeError, type presetExchange } from "./exchange.ts";
import type { Words } from "./fields.ts";
import { exitMenu, importList, libraryMenu } from "./library-panel.ts";
import { clip, dropLastGrapheme, dropLastWord, validName, width, type Layout, type Preset } from "./model.ts";
import { builtins } from "./presets.ts";

export type Exchange = ReturnType<typeof presetExchange>;
const commands = ["c", "x", "i", "n", "d"];
const invalid: Words = ["Введите от 1 до 32 печатных знаков", "Use 1 to 32 printable characters"];
const taken: Words = ["Имя занято. Введите другое", "Name in use. Choose another"];
const limit: Words = ["Лимит: 100 пресетов. Освободите место", "100 presets saved. Free a slot first"];
const folder = "statusline-presets/";

interface Naming {
	kind: "name";
	purpose: "save" | "rename" | "copy" | "import";
	text: string;
	original?: Preset;
	error?: Words;
}

type Dialog = Naming | { kind: "replace" | "delete" | "export"; preset: Preset }
	| { kind: "menu"; index: number } | { kind: "files"; files: string[]; index: number; error?: ExchangeError["issue"] }
	| { kind: "message"; title: Words; detail: string };

export type LibraryEdit = { kind: "delete"; index: number }
	| { kind: "save" | "rename" | "copy" | "import"; index: number; preset: Preset };

export function navigate(index: number, key: string, count: number, page: number) {
	switch (key) {
		case "up": return (index + count - 1) % count;
		case "down": return (index + 1) % count;
		case "home": return 0;
		case "end": return count - 1;
		case "pageUp": return Math.max(0, index - page);
		case "pageDown": return Math.min(count - 1, index + page);
		default: return index;
	}
}

// A dialog owns all keystrokes until dismissed. Only a completed edit reaches the draft.
export class LibraryDialogs {
	private dialog?: Dialog;
	private page = 1;
	private exit?: { index: number; draft: boolean; zeros: boolean };

	constructor(private readonly exchange?: Exchange) {}

	get context() { return this.dialog?.kind ?? (this.exit ? "exit" : undefined); }
	get open() { return this.context !== undefined; }
	get naming() { return this.dialog?.kind === "name"; }

	confirmExit(draft: boolean, zeros: boolean) {
		this.exit = { index: 0, draft, zeros };
	}

	start(key: string, selected: Preset, personal: boolean) {
		switch (key) {
			case "m": this.dialog = { kind: "menu", index: 0 }; break;
			case "s": this.dialog = { kind: "name", purpose: "save", text: "" }; break;
			case "c": this.dialog = { kind: "name", purpose: "copy", text: "", original: selected }; break;
			case "n":
				if (personal) this.dialog = { kind: "name", purpose: "rename", text: "", original: selected };
				break;
			case "d": case "delete":
				if (personal) this.dialog = { kind: "delete", preset: selected };
				break;
			case "x": this.dialog = { kind: "export", preset: selected }; break;
			case "i":
				try {
					this.dialog = { kind: "files", files: this.exchange!.list(), index: 0 };
				} catch {
					this.dialog = { kind: "message", title: ["Не открыть папку", "Cannot open folder"], detail: folder };
				}
		}
	}

	answer(key: string, text: string | undefined, saved: Preset[], selected: Preset, draft: Layout): (LibraryEdit & { exit?: true }) | "discard" | "saveExit" | undefined {
		if (key === "escape") {
			this.dialog = this.exit = undefined;
			return;
		}
		if (this.exit && !this.dialog) {
			const exit = this.exit;
			if (key !== "enter") {
				exit.index = navigate(exit.index, key, 3, 2);
				return;
			}
			if (exit.index === 1 && exit.draft) {
				this.start("s", selected, false);
				return;
			}
			this.exit = undefined;
			return exit.index === 1 ? "saveExit" : exit.index === 2 ? "discard" : undefined;
		}
		const edit = this.answerDialog(key, text, saved, selected, draft);
		if (edit && this.exit) {
			this.exit = undefined;
			return { ...edit, exit: true };
		}
		return edit;
	}

	private answerDialog(key: string, text: string | undefined, saved: Preset[], selected: Preset, draft: Layout): LibraryEdit | undefined {
		const dialog = this.dialog!;
		const index = saved.indexOf(selected);
		switch (dialog.kind) {
			case "menu": {
				const count = index < 0 ? 3 : commands.length;
				if (key === "enter" || commands.includes(key)) this.start(key === "enter" ? commands[dialog.index]! : key, selected, index >= 0);
				else dialog.index = navigate(dialog.index, key, count, this.page);
				return;
			}
			case "files": {
				if (!dialog.files.length) {
					if (key === "enter") this.start("i", selected, index >= 0);
					return;
				}
				if (key !== "enter") {
					const next = navigate(dialog.index, key, dialog.files.length, this.page);
					if (next !== dialog.index) dialog.error = undefined;
					dialog.index = next;
					return;
				}
				try {
					const original = this.exchange!.read(dialog.files[dialog.index]!);
					this.dialog = { kind: "name", purpose: "import", text: "", original };
				} catch (error) { dialog.error = error instanceof ExchangeError ? error.issue : "file"; }
				return;
			}
			case "message":
				if (key === "enter") this.dialog = undefined;
				return;
			case "export":
				if (key !== " ") return;
				try {
					const file = this.exchange!.write(dialog.preset);
					this.dialog = { kind: "message", title: ["Файл создан", "File exported"], detail: folder + file };
				} catch {
					this.dialog = { kind: "message", title: ["Не удалось сохранить файл", "Cannot export file"], detail: folder };
				}
				return;
			case "delete": case "replace":
				if (key !== " ") return;
				this.dialog = undefined;
				return dialog.kind === "delete" ? { kind: "delete", index }
					: { kind: "save", index: saved.indexOf(dialog.preset), preset: { name: dialog.preset.name, layout: draft } };
			case "name": {
				if (key === "backspace" || key === "clearName" || key === "eraseWord") {
					if (key === "clearName") dialog.text = "";
					else if (key === "eraseWord") dialog.text = dropLastWord(dialog.text);
					else dialog.text = dropLastGrapheme(dialog.text);
					dialog.error = undefined;
				} else if (key === "enter") {
					if (dialog.error) return;
					const edit = this.accept(dialog, saved, index, draft);
					if (edit) this.dialog = undefined;
					return edit;
				} else if (text) {
					if (text.length > 64 || !validName(dialog.text + text)) dialog.error = invalid;
					else {
						dialog.text += text;
						dialog.error = undefined;
					}
				}
			}
		}
	}

	private accept(dialog: Naming, saved: Preset[], selected: number, draft: Layout): LibraryEdit | undefined {
		const { purpose, original } = dialog;
		const name = (dialog.text || (purpose === "import" ? original!.name : "")).trim();
		const folded = name.toLowerCase();
		const match = (p: Preset) => p.name.toLowerCase() === folded;
		const existing = saved.findIndex(match);
		if (!validName(name)) dialog.error = invalid;
		else if (builtins.some(match)) dialog.error = ["Имя встроенного пресета занято", "Built-in preset name is in use"];
		else if (existing >= 0 && saved.findLastIndex(match) !== existing) {
			dialog.error = ["Сначала переименуй дубликаты", "Rename duplicate presets first"];
		} else if (existing >= 0 && purpose === "save") this.dialog = { kind: "replace", preset: saved[existing]! };
		else if (existing >= 0 && !(purpose === "rename" && existing === selected)) dialog.error = taken;
		else if (purpose !== "rename" && saved.length >= 100) dialog.error = limit;
		else return { kind: purpose, index: purpose === "rename" ? selected : saved.length, preset: { name, layout: original?.layout ?? draft } };
	}

	render(selected: Preset, personal: boolean, lang: 0 | 1, columns: number, rows: number) {
		if (this.exit && !this.dialog) return exitMenu(this.exit.index, this.exit.draft, this.exit.zeros, lang, columns, rows);
		const d = this.dialog!;
		const t = (ru: string, en: string) => lang ? en : ru;
		const room = Math.max(1, rows - 1);
		const back = hint("Esc", t("Назад", "Back"));
		const footer = (action: string) => pad(action, Math.max(0, columns - width(back))) + back;
		this.page = Math.max(1, room - 2);
		if (d.kind === "menu" || d.kind === "files") {
			const lines = d.kind === "menu" ? libraryMenu(selected.name, personal, d.index, lang, columns, room)
				: importList(d.files, d.index, lang, columns, room, d.error);
			const action = d.kind === "files" && !d.files.length ? hint("Enter", t("Обновить", "Refresh"))
				: d.kind === "files" && d.error ? hint("↑↓ Enter", t("Повторить", "Retry")) : hint("↑↓  Enter", t("Выбрать", "Select"));
			if (d.kind === "menu") lines.push(footer(action));
			else if (rows > 1) {
				const compact = !d.files.length ? action : d.error ? hint("Enter", t("Повторить", "Retry")) : warm("↑↓ Enter");
				lines.push(columns < 28 ? clip(`${compact}  ${warm("Esc")}`, columns) : footer(action));
			}
			return lines;
		}
		const lines: string[] = [];
		const noteOnSave = this.exit?.zeros ? t("Цвет и нули не сохранятся", "Zero settings not saved")
			: this.exit ? t("Без применения в профиль", "No changes to the profile")
			: t("Примените или выберите сохранение при выходе", "Apply or choose Save on exit to keep changes");
		let name: string, action: string, note: string;
		if (d.kind === "name") {
			const title = { save: t("Имя пресета", "Preset name"), copy: t("Имя копии", "Copy as"), rename: t("Новое имя", "Rename to"), import: t("Импорт", "Import as") }[d.purpose];
			lines.push(warm(title) + (d.original ? muted("  ·  " + d.original.name) : muted("  ·  1–32")));
			name = d.text;
			note = d.error ? warm(d.error[lang]) : muted(d.purpose === "import" ? t("Enter — исходное имя, или введи новое", "Enter keeps the name, or type another")
				: noteOnSave);
			action = hint("Enter", this.exit ? t("Сохранить и выйти", "Save and exit") : t("В черновик", "Keep in draft"));
		} else if (d.kind === "message") {
			lines.push(warm(d.title[lang]));
			name = d.detail;
			note = muted(t("Папка профиля: omp config path", "Profile folder: omp config path"));
			action = hint("Enter", t("Закрыть", "Close"));
		} else {
			const title = d.kind === "replace" ? t("Заменить пресет?", "Replace preset?") : d.kind === "export" ? t("Экспортировать пресет?", "Export preset?") : t("Удалить пресет?", "Delete preset?");
			lines.push(warm(title));
			name = d.preset.name;
			note = muted(d.kind === "export" ? t("Файл создастся сразу: ", "Writes immediately: ") + folder : noteOnSave);
			action = hint("Space", this.exit ? t("Заменить и выйти", "Replace and exit") : d.kind === "replace" ? t("Заменить", "Replace") : d.kind === "export" ? t("Экспорт", "Export") : t("Удалить", "Delete"));
		}
		let line = "";
		const cells = Math.max(1, columns - 4);
		for (const char of name) {
			if (width(line + char) > cells) {
				lines.push(`  ${white(line)}`);
				line = "";
			}
			line += char;
		}
		lines.push(`  ${white(line)}${d.kind === "name" ? mint("▏") : ""}`);
		if (d.kind === "name" && d.error) {
			if (lines.length >= room) lines.splice(0, lines.length - room + 1);
			lines.push(clip(note, columns));
		} else {
			if (lines.length < room) lines.push(clip(note, columns));
			if (lines.length > room) lines.splice(1, lines.length - room);
		}
		lines.push(footer(action));
		return lines;
	}
}
