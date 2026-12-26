import { hint, mint, muted, pad, warm, white } from "./chrome.ts";
import { navigate } from "./library.ts";
import { clip, dropLastGrapheme, dropLastWord, graphemes, validName, width, type Preset } from "./model.ts";
import { builtins } from "./presets.ts";

// Keep source indices: closing search never turns a result rank into a library action.
export class PresetSearch {
	private query = "";
	private invalid = false;
	private readonly matches: number[] = [];
	private page = 1;
	private readonly names: string[];

	constructor(private selected: number, saved: Preset[]) {
		this.names = builtins.map(p => p.name);
		for (const preset of saved) this.names.push(preset.name);
		this.filter();
	}

	private filter() {
		const needle = this.query.normalize().toLowerCase();
		this.matches.length = 0;
		for (const [index, name] of this.names.entries()) {
			if (!needle || name.normalize().toLowerCase().includes(needle)) this.matches.push(index);
		}
	}

	input(key: string, text?: string): number | "cancel" | undefined {
		if (key === "escape") return "cancel";
		if (key === "enter") return this.invalid ? undefined : this.matches[this.selected];
		if (key === "invalidText") {
			this.invalid = true;
			return;
		}
		if (key === "clearName") this.query = "";
		else if (key === "eraseWord") this.query = dropLastWord(this.query);
		else if (key === "backspace") this.query = dropLastGrapheme(this.query);
		else if (text) {
			if (text.length > 64 || !validName(this.query + text)) {
				this.invalid = true;
				return;
			}
			this.query += text;
		} else {
			if (this.matches.length) this.selected = navigate(this.selected, key, this.matches.length, this.page);
			return;
		}
		this.selected = 0;
		this.invalid = false;
		this.filter();
	}

	render(lang: 0 | 1, columns: number, rows: number): string[] {
		const count = this.matches.length;
		const counter = `${count ? this.selected + 1 : 0}/${count}`;
		const prefix = columns >= 32 ? warm(lang ? "Find preset: " : "Найти пресет: ") : warm("/ ");
		const room = Math.max(0, columns - width(prefix) - counter.length - 2);
		let value = this.query;
		if (width(value) > room) {
			// The input caret and the end being edited stay visible on narrow screens.
			const parts = graphemes.segment(value);
			let start = value.length, remaining = room - 1;
			while (start) {
				const last = parts.containing(start - 1)!;
				remaining -= width(last.segment);
				if (remaining < 0) break;
				start = last.index;
			}
			value = "…" + value.slice(start);
		}
		const lines = [pad(prefix + white(value) + mint("▏"), columns - counter.length) + muted(counter)];
		const footer = rows >= 3;
		this.page = Math.max(1, rows - 1 - Number(footer));
		if (this.invalid) lines.push(warm(lang ? "Use 1–32 printable characters" : "Введите 1–32 печатных знака"));
		else if (!count) lines.push(muted(lang ? "No matches" : "Нет совпадений"));
		else {
			const first = Math.max(0, Math.min(this.selected - Math.floor(this.page / 2), count - this.page));
			for (let i = first; i < Math.min(first + this.page, count); i++) {
				const index = this.matches[i]!;
				const name = this.names[index]!;
				const line = i === this.selected ? mint(`› ${name}`) : white(`  ${name}`);
				const kind = index < builtins.length ? (lang ? "Built-in" : "Встроенный") : (lang ? "Personal" : "Свой");
				lines.push(width(line) + width(kind) + 2 <= columns ? pad(line, columns - width(kind)) + muted(kind) : line);
			}
		}
		if (footer) {
			const pick = count && !this.invalid ? hint("↑↓ Enter", lang ? "Select" : "Выбрать") : hint("Ctrl+U", lang ? "Clear" : "Очистить");
			const back = columns < 32 ? warm("Esc") : hint("Esc", lang ? "Back" : "Назад");
			lines.push(pad(pick, columns - width(back)) + back);
		}
		return lines.slice(0, rows).map(line => " " + clip(line, columns));
	}
}
