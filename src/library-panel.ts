import { hint, lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { clip, width } from "./model.ts";

const actions = [
	[["C/С", "C"], ["Копировать", "Copy"], ["Этот пресет, не черновик", "The selected preset, not the draft"]],
	[["X/Ч", "X"], ["Экспортировать", "Export"], ["Выбранный пресет в файл", "Save the selected preset to a file"]],
	[["I/Ш", "I"], ["Импортировать", "Import"], ["Выбрать файл пресета", "Choose a preset file"]],
	[["N/Т", "N"], ["Переименовать", "Rename"], ["Изменить только имя", "Change only the name"]],
	[["D/В", "D"], ["Удалить", "Delete"], ["Убрать из библиотеки", "Remove from your library"]],
] as const;

const detailColumn = [0, 1].map(lang => Math.max(...actions.map(([keys, labels]) => width(`› ${keys[lang]} ${labels[lang]}  `))));
const folder = lavender("statusline-presets/");
const profile = muted("(omp config path)");

function windowStart(selected: number, count: number, rows: number): number {
	return Math.max(0, Math.min(selected - Math.floor(rows / 2), count - rows));
}

function fit(text: string, columns: number, counter?: string): string {
	if (!counter) return clip(text, columns);
	const room = columns - width(counter) - 1;
	return room > 2 ? `${pad(text, room)} ${white(counter)}` : clip(text, columns);
}

function item(text: string, focused: boolean, columns: number, counter?: string): string {
	const marker = focused ? mint("›") : " ";
	if (columns <= 2) return marker;
	return `${marker} ${fit(text, columns - 2, counter)}`;
}

export function exitMenu(selected: number, draft: boolean, zeros: boolean, lang: 0 | 1, columns: number, rows: number): string[] {
	const t = (ru: string, en: string) => lang ? en : ru;
	const choices = [t("Продолжить работу", "Continue editing"),
		draft ? t("В пресет и выйти", "Save as preset and exit") : t("Сохранить библиотеку и выйти", "Save library and exit"),
		t("Отбросить и выйти", "Discard changes and exit")];
	const lines: string[] = [];
	if (rows >= (zeros ? 6 : 5)) lines.push(warm(t("Несохранённые изменения", "Unsaved changes")));
	if (zeros && rows >= 3) lines.push(warm(t("Цвет и нули не сохранятся", "Zero settings not saved")));
	const room = Math.max(1, rows - lines.length - 1);
	const first = windowStart(selected, choices.length, room);
	for (let i = first; i < Math.min(choices.length, first + room); i++) {
		lines.push(item(choices[i]!, selected === i, columns));
	}
	if (lines.length + 1 < rows) lines.push(muted(t("Без применения в профиль", "No changes to the profile")));
	if (rows > 1) lines.push(hint("↑↓ Enter", t("Выбор", "Select")) + "  " + hint("Esc", t("Назад", "Back")));
	return lines;
}

export function libraryMenu(name: string, personal: boolean, selected: number, lang: 0 | 1, columns: number, rows: number): string[] {
	if (rows < 1 || columns < 1) return [];
	const count = personal ? actions.length : 3;
	selected = Math.max(0, Math.min(selected, count - 1));
	const lines: string[] = [];
	if (rows > 1) {
		const title = `${warm(lang ? "Preset:" : "Пресет:")} ${lavender(name)}`;
		lines.push(fit(title, columns, rows <= count ? `${selected + 1}/${count}` : undefined));
	}
	const available = rows - lines.length;
	const start = windowStart(selected, count, available);
	const detailAt = detailColumn[lang]!;
	for (let i = start; i < Math.min(start + available, count); i++) {
		const [keys, labels, details] = actions[i]!;
		const focused = i === selected;
		const label = focused ? mint(`${keys[lang]} ${labels[lang]}`) : hint(keys[lang], labels[lang]);
		let line = item(rows === 1 ? `${label}  ${lavender(name)}` : label, focused, columns);
		if (rows > 1 && detailAt + width(details[lang]) <= columns) {
			line = pad(line, detailAt) + (focused ? lavender : muted)(details[lang]);
		}
		lines.push(line);
	}
	return lines;
}

export function importList(files: readonly string[], selected: number, lang: 0 | 1, columns: number, rows: number): string[] {
	if (rows < 1 || columns < 1) return [];
	const title = warm(lang ? "Import preset" : "Импорт пресета");
	const location = `${white(lang ? "Profile" : "Профиль")} ${profile}: ${folder}`;
	const path = width(location) <= columns ? location : clip(`${folder} ${profile}`, columns);
	if (!files.length) {
		if (rows === 1) return [clip(`${warm(lang ? "Empty:" : "Пусто:")} ${folder} ${profile}`, columns)];
		const empty = lang ? "No files" : "Нет файлов";
		if (rows === 2) return [clip(`${title}  ${white(empty)}`, columns), path];
		const tip = lang ? "Put preset files here:" : "Положите файлы пресетов сюда:";
		return [clip(title, columns), white(clip(`${empty}. ${tip}`, columns)), path];
	}
	selected = Math.max(0, Math.min(selected, files.length - 1));
	const counter = `${selected + 1}/${files.length}`;
	const lines: string[] = [];
	if (rows > 1) {
		const heading = rows === 2 ? `${warm(lang ? "Import:" : "Импорт:")} ${folder}` : title;
		lines.push(fit(heading, columns, counter));
		if (rows > 2) lines.push(path);
	}
	const available = rows - lines.length;
	const start = windowStart(selected, files.length, available);
	for (let i = start; i < Math.min(start + available, files.length); i++) {
		const focused = i === selected;
		// File names come from the filesystem, not the validated preset inside the file.
		const name = files[i]!.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, "�");
		lines.push(item((focused ? mint : white)(name), focused, columns, rows === 1 ? counter : undefined));
	}
	return lines;
}
