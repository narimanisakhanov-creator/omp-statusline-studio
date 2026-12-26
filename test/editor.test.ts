import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetExchange } from "../src/exchange.ts";
import { Editor } from "../src/editor.ts";
import { baseLayout, segments, width, type Lang, type Layout, type Preset } from "../src/model.ts";
import { builtins } from "../src/presets.ts";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { demo, preview } from "../src/preview.ts";
import type { SessionView } from "../src/session.ts";

const esc = "\x1b";
const down = "\x1b[B";
const left = "\x1b[D";
const right = "\x1b[C";
const end = "\x1b[F";
const backTab = "\x1b[Z";

function keys(editor: Editor, ...sequence: string[]) {
	for (const key of sequence) expect(editor.input(key)).toBeUndefined();
}

function apply(editor: Editor, key = "\r") {
	const result = editor.input(key);
	if (result?.type !== "apply") throw new Error("Expected application of the draft");
	return result;
}

function clean(editor: Editor) {
	expect(editor.input("\r")).toEqual({ type: "cancel" });
}

function plain(text: string) {
	return text.replace(/\x1b\[[\d;]*m/g, "");
}

function screen(editor: Editor, columns: number, rows: number) {
	const lines = editor.render(columns, rows);
	expect(lines.length).toBeLessThanOrEqual(rows);
	for (const line of lines) {
		expect(width(line)).toBeLessThanOrEqual(columns);
		expect(plain(line)).not.toMatch(/[\r\n\x1b]/);
	}
	return plain(lines.join("\n"));
}

function layout(): Layout {
	return { ...baseLayout(), leftSegments: ["model", "path"], rightSegments: ["time", "cost"], segmentOptions: {} };
}

function personal(): Preset {
	return { name: "My night", layout: { ...layout(), leftSegments: ["git"], rightSegments: [] } };
}

test("accepting identical adaptive and history states keeps the chosen alias, segment focus and redo", () => {
	const current = { ...layout(), adaptive: { threshold: 80, narrow: personal().layout } };
	const history = [{ layout: structuredClone(current), showZeros: true, zeroColor: "warning" as const }];
	for (const tool of ["w", "j"]) {
		const saved = ["Opening", "Alias"].map(name => ({ name, layout: structuredClone(current) }));
		const editor = new Editor(current, saved, "en", false, { activePreset: "Opening", history, showZeros: true, zeroColor: "warning" });
		keys(editor, end, " ", "\t", down, right, "z");
		keys(editor, tool, " ");
		expect(screen(editor, 100, 24)).toContain("› Directory");
		expect(apply(editor).activePreset).toBe("Alias");
		keys(editor, "y");
		expect(apply(editor).layout.rightSegments).toEqual(["time", "cost", "path"]);
		keys(editor, "z", "z");
		clean(editor);
	}
});

test("favorite follows a rename, not a copy; removal, undo, redo and library-only exit preserve membership", () => {
	const editor = new Editor(layout(), [personal()], "en", false);
	keys(editor, end, "Л", "n", ..."Work", "\r", "c", ..."Other", "\r");
	expect(apply(editor).favorites).toEqual(["Work"]);
	keys(editor, "*");
	expect(screen(editor, 80, 16)).toContain("› ★ Work");
	keys(editor, "d", " ");
	expect(apply(editor).favorites).toEqual([]);
	keys(editor, "z");
	expect(apply(editor).favorites).toEqual(["Work"]);
	keys(editor, "y", esc, down);
	expect(apply(editor)).toMatchObject({ libraryOnly: true, favorites: [], layout: layout() });
});

test("favorite browsing wraps without loading; toggling twice restores the clean opening set", () => {
	const favorites = [builtins[0]!.name, personal().name];
	const editor = new Editor(layout(), [personal()], "ru", false, { favorites });
	keys(editor, "*");
	expect(screen(editor, 80, 16)).toContain("› ★ My night");
	keys(editor, "*", "k");
	expect(apply(editor)).toMatchObject({ favorites: [personal().name], layout: layout() });
	keys(editor, "k");
	clean(editor);
	expect(favorites[0]).toBe(builtins[0]!.name);
});

test("the help shortcut stays visible on short screens and names keep shortcut text", () => {
	for (const lang of ["ru", "en"] as const) {
		const editor = new Editor(layout(), [], lang, false);
		for (const stroke of ["", "\t", "e", esc, "\t", "b"]) {
			if (stroke) keys(editor, stroke);
			for (const [columns, rows] of [[20, 6], [45, 10], [120, 30]] as const) expect(screen(editor, columns, rows)).toContain("?");
		}
		const name = "HРGПJОKЛ*OЩWЦ?";
		keys(editor, esc, "s", ...name, "\r");
		expect(apply(editor).presets[0]?.name).toBe(name);
	}
});

test("adaptive previews and comparisons switch only below the threshold", () => {
	const narrow: Layout = { ...layout(), leftSegments: ["model"], rightSegments: [] };
	const draft = { ...personal().layout, adaptive: { threshold: 80, narrow } };
	const editor = new Editor(draft, [], "en", false);
	for (const stroke of ["", "b"]) {
		if (stroke) keys(editor, stroke);
		for (const columns of [79, 80]) {
			const lines = editor.render(columns, 30);
			for (const bar of preview(columns === 79 ? narrow : draft, columns, demo)) expect(lines).toContain(bar);
		}
	}
});

test("a legacy custom line opens on its matching personal preset, separate from the cursor", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(layout(), [personal(), dev], "ru", true);
	expect(screen(editor, 50, 15)).toMatch(/› Dev[^\n]*Активен/);
	keys(editor, "\x1b[A");
	const moved = screen(editor, 100, 28);
	expect(moved).toContain("› My night");
	expect(moved).toMatch(/ Dev[^\n]*Активен/);
	clean(editor);
	keys(editor, " ");
	expect(apply(editor).activePreset).toBe("My night");
	expect(screen(editor, 100, 28)).toMatch(/ Dev[^\n]*Активен/);
});

test("the opening profile, cursor and Enter target stay distinct after loading Forge", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(layout(), [dev], "en", true, { activePreset: "Dev" });
	keys(editor, "\x1b[H", down, down);
	const browsing = screen(editor, 50, 15);
	expect(browsing).toContain("Profile: Dev");
	expect(browsing).toMatch(/Preview[^\n]*Forge/);
	expect(browsing).toMatch(/Enter[^\n]*Close/);
	clean(editor);
	keys(editor, " ", down);
	for (const columns of [30, 50, 100]) {
		const loaded = screen(editor, columns, 15);
		expect(loaded).toContain("Profile: Dev");
		expect(loaded).toMatch(/Draft\*[^\n]*Forge/);
		expect(loaded).toMatch(/Enter[^\n]*Forge[^\n]*globally/);
	}
	expect(apply(editor).activePreset).toBe("Forge");
	keys(editor, "z");
	clean(editor);
	keys(editor, "y", esc, "\r", esc, end, esc);
	expect(apply(editor).activePreset).toBe("Forge");
});

test("a native profile name is shown but never saved as an alias", () => {
	const editor = new Editor(layout(), [], "en", false, { nativePreset: "native-compact" });
	expect(screen(editor, 50, 12)).toContain("Profile: native-compact");
	clean(editor);
	keys(editor, "l");
	expect(apply(editor).activePreset).toBeUndefined();
});

test("language-only Enter persists the locale without promoting a guessed alias", () => {
	const editor = new Editor(layout(), [{ name: "Dev", layout: layout() }], "en", true, { savedLang: "ru" });
	const result = apply(editor);
	expect(result.lang).toBe("en");
	expect(result.activePreset).toBeUndefined();
	keys(editor, "l");
	clean(editor);
});

test("exit saves only the named draft and staged library, even when the cursor and zero settings differ", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(layout(), [dev], "en", true, { activePreset: "Dev" });
	keys(editor, "n", ..."Work", "\r", "\x1b[H", down, down, " ", end, backTab, end, " ", esc);
	expect(screen(editor, 50, 12)).toContain("Continue");
	keys(editor, down, "\r", ..."Work", "\r", esc, esc, down, "\r", ..."New");
	const saved = apply(editor);
	expect(saved.libraryOnly).toBe(true);
	expect(saved.activePreset).toBe("Work");
	expect(saved.layout).toEqual(layout());
	expect(saved.showZeros).toBe(false);
	expect(saved.presets).toEqual([{ name: "Work", layout: layout() }, { name: "New", layout: builtins[2]!.layout }]);
});

test("an already staged draft exits without a second name or a profile change", () => {
	const editor = new Editor(layout(), [], "ru", false);
	keys(editor, "\t", right, "ы", ..."Новый", "\r", esc, down);
	const result = apply(editor);
	expect(result.libraryOnly).toBe(true);
	expect(result.layout).toEqual(layout());
	expect(result.presets[0]?.layout.leftSegments).toEqual(["path"]);
	expect(result.activePreset).toBeUndefined();
});

test("exit overwrite confirms separately and unlinks the old active name", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(layout(), [dev], "en", true, { activePreset: "Dev" });
	keys(editor, "\t", right, esc, down, "\r", ..."DEV", "\r", "\r");
	expect(screen(editor, 50, 15)).toContain("Replace and exit");
	const result = apply(editor, " ");
	expect(result.libraryOnly).toBe(true);
	expect(result.activePreset).toBeUndefined();
	expect(result.detached).toBe(true);
	expect(result.presets[0]?.layout.leftSegments).toEqual(["path"]);
	expect(dev.layout).toEqual(layout());
});

test("deleting the active alias never promotes its twin, and library-only exit needs no extra name", () => {
	const saved = ["Dev", "Twin"].map(name => ({ name, layout: layout() }));
	const editor = new Editor(layout(), saved, "en", true, { activePreset: "Dev" });
	keys(editor, "d", " ", esc, esc, "z");
	clean(editor);
	keys(editor, "y", esc, down);
	expect(screen(editor, 30, 7)).toContain("Save library");
	const result = apply(editor);
	expect(result.libraryOnly).toBe(true);
	expect(result.activePreset).toBeUndefined();
	expect(result.presets).toEqual([saved[1]!]);
	expect(result.detached).toBe(true);
	const reopened = new Editor(result.layout, result.presets, "en", true, result);
	expect(screen(reopened, 80, 20)).not.toContain("Active");
	keys(reopened, "l");
	expect(apply(reopened).detached).toBe(true);
	keys(reopened, end, " ");
	const rebound = apply(reopened);
	expect(rebound.activePreset).toBe("Twin");
	expect(rebound.detached).toBeUndefined();
});

for (const lang of ["ru", "en"] as const) {
	test(`30×7 warns about lost zero settings even while preserving the alias in ${lang}`, () => {
		const saved = ["Work", "Dev"].map(name => ({ name, layout: layout() }));
		const editor = new Editor(layout(), saved, lang, true, { activePreset: "Work", session: { ...demo, shape: "rule" } });
		keys(editor, end, " ", backTab, end, " ", esc, down);
		const screenText = screen(editor, 30, 7);
		expect(screenText).toContain(lang === "ru" ? "нули не сохранятся" : "Zero settings not saved");
		expect(screenText).toContain(lang === "ru" ? "Сохранить библиотеку" : "Save library");
		const result = apply(editor);
		expect(result.activePreset).toBe("Dev");
		expect(result.showZeros).toBe(false);
	});

	test(`30 columns distinguish library aliases from global zero settings in ${lang}`, () => {
		const saved = ["Work", "Dev"].map(name => ({ name, layout: layout() }));
		const editor = new Editor(layout(), saved, lang, true, { activePreset: "Work" });
		keys(editor, end, " ", "\x1b[H");
		expect(screen(editor, 30, 15)).toContain(lang === "ru" ? "Enter Dev библиотека" : "Enter Dev library");
		keys(editor, esc, down);
		expect(screen(editor, 30, 12)).toContain(lang === "ru" ? "Сохранить библиотеку" : "Save library");
		const chosen = apply(editor);
		expect(chosen.libraryOnly).toBe(true);
		expect(chosen.activePreset).toBe("Dev");
		expect(chosen.presets).toEqual(saved);
		const reopened = new Editor(layout(), saved, lang, true, chosen);
		keys(reopened, backTab, end, " ");
		expect(screen(reopened, 30, 15)).toContain(lang === "ru" ? "Enter Dev нули глобально" : "Enter Dev zeros globally");
		expect(apply(reopened).showZeros).toBe(true);
	});
}

test("returning from Work to the opening layout by hand restores Dev before applying or saving the library", () => {
	const dev: Preset = { name: "Dev", layout: { ...layout(), separator: "block" } };
	const work: Preset = { name: "Work", layout: { ...layout(), separator: "pipe" } };
	const editor = new Editor(dev.layout, [dev, work], "en", true, { activePreset: "Dev" });
	keys(editor, end, " ", backTab, left);
	expect(screen(editor, 50, 15)).toContain("Draft · Dev");
	clean(editor);
	keys(editor, "\t", "c", ..."Copy", "\r");
	expect(apply(editor).activePreset).toBe("Dev");
	keys(editor, esc, down);
	const result = apply(editor);
	expect(result.libraryOnly).toBe(true);
	expect(result.activePreset).toBe("Dev");
});

test("retrying an exit overwrite does not revive a previously loaded alias", () => {
	const dev: Preset = { name: "Dev", layout: { ...layout(), separator: "block" } };
	const work: Preset = { name: "Work", layout: { ...layout(), separator: "pipe" } };
	const editor = new Editor(dev.layout, [dev, work], "en", true, { activePreset: "Dev" });
	keys(editor, end, " ", backTab, left, end, " ", esc, down, "\r", ..."Work", "\r");
	const first = apply(editor, " ");
	expect(first.activePreset).toBe("Dev");
	expect(first.presets[1]?.layout).toEqual(dev.layout);
	editor.saveFailed("Library is locked");
	keys(editor, esc, esc, down);
	expect(apply(editor)).toEqual(first);
});

test("retrying a blocked exit-save of zero settings never activates the new alias", () => {
	const editor = new Editor(layout(), [{ name: "Dev", layout: layout() }], "en", true, { activePreset: "Dev" });
	keys(editor, backTab, end, " ", esc, down, "\r", ..."New");
	const first = apply(editor);
	expect(first.activePreset).toBe("Dev");
	expect(first.presets.map(p => p.name)).toEqual(["Dev", "New"]);
	editor.saveFailed("Library is locked");
	keys(editor, esc, esc, down);
	expect(apply(editor)).toEqual(first);
});

test("previous application compares the opening profile, not the draft, and Esc keeps undo and redo", () => {
	const previous = { layout: layout(), showZeros: true, zeroColor: "accent" as const };
	const editor = new Editor(layout(), [], "en", true, {}, previous);
	keys(editor, "\t", right);
	const draft = screen(editor, 100, 24);
	expect(draft).toContain("P Previous");
	keys(editor, "p", " "); // No confirmation before the first frame.
	const comparison = screen(editor, 100, 24);
	expect(comparison).toContain("Current");
	expect(comparison).toContain("Previous");
	expect(comparison).toContain("Zero counters  Off → On");
	expect(comparison).toContain("Zero colour  Dim → Accent");
	expect(comparison).not.toContain("Left  ");
	expect(comparison).toContain("Space Restore");
	expect(comparison).toContain("Esc Cancel");
	keys(editor, "\r", "b", "r", "e", "z", "\t", "\x1b[32;1:2u", "\x1b[200~ \x1b[201~", esc);
	expect(screen(editor, 100, 24)).toBe(draft);
	keys(editor, "z");
	clean(editor);
	keys(editor, "y");
	expect(apply(editor).layout.leftSegments).toEqual(["path"]);
});

test("previous application reserves visible differences ahead of bars and loss reasons at 120×7", () => {
	const profile = layout();
	const editor = new Editor(profile, [], "en", false, { session: demo },
		{ layout: profile, showZeros: true, zeroColor: "accent" });
	keys(editor, "p", " ");
	const view = screen(editor, 120, 7);
	for (const label of ["Current", "Previous", "Zero counters  Off → On", "Zero colour  Dim → Accent", "Space Restore", "Esc Cancel"]) {
		expect(view).toContain(label);
	}
	expect(editor.input(" ")).toEqual({ type: "previous", lang: "en" });
});

for (const lang of ["ru", "en"] as const) {
	test(`previous application ignores navigation and confirmation on invisible pages in ${lang}`, () => {
		const previous = { layout: personal().layout, showZeros: true, zeroColor: "warning" as const };
		const editor = new Editor(layout(), [], lang, false, {}, previous);
		const control = new Editor(layout(), [], lang, false, {}, previous);
		const draft = screen(editor, 100, 24);
		for (const e of [editor, control]) keys(e, "p");
		const compare = (rows: number) => {
			const page = screen(control, 22, rows);
			expect(screen(editor, 22, rows)).toBe(page);
			return page;
		};
		const hidden = (columns: number, rows: number, ...input: string[]) => {
			for (const e of [editor, control]) expect(screen(e, columns, rows)).not.toContain("Space");
			keys(editor, ...input);
		};
		compare(8);
		hidden(2, 1, down);
		const first = compare(7);
		expect(first).toContain(lang === "ru" ? "Слева" : "Left");
		for (const e of [editor, control]) keys(e, down);
		const second = compare(7);
		expect(second).not.toBe(first);
		for (const [columns, rows] of [[22, 0], [2, 8], [12, 12], [22, 6]] as const) {
			hidden(columns, rows, "\x1b[A", " ");
			expect(compare(7)).toBe(second);
		}
		let page = second;
		for (let i = 0; i < 10 && !page.includes("Space"); i++) {
			for (const e of [editor, control]) keys(e, down);
			page = compare(7);
		}
		expect(page).toContain("Space");
		hidden(2, 1, " ");
		expect(compare(7)).toBe(page);
		expect(control.input(" ")).toEqual({ type: "previous", lang });
		screen(editor, 2, 1);
		keys(editor, esc);
		expect(screen(editor, 100, 24)).toBe(draft);
	});

	test(`previous application keeps the model width across repeated resize in ${lang}`, () => {
		const current = layout();
		const previous: Layout = {
			...personal().layout, separator: "powerline-thin", transparent: !current.transparent,
			sessionAccent: !current.sessionAccent, showHookStatus: !current.showHookStatus,
			segmentOptions: { model: { display: "full", showProvider: true, maxLength: 9007199254740991, showThinkingLevel: false } },
		};
		const editor = new Editor(current, [], lang, true, {}, { layout: previous, showZeros: true, zeroColor: "warning" });
		keys(editor, "\t", right);
		const draft = screen(editor, 100, 24);
		keys(editor, "p");
		const first = screen(editor, 22, 7);
		expect(screen(editor, 40, 9)).toContain(lang === "ru" ? "Слева" : "Left");
		expect(screen(editor, 22, 7)).toBe(first);
		keys(editor, down, down, " ");
		const taller = screen(editor, 22, 11);
		expect(taller).not.toContain("Space");
		let page = screen(editor, 22, 7);
		expect(page).not.toBe(first);
		for (const line of page.split("\n").slice(1, 4)) expect(taller).toContain(line);
		for (let i = 0; i < 20 && !page.includes("9007199254740991"); i++) {
			keys(editor, down, " ");
			page = screen(editor, 22, 7);
		}
		expect(page).toContain("9007199254740991");
		expect(page).not.toContain("Space");
		for (let i = 0; i < 2; i++) {
			expect(screen(editor, 40, 9)).toContain("9007199254740991");
			expect(screen(editor, 22, 7)).toBe(page);
			expect(screen(editor, 22, 9)).toContain("9007199254740991");
			expect(screen(editor, 22, 7)).toBe(page);
		}
		keys(editor, " ", esc);
		expect(screen(editor, 100, 24)).toBe(draft);
	});
}

test("previous application requires reviewing uncut values at 22 columns, even after queued keys and resize", () => {
	const previous: Layout = { ...personal().layout, separator: "powerline-thin", segmentOptions: { model: { maxLength: 9007199254740991 } } };
	const editor = new Editor(layout(), [], "ru", false, {}, { layout: previous, showZeros: true, zeroColor: "warning" });
	expect(screen(editor, 36, 12)).toContain("P/З");
	keys(editor, "З");
	const initial = screen(editor, 22, 7);
	for (const label of ["Текущая", "Предыдущая", "Слева", "Модель", "Папка", "Esc Отмена", "↓"]) expect(initial).toContain(label);
	expect(initial).not.toContain("Space");
	let page = initial;
	const seen = [initial];
	for (let i = 0; i < 32 && !page.includes("Space"); i++) {
		keys(editor, " ", down, down, down, down, down, " ");
		page = screen(editor, 22, 7);
		seen.push(page);
	}
	const review = seen.join("\n");
	for (const text of ["Ветка Git", "Справа", "Часы", "Стоимость", "Разделитель", "Блок", "Тонкий Powerline",
		"Ширина модели", "Без лимита", "9007199254740991", "Нулевые счётчики", "Выкл", "Вкл", "Цвет нулей", "Приглушённый", "Внимание"]) {
		expect(review).toContain(text);
	}
	expect(review).not.toContain("…");
	expect(page).toContain("Space Вернуть");
	keys(editor, "\x1b[A", " ");
	expect(screen(editor, 22, 7)).not.toContain("Space");
	keys(editor, down, " ");
	expect(screen(editor, 22, 7)).toContain("Space Вернуть");
	expect(screen(editor, 22, 6)).not.toContain("Space");
	keys(editor, " ");
	for (const [columns, rows] of [[22, 2], [12, 12], [2, 1], [22, 0]]) {
		expect(screen(editor, columns!, rows!)).not.toContain("Space");
		keys(editor, " ");
	}
	expect(screen(editor, 120, 32)).toContain("Space Вернуть");
	expect(screen(editor, 22, 7)).toBe(page);
	keys(editor, "\x1b[A", " ");
	const normal = screen(editor, 120, 32);
	for (const label of ["Текущая", "Предыдущая", "Space Вернуть", "Esc Отмена", "Внимание", "9007199254740991"]) expect(normal).toContain(label);
	expect(editor.input(" ")).toEqual({ type: "previous", lang: "ru" });
	editor.saveFailed("Conflict");
	keys(editor, esc);
	clean(editor);
});

test("previous application wraps long English and Russian labels before confirmation at 22×7", () => {
	for (const lang of ["ru", "en"] as const) {
		const current: Layout = { ...layout(), transparent: false, leftSegments: ["usage"] };
		const previous: Layout = { ...current, transparent: true, segmentOptions: { usage: { showResetCredits: false } } };
		const editor = new Editor(current, [], lang, false, {}, { layout: previous, showZeros: false });
		keys(editor, "p");
		const pages = [screen(editor, 22, 7)];
		expect(pages[0]).not.toContain("Space");
		while (pages.length < 10 && !pages.at(-1)!.includes("Space")) {
			keys(editor, " ", down);
			pages.push(screen(editor, 22, 7));
		}
		expect(pages.at(-1)).toContain("Space");
		expect(pages.join(" ").replace(/\s+/g, " ")).toContain(lang === "ru" ? "Показывать оставшиеся сбросы" : "Transparent background");
	}
});
test("previous application wraps a narrow colour change and never confirms an empty comparison", () => {
	const profile = layout();
	const editor = new Editor(profile, [], "ru", false, {}, { layout: profile, showZeros: false, zeroColor: "warning" });
	keys(editor, "p");
	const narrow = screen(editor, 22, 7);
	for (const label of ["Цвет нулей", "Приглушённый", "Внимание", "Space Вернуть", "Esc Отмена"]) expect(narrow).toContain(label);
	expect(editor.input(" ")?.type).toBe("previous");
	const same = new Editor(profile, [], "en", false, {}, { layout: layout(), showZeros: false });
	keys(same, "p");
	expect(screen(same, 120, 24)).not.toContain("Space Restore");
	keys(same, " ", esc);
	clean(same);
});

test("previous application is unavailable without history and separate from B and R", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "p", "з");
	expect(screen(editor, 80, 20)).not.toContain("P Previous");
	clean(editor);
	const history = new Editor(layout(), [], "en", true, {}, { layout: personal().layout, showZeros: false });
	keys(history, "b", "p", " ");
	expect(screen(history, 80, 20)).toContain("After · draft");
	keys(history, esc, "r", "p");
	expect(history.input(" ")?.type).toBe("restore");
});

test("failed restore and failed exit-save resume the draft with working history", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "\t", right, "r");
	expect(editor.input(" ")?.type).toBe("restore");
	editor.saveFailed("Profile conflict");
	keys(editor, " ", "z", "r", "s", "x");
	const message = screen(editor, 30, 7);
	expect(message).toContain("Profile conflict");
	expect(message).toContain("X");
	keys(editor, "\r");
	expect(apply(editor).layout.leftSegments).toEqual(["path"]);
	keys(editor, esc, down, "\r", ..."New");
	expect(apply(editor).libraryOnly).toBe(true);
	editor.saveFailed("Write failed");
	keys(editor, esc, "z");
	expect(apply(editor).presets).toEqual([]);
	keys(editor, "z");
	clean(editor);
	keys(editor, "y", "y");
	expect(apply(editor).presets[0]?.layout.leftSegments).toEqual(["path"]);
});

test("naming the unmodified native layout targets the library, not the global config", () => {
	const editor = new Editor(layout(), [], "en", false, { nativePreset: "minimal" });
	keys(editor, "s", ..."Dev", "\r");
	expect(screen(editor, 30, 15)).toContain("Enter Dev library");
	expect(apply(editor).activePreset).toBe("Dev");
});

test("identical aliases remember the explicitly loaded name, not the last row visited", () => {
	const presets = ["Work", "Dev"].map(name => ({ name, layout: layout() }));
	const ambiguous = new Editor(layout(), presets, "en", true);
	expect(screen(ambiguous, 100, 28)).not.toContain("Active");
	keys(ambiguous, end, " ", "\x1b[H");
	const chosen = apply(ambiguous);
	expect(chosen.activePreset).toBe("Dev");
	const reopened = new Editor(chosen.layout, chosen.presets, "en", true, chosen);
	expect(screen(reopened, 50, 15)).toMatch(/› Dev[^\n]*Active/);
	keys(reopened, backTab, right);
	expect(apply(reopened).activePreset).toBeUndefined();
	keys(reopened, left);
	clean(reopened);
});

test("stale names and deleted presets never mark a different layout as applied", () => {
	const dev = { name: "Dev", layout: layout() };
	const changed = new Editor({ ...layout(), transparent: true }, [dev], "en", true, { activePreset: "Dev" });
	expect(screen(changed, 100, 28)).not.toContain("Active");
	clean(changed);
	const editor = new Editor(layout(), [dev], "en", true, { activePreset: "Dev" });
	keys(editor, "d", " ");
	expect(screen(editor, 100, 28)).not.toContain("Active");
	const result = apply(editor);
	expect(result.activePreset).toBeUndefined();
	expect(result.detached).toBe(true);
});

test("personal copies beat builtin matches until another name is explicitly applied", () => {
	const focus = builtins[1]!;
	const saved = [{ name: "Dev", layout: structuredClone(focus.layout) }];
	const editor = new Editor(focus.layout, saved, "en", true);
	expect(screen(editor, 100, 28)).toMatch(/› Dev[^\n]*Active/);
	keys(editor, "\x1b[H", down, " ");
	const result = apply(editor);
	expect(result.activePreset).toBe("Focus");
	const reopened = new Editor(result.layout, saved, "en", true, result);
	expect(screen(reopened, 100, 28)).toMatch(/› Focus[^\n]*Active/);
	keys(reopened, "s", ..."Alias", "\r");
	expect(apply(reopened).activePreset).toBe("Alias");
});

test("zero readouts are a profile preference, not part of a preset or the native layout", () => {
	const editor = new Editor(layout(), [{ name: "Dev", layout: layout() }], "ru", true, { activePreset: "Dev" });
	keys(editor, backTab, end);
	expect(screen(editor, 50, 15)).toContain("Нулевые счётчики");
	keys(editor, " ");
	const result = apply(editor);
	expect(result.showZeros).toBe(true);
	expect(result.activePreset).toBe("Dev");
	expect(result.layout).toEqual(layout());
	const reopened = new Editor(result.layout, result.presets, "ru", true, result);
	keys(reopened, backTab, end);
	expect(screen(reopened, 50, 15)).toMatch(/Нулевые счётчики[^\n]*Вкл/);
	keys(reopened, left);
	keys(reopened, esc);
	expect(screen(reopened, 50, 12)).toContain("нули");
	keys(reopened, end);
	expect(reopened.input("\r")).toEqual({ type: "cancel" });
});

test("browsing a personal preset shows both samples but Enter still applies the previous draft", () => {
	const current = layout();
	const saved = [personal()];
	const editor = new Editor(current, saved, "en", true);
	keys(editor, end);
	const view = screen(editor, 100, 28);
	expect(view).toContain("Draft");
	expect(view).toContain("Preview");
	expect(view).toContain(plain(preview(current, 100, demo)[0]!).trim());
	expect(view).toContain(plain(preview(saved[0]!.layout, 100, demo)[0]!).trim());
	clean(editor);
	keys(editor, "\t", right, backTab);
	const result = apply(editor);
	expect(result.layout.leftSegments).toEqual(["path"]);
	expect(result.presets).toEqual(saved);
	expect(result.activePreset).toBeUndefined();
});

test("Space loads a copy; changing its side never edits the saved or built-in source", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "en", false);
	keys(editor, end, " ", "\t", right);
	const result = apply(editor);
	expect(result.layout.leftSegments).toEqual([]);
	expect(result.layout.rightSegments).toEqual(["git"]);
	expect(result.presets).toEqual([personal()]);
	expect(saved).toEqual([personal()]);

	const original = structuredClone(builtins[0]!.layout);
	const fromBuiltin = new Editor(layout(), [], "ru", false);
	keys(fromBuiltin, "\x1b[H", " ", backTab, right);
	const view = screen(fromBuiltin, 100, 28);
	const edited = apply(fromBuiltin).layout;
	expect(view).toContain(plain(preview(edited, 100, demo)[0]!).trim());
	expect(edited.separator).not.toBe(original.separator);
	expect({ ...edited, separator: original.separator }).toEqual(original);
	expect(builtins[0]!.layout).toEqual(original);
});

test("moving across sides, reordering and toggling keep the same segment focused and unique", () => {
	const current = layout();
	const editor = new Editor(current, [], "ru", false);
	keys(editor, "\t", "\x1bOC", "\x1b[1;2A", "-", "-", "+");
	const moved = apply(editor).layout;
	expect(moved.leftSegments).toEqual(["path"]);
	expect(moved.rightSegments).toEqual(["time", "model", "cost"]);

	const toggled = new Editor(current, [], "en", false);
	keys(toggled, "\t", " ", right, right, " ", left);
	const final = apply(toggled).layout;
	expect(final.leftSegments).toEqual(["path", "model"]);
	expect(final.rightSegments).toEqual(["time", "cost"]);
	expect(current).toEqual(layout());
});

test("free limit resets in Ledger agree with the demo credit badge", () => {
	const ledger = builtins.find(preset => preset.name === "Ledger")!;
	const editor = new Editor(ledger.layout, [], "en", false, { session: demo });
	keys(editor, "v", "\t", "t");
	const view = screen(editor, 120, 20);
	expect(view).toContain("Type A: 2 · by 20.12, 24.12");
	expect(view).toContain("Type B: 1 · by 22.12");
	expect(view).toContain("✦ 3");
	expect(view).not.toContain("usable");
});

test("free limit resets keep both groups and segment controls on a short terminal", () => {
	const editor = new Editor(layout(), [], "ru", false, { session: demo });
	keys(editor, "v", "\t", "t");
	const view = screen(editor, 80, 11);
	for (const part of ["Ближайший: 20.12 · тип А", "Тип А: 2 · до 20.12, 24.12", "Тип Б: 1 · до 22.12", "› Модель", "Space", "Enter", "Esc"]) {
		expect(view).toContain(part);
	}
	keys(editor, "l", down);
	const en = screen(editor, 80, 11);
	for (const part of ["Nearest: 20.12 · type A", "Type A: 2 · by 20.12, 24.12", "Type B: 1 · by 22.12", "› Directory"]) {
		expect(en).toContain(part);
	}
});

for (const [shape, columns] of [["rule", 80], ["band", 40]] as const) {
	test(`free limit resets reserve all dates at ${shape} ${columns}×11 and restore the preview`, () => {
		const editor = new Editor(layout(), [], "ru", false, { session: { ...demo, shape } });
		keys(editor, "v", "\t");
		const before = screen(editor, columns, 11);
		keys(editor, "t");
		const view = screen(editor, columns, 11);
		for (const part of ["Ближайший: 20.12 · тип А", "Тип А: 2 · до 20.12, 24.12", "Тип Б: 1 · до 22.12", "› Модель", "Enter", "Esc"]) {
			expect(view).toContain(part);
		}
		for (const [w, h] of [[20, 6], [30, 8], [50, 10], [80, 12], [100, 15]] as const) {
			const resized = screen(editor, w, h);
			for (const part of ["20.12", "22.12", "24.12", "› Модель", "Esc"]) expect(resized).toContain(part);
		}
		expect(screen(editor, 20, 5)).toContain("Нужно 20×6");
		keys(editor, "t");
		expect(screen(editor, columns, 11)).toBe(before);
	});
}

test("free limit resets are opt-in demo data and never edit the draft or snapshot", () => {
	const current = layout();
	const editor = new Editor(current, [], "ru", false, { session: demo });
	keys(editor, "\t", "v");
	const off = screen(editor, 80, 20);
	expect(off).not.toMatch(/20\.12|22\.12|24\.12|Тип [АБ]:/);
	expect(off).toContain("Бесплатные сбросы лимита");
	keys(editor, "е");
	for (const columns of [30, 50, 100]) {
		const on = screen(editor, columns, 15);
		expect(on).toContain("Тип А: 2 · до 20.12, 24.12");
		expect(on).toContain("Тип Б: 1 · до 22.12");
		expect(on).toContain("Ближайший: 20.12 · тип А");
	}
	keys(editor, "l");
	const compact = screen(editor, 20, 15);
	expect(compact).toContain("Nearest: 20.12 A");
	expect(compact).toContain("A: 2 · 20.12,24.12");
	expect(compact).toContain("B: 1 · 22.12");
	keys(editor, "l");
	const ru = screen(editor, 20, 15);
	expect(ru).toContain("Ближайший: 20.12 А");
	expect(ru).toContain("А: 2 · 20.12,24.12");
	expect(ru).toContain("Б: 1 · 22.12");
	keys(editor, "l");
	const en = screen(editor, 30, 15);
	expect(en).toContain("Type A: 2 · by 20.12, 24.12");
	expect(en).toContain("Type B: 1 · by 22.12");
	expect(en).toContain("Nearest: 20.12 · type A");
	keys(editor, "v", "t");
	expect(screen(editor, 100, 25)).not.toMatch(/Free limit resets|20\.12|22\.12|24\.12/);
	keys(editor, "v", "l");
	expect(screen(editor, 50, 15)).toContain("20.12");
	clean(editor);
	keys(editor, right, "t");
	expect(screen(editor, 50, 15)).not.toMatch(/20\.12|22\.12|24\.12/);
	keys(editor, "t");
	expect(apply(editor).layout).toEqual({ ...current, leftSegments: ["path"], rightSegments: ["time", "cost", "model"] });
	keys(editor, "z");
	expect(editor.input(esc)).toEqual({ type: "cancel" });
});

test("on a small screen the last disabled segment stays reachable even when every segment is off", () => {
	const current = { ...layout(), leftSegments: [], rightSegments: [] };
	const editor = new Editor(current, [], "en", false);
	const ids = Object.keys(segments) as (keyof typeof segments)[];
	keys(editor, "\t", "\x1b[6~", end);
	const view = screen(editor, 50, 15);
	expect(view).toContain(segments[ids.at(-1)!][1]);
	expect(view).toContain("29/29");
	keys(editor, right);
	expect(apply(editor).layout.rightSegments).toEqual([ids.at(-1)!]);
});

test("moving or hiding a second occurrence never edits the first; the last catalog entry remains reachable", () => {
	const current: Layout = { ...layout(), leftSegments: ["model", "path", "model", "git"], rightSegments: ["model", "time"] };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\t", down, down, "+");
	const moved = screen(editor, 100, 28);
	expect(moved).toMatch(/› Model[^\n]*Left\s+4\/4/);
	expect(moved).toContain("Shared by all copies");
	expect(moved).toContain("4/31");
	keys(editor, right, "-");
	expect(screen(editor, 50, 15)).toMatch(/› Model[^\n]*Right\s+2\/3/);
	keys(editor, " ", end);
	expect(screen(editor, 50, 15)).toContain("Vim mode");
	const result = apply(editor);
	expect(result.layout.leftSegments).toEqual(["model", "path", "git"]);
	expect(result.layout.rightSegments).toEqual(["model", "time"]);
	expect(current.leftSegments).toEqual(["model", "path", "model", "git"]);
});

test("disabling an occurrence keeps it selectable and Space restores its side and rank", () => {
	const current: Layout = { ...layout(), leftSegments: ["model", "path", "model", "git"], rightSegments: ["time", "model", "cost"] };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\t", down, down, " ");
	expect(screen(editor, 50, 15)).toMatch(/› Model[^\n]*Off/);
	keys(editor, " ", down, down, down, " ", " ");
	expect(screen(editor, 100, 28)).toMatch(/› Model[^\n]*Right 2\/3/);
	clean(editor);
	keys(editor, " ", "\x1b[H", " ", backTab, " ", "\t", end);
	expect(screen(editor, 50, 15)).toContain("29/29");
});

test("the map reveals both clipped edges and keeps the selected name visible at 50 columns", () => {
	const current: Layout = { ...layout(), leftSegments: ["model", "path", "status", "cache_read"], rightSegments: ["session_name", "context_pct"] };
	const editor = new Editor(current, [], "ru", false);
	keys(editor, "\t", down, down);
	expect(screen(editor, 50, 15)).toMatch(/… ?\[Статусы расширений\] ?…/);
});

test("the inspector keeps the tail of a disabled path at the two-column breakpoint", () => {
	const current: Layout = { ...layout(), leftSegments: ["model", "mode"], rightSegments: [] };
	const session = { ...demo, facts: { ...demo.facts, cwd: "/long/very-long-intermediate-directory/subproject/last-folder" } };
	const editor = new Editor(current, [], "en", false, { session });
	keys(editor, "\t", down, down, "e");
	for (const cols of [77, 78, 120]) expect(screen(editor, cols, 15)).toContain("last-folder");
	keys(editor, end);
	for (const cols of [50, 77, 78, 120]) expect(screen(editor, cols, 12)).toContain("› Strip work prefix");
});

test("the visible map follows the selected occurrence even when the full layout overflows", () => {
	const current: Layout = { ...layout(), leftSegments: ["model", "path", "git", "model", "session_name"], rightSegments: ["token_in", "cache_read", "cost"] };
	const editor = new Editor(current, [], "ru", false);
	keys(editor, "\t", down, down, down);
	expect(screen(editor, 50, 15)).toContain("[Модель]");
	keys(editor, right, "у");
	const panel = screen(editor, 50, 15);
	expect(panel).toContain("Общие для всех копий");
	expect(panel).toContain("[Модель]");
	keys(editor, right, "\r");
	const result = apply(editor).layout;
	expect(result.segmentOptions.model).toEqual({ display: "id" });
	expect(result.leftSegments).toEqual(["model", "path", "git", "session_name"]);
	expect(result.rightSegments).toEqual(["token_in", "cache_read", "cost", "model"]);
});

test("the inspector previews changes immediately; Esc reverts only this edit and never applies or restores", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(dev.layout, [dev], "en", true);
	keys(editor, "\t", "e", right, down, " ", "s", "r", "\t");
	const edited = screen(editor, 100, 28);
	expect(edited).toContain("demo/nova-pro-v2");
	expect(edited).not.toContain("Apply globally");
	keys(editor, esc);
	expect(screen(editor, 100, 28)).toContain("Draft · Dev");
	keys(editor, right, "e", end, left, esc);
	const result = apply(editor);
	expect(result.layout).toEqual({ ...layout(), leftSegments: ["path"], rightSegments: ["time", "cost", "model"] });
	expect(result.presets).toEqual([{ name: "Dev", layout: layout() }]);
});

test("an inspector round trip preserves inherited settings and the active name", () => {
	const editor = new Editor(layout(), [{ name: "Dev", layout: layout() }], "en", false);
	keys(editor, "\t", "e", right, left, down, right, left, "\r", "\x1b[13;1:2u");
	clean(editor);
});

test("reverting a single inherited setting across separate edits preserves other fields and Orbit's identity", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, "\x1b[H", " ", "\t", "e", down, " ", "\r", "e", down, " ", down, right, "\r");
	expect(apply(editor).layout.segmentOptions.model).toEqual({ display: "name", maxLength: 8 });
	keys(editor, "e", down, down, left, "\r");
	expect(apply(editor).activePreset).toBe("Orbit");
});

test("off fields can be configured before adding them; read-only fields never capture Enter", () => {
	const current: Layout = { ...layout(), leftSegments: ["cost"], rightSegments: [] };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\t", "e");
	clean(editor);
	keys(editor, down, "e", down, right);
	expect(screen(editor, 50, 15)).toContain("demo/Nova Pro");
	keys(editor, "e");
	expect(apply(editor).layout.leftSegments).toEqual(["cost"]);
	keys(editor, right);
	expect(apply(editor).layout.rightSegments).toEqual(["model"]);
	expect(screen(editor, 100, 28)).toContain("demo/Nova Pro");
});

test("the same selection survives demo, refresh, locale and size changes while editing", () => {
	const snapshot = (name: string) => ({ ...demo, facts: { ...demo.facts, model: { ...demo.facts.model!, name } } });
	const editor = new Editor(layout(), [], "ru", true, { session: snapshot("Private"), refresh: () => snapshot("Changed") });
	keys(editor, "\t", "У", down, right, "м");
	const sample = screen(editor, 50, 15);
	expect(sample).not.toContain("Private");
	expect(sample).toContain("› Провайдер");
	keys(editor, "д", "v", "\x1b[15~");
	const refreshed = screen(editor, 106, 28);
	expect(refreshed).toContain("demo/Changed");
	expect(refreshed).toContain("› Provider");
	keys(editor, "\r");
	expect(apply(editor).layout.segmentOptions.model).toEqual({ showProvider: true });
});

test("style cycling preserves unrelated options and does not normalize custom widths on entry", () => {
	const current = layout();
	current.separator = "none";
	current.contextLine = "off";
	current.segmentOptions = { model: { display: "id", maxLength: 101 }, path: { abbreviate: false } };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\x1b[9;2u", right, down, " ", backTab, "e", end, left, "\x1b[A", " ", "\x1b[H", down, right, "\r");
	const result = apply(editor).layout;
	expect(result.separator).toBe("block");
	expect(result.contextLine).toBe("embedded");
	expect(result.compactThinkingLevel).toBe(!current.compactThinkingLevel);
	expect(result.segmentOptions.model).toEqual({ display: "id", maxLength: 101, showThinkingLevel: false, showProvider: true });
	expect(result.segmentOptions.path).toEqual({ abbreviate: false });
	expect(current.segmentOptions.model).toEqual({ display: "id", maxLength: 101 });
});

test("model width wraps through unlimited and path width starts at 40 without touching other fields", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, "\t", "e", down, down, left, right, right, "\r", down, "e", left, "\r");
	const options = apply(editor).layout.segmentOptions;
	expect(options.model?.maxLength).toBe(8);
	expect(options.path?.maxLength).toBe(39);
});

test("editing imported widths never jumps across the range or writes a nonpositive limit", () => {
	for (const [before, key, after] of [[101, left, 100], [81, left, 80], [7, right, 8], [1, left, 1]] as const) {
		const current = layout();
		current.segmentOptions = { model: { maxLength: before }, path: { maxLength: before } };
		const editor = new Editor(current, [], "en", false);
		keys(editor, "\t", "e", down, down, key, "\r", down, "e", key, "\r");
		if (before === after) expect(editor.input("\r")).toEqual({ type: "cancel" });
		else expect(apply(editor).layout.segmentOptions).toEqual({ model: { maxLength: after }, path: { maxLength: after } });
	}
});

test("Git, clock, profile and quota changes are bound to their own segments and survive staging", () => {
	const current: Layout = { ...layout(), leftSegments: ["git", "time", "pi", "usage"], rightSegments: [] };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\t", "e", " ", down, " ", down, " ", down, " ", "\r", down, "e", right, down, right, "\r",
		down, "e", " ", "\r", down, "e", " ", "\r", "s", ..."New", "\r");
	const result = apply(editor);
	expect(result.presets[0]?.layout.segmentOptions).toEqual({
		git: { showBranch: false, showStaged: false, showUnstaged: false, showUntracked: false },
		time: { format: "12h", showSeconds: true }, pi: { showProfile: false }, usage: { showResetCredits: false },
	});
	expect(result.activePreset).toBe("New");
	expect(screen(editor, 110, 30)).toContain("2:32:08pm");
	expect(screen(editor, 110, 30)).not.toContain("feat/demo");
});

test("Russian shortcuts and Kitty presses switch language without handling releases or modifiers twice", () => {
	const editor = new Editor(layout(), [], "ru", true);
	expect(screen(editor, 50, 15)).toContain("Черновик");
	keys(editor, "Д", "\x1b[108;1:3u", "\x1b[114;5u", "\x1b[13;1:3u", "\x1b[27;1:3u");
	const view = screen(editor, 50, 15);
	expect(view).toContain("Draft");
	expect(view).toContain("Preview");
	expect(apply(editor, "\x1b[13;1u").lang).toBe("en");
});

test("Kitty associated text preserves combining accents and ZWJ sequences in preset names", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "\x1b[101;1;101:769u", "\x1b[0;;128105:8205:128187u", "\r");
	expect(apply(editor).presets[0]!.name).toBe("e\u0301\u{1F469}\u200D\u{1F4BB}");
});

test("Kitty associated text never executes its first letter as a shortcut", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "\x1b[108;1;108:769u");
	expect(screen(editor, 50, 15)).toContain("Draft");
});

test("Kitty associated text rejects the entire event if a trailing code point is invalid", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1b[98;1;98:55296u", "\x1b[99;1;99:0u", "\x1b[100;1;100:1114112u", "\r");
	expect(apply(editor).presets[0]!.name).toBe("A");
});

test("Kitty associated text respects the preset name limit in code points", () => {
	const full = `\x1b[0;1;${"66376:".repeat(31)}98u`;
	const exact = new Editor(layout(), [], "en", true);
	keys(exact, "s", full, "\r");
	expect(apply(exact).presets[0]!.name).toBe("𐍈".repeat(31) + "b");

	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", `\x1b[0;1;${"66376:".repeat(1000)}98u`, "A", full, "B", "\r");
	expect(apply(editor).presets[0]!.name).toBe("AB");
});

test("saving snapshots the draft, not the highlighted preset; name entry treats shortcuts as text", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "ru", true);
	keys(editor, end, "ы", "Д", " ", "\x1b[97:65;2u", "𐍈", "\x1b[127;1u", "r", "\r", "\x1b[13;1:2u", backTab, right);
	const result = apply(editor);
	expect(result.lang).toBe("ru");
	expect(result.presets).toEqual([personal(), { name: "Д Ar", layout: layout() }]);
	expect(result.layout.separator).not.toBe(layout().separator);
	expect(saved).toEqual([personal()]);
});

for (const [label, suffix] of [
	["combining accent", "e\u0301"],
	["flag", "\u{1F1E8}\u{1F1E6}"],
	["ZWJ emoji with skin tone", "\u{1F469}\u{1F3FD}\u200D\u{1F4BB}"],
] as const) {
	test(`preset name Backspace removes one complete grapheme: ${label}`, () => {
		const editor = new Editor(layout(), [], "en", true);
		keys(editor, "s", ..."Dev", ...suffix, "\x7f", "\r");
		expect(apply(editor).presets[0]!.name).toBe("Dev");
	});
}

test("preset name Backspace removes a lone ASCII character and leaves empty input editable", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "x", "\x7f", "\x7f", ..."Dev", "\r");
	expect(apply(editor).presets[0]!.name).toBe("Dev");
});

for (const [label, erase] of [
	["raw", "\x17"],
	["Kitty", "\x1b[119;5u"],
	["Kitty press", "\x1b[119;5:1u"],
	["Kitty Num Lock", "\x1b[119;133u"],
	["Kitty Caps Lock", "\x1b[119;69:1u"],
	["Kitty alternate codes and both locks", "\x1b[119:87:119;197u"],
] as const) {
	test(`preset name Ctrl+W removes one word and trailing spaces, keeping the separator and dialog: ${label}`, () => {
		const editor = new Editor(layout(), [], "en", true);
		keys(editor, "s", ..."Dev  ");
		const prefix = screen(editor, 80, 20);
		keys(editor, ..."тест-v2! \u00a0", "\x1b[200~bad\nname\x1b[201~");
		expect(screen(editor, 80, 20)).toContain("printable");
		keys(editor, erase);
		expect(screen(editor, 80, 20)).toBe(prefix);
		keys(editor, ..."New", "\r");
		expect(apply(editor).presets[0]!.name).toBe("Dev  New");
	});
}

test("preset name Ctrl+W preserves a complete separator grapheme and removes a joined word", () => {
	const editor = new Editor(layout(), [], "ru", true);
	keys(editor, "s", ..."Cafe\u0301\u2003\u0301\u{1F469}\u200D\u{1F4BB}x", "\x17", "Я", "\r");
	expect(apply(editor).presets[0]!.name).toBe("Cafe\u0301\u2003\u0301Я");
});

test("preset name Ctrl+W can erase through the first word and leaves empty input editable", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", ..."One Two", "\x17", "\x17", "\x17", ..."Dev", "\r");
	expect(apply(editor).presets[0]!.name).toBe("Dev");
});

test("preset name Ctrl+W requires a primary CSI-u Ctrl press without associated text", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1bO119;5u", "\x1b[119;5~", "\x1b[97:65:119;5u", "\x1b[119;5:0u", "\x1b[119;5:2u", "\x1b[119;5:3u",
		"\x1b[119;3u", "\x1b[119;6u", "\x1b[119;7u", "\x1b[119;13u", "\x1b[119;5;23u", "\x1b[119;5;119:769u", "w", "\x1b[119;1u", "\r");
	expect(apply(editor).presets[0]!.name).toBe("Aww");
});

test("preset name Ctrl+W never runs from pasted or Kitty associated text", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1b[200~\x17\x1b[201~", "B", "\x1b[97;1;23u", "C", "\r");
	expect(apply(editor).presets[0]!.name).toBe("ABC");
});

test("preset name Ctrl+W leaves a cancelled rename and the editor outside name entry unchanged", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "en", true);
	keys(editor, end);
	const before = screen(editor, 80, 20);
	keys(editor, "\x17", "\x1b[119;5u", "n", ..."New", "\x17", esc);
	expect(screen(editor, 80, 20)).toBe(before);
	expect(saved).toEqual([personal()]);
	clean(editor);
});

for (const [label, clear] of [
	["raw", "\x15"],
	["Kitty", "\x1b[117;5u"],
	["Kitty press", "\x1b[117;5:1u"],
	["Kitty Num Lock", "\x1b[117;133u"],
	["Kitty Caps Lock", "\x1b[117;69:1u"],
	["Kitty alternate codes", "\x1b[117:85:117;5u"],
] as const) {
	test(`preset name Ctrl+U clears the input and error without closing the dialog: ${label}`, () => {
		const editor = new Editor(layout(), [], "en", true);
		keys(editor, "s");
		const empty = screen(editor, 80, 20);
		keys(editor, ..."Old", "\x1b[200~bad\nname\x1b[201~");
		expect(screen(editor, 80, 20)).toContain("printable");
		keys(editor, clear);
		expect(screen(editor, 80, 20)).toBe(empty);
		keys(editor, ..."New", "\r");
		expect(apply(editor).presets).toEqual([{ name: "New", layout: layout() }]);
	});
}

test("preset name Ctrl+U ignores releases, repeats and other modifiers, and keeps ordinary u as text", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1b[117;5:3u", "\x1b[117;5:2u", "\x1b[117;3u", "\x1b[117;6u", "u", "\x1b[117;1u", "\r");
	expect(apply(editor).presets[0]!.name).toBe("Auu");
});

test("preset name Ctrl+U requires CSI-u, primary code 117 and a press without associated text", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1bO117;5u", "\x1b[117;5~", "\x1b[97:65:117;5u", "\x1b[117;5:0u", "\x1b[117;5;21u", "\x1b[117;5;117:769u", "\r");
	expect(apply(editor).presets[0]!.name).toBe("A");
});

test("preset name Ctrl+U never runs from pasted or Kitty associated text", () => {
	const editor = new Editor(layout(), [], "en", true);
	keys(editor, "s", "A", "\x1b[200~\x15\x1b[201~", "B", "\x1b[97;1;21u", "C", "\r");
	expect(apply(editor).presets[0]!.name).toBe("ABC");
});

test("preset name Ctrl+U leaves a cancelled rename and the editor outside name entry unchanged", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "en", true);
	keys(editor, end);
	const before = screen(editor, 80, 20);
	keys(editor, "\x15", "\x1b[117;5u", "n", ..."New", "\x15", esc);
	expect(screen(editor, 80, 20)).toBe(before);
	expect(saved).toEqual([personal()]);
	clean(editor);
});

test("a case-insensitive overwrite needs a separate confirmation; Enter cannot leak through", () => {
	const saved = [personal()];
	const cancel = new Editor(layout(), saved, "en", true);
	keys(cancel, "s", ..."MY NIGHT", "\r", "\r", esc);
	clean(cancel);
	const editor = new Editor(layout(), saved, "en", true);
	keys(editor, "s", ..."my night", "\r");
	expect(screen(editor, 50, 15)).toContain("My night");
	keys(editor, " ");
	expect(apply(editor).presets).toEqual([{ name: "My night", layout: layout() }]);
	expect(saved).toEqual([personal()]);
});

test("deleting requires a personal selection and explicit confirmation; cancel keeps both library and layout", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "ru", true);
	keys(editor, "d", end, "в", esc);
	clean(editor);
	const remove = new Editor(layout(), saved, "ru", true);
	keys(remove, end, "\x1b[3~", " ");
	expect(apply(remove).presets).toEqual([]);
	const cancel = new Editor(layout(), saved, "en", true);
	keys(cancel, end, "d", " ", "l", "\t", " ");
	keys(cancel, "\x1b[27u", end);
	expect(cancel.input("\r")).toEqual({ type: "cancel" });
	expect(saved).toEqual([personal()]);
});

test("blank, reserved, oversized and control-bearing names never save a valid prefix", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, "s", "\r", esc, "s", ...builtins[0]!.name.toUpperCase(), "\r", esc);
	keys(editor, "s", ..."界".repeat(33), "\r", esc);
	keys(editor, "s", "x", "\x1b[200~bad\nname\x1b[201~", "\r", esc);
	clean(editor);
});

test("a full library allows overwriting an existing preset, not appending another", () => {
	const saved = Array.from({ length: 100 }, (_, i) => ({ name: `Local ${i}`, layout: layout() }));
	const editor = new Editor(layout(), saved, "en", false);
	keys(editor, "s", ..."One more", "\r", esc, "\t", right, "s", ..."Local 0", "\r", " ");
	const result = apply(editor);
	expect(result.presets).toHaveLength(100);
	expect(result.presets[0]!.layout.rightSegments).toEqual(["time", "cost", "model"]);
	expect(saved[0]!.layout).toEqual(layout());
});

test("renaming an active alias preserves the draft, its identity and the unmodified source", () => {
	const saved = [personal(), { name: "Dev", layout: layout() }, { name: "Duplicate", layout: layout() }];
	const editor = new Editor(layout(), saved, "ru", true, { activePreset: "Dev" });
	keys(editor, "ь", end, "\x1b[A", "\r", ..."Работа", "\r");
	expect(screen(editor, 50, 15)).toMatch(/› Работа[^\n]*Активен/);
	expect(apply(editor).activePreset).toBe("Работа");
	keys(editor, "я");
	clean(editor);
	keys(editor, "н", "т", ..."РАБОТА", "\r");
	expect(apply(editor).activePreset).toBe("РАБОТА");
	keys(editor, "n", ..."my NIGHT", "\r");
	expect(screen(editor, 50, 15)).toContain("занято");
	keys(editor, esc);
	expect(apply(editor).presets.map(p => p.name)).toEqual(["My night", "РАБОТА", "Duplicate"]);
	expect(saved[1]!.name).toBe("Dev");
});

test("copy uses the selected preset, never silently overwrites or applies it, and undo retains the previous selection", () => {
	const editor = new Editor(layout(), [personal()], "en", false);
	keys(editor, end, "c", ..."MY NIGHT", "\r");
	expect(screen(editor, 50, 15)).toContain("in use");
	keys(editor, esc, "m", "\r", ..."Copy", "\r");
	expect(apply(editor).presets[1]).toEqual({ name: "Copy", layout: personal().layout });
	expect(apply(editor).layout).toEqual(layout());
	keys(editor, "z");
	clean(editor);
	expect(screen(editor, 50, 15)).toContain("› My night");
	keys(editor, "y", " ", "\t", right);
	expect(apply(editor).presets[1]!.layout).toEqual(personal().layout);
	keys(editor, backTab, "\x1b[H", "c", ..."From Orbit", "\r");
	expect(apply(editor).presets[2]).toEqual({ name: "From Orbit", layout: builtins[0]!.layout });
});

test("undo groups inspector edits, remembers hidden occurrences and drops redo only after a real edit", () => {
	const row: Layout = { ...layout(), leftSegments: ["model", "git", "model"] };
	const editor = new Editor(row, [], "en", false);
	keys(editor, "\t", down, down, " ", "e", right, down, right, "\r", "z");
	expect(apply(editor).layout.segmentOptions).toEqual({});
	expect(screen(editor, 50, 15)).toMatch(/› Model[^\n]*Off/);
	keys(editor, "z");
	clean(editor);
	keys(editor, "y", "e", right, esc, "y");
	expect(apply(editor).layout.segmentOptions.model).toEqual({ display: "id", showProvider: true });
	keys(editor, "z", " ", "y");
	clean(editor);
	keys(editor, "\t", end, " ", "z");
	clean(editor);
	keys(editor, "y");
	expect(apply(editor).showZeros).toBe(true);
});

test("undo and redo cover overwrites and deletions without changing the open profile", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "en", true);
	keys(editor, "s", ..."My night", "\r", " ", "d", " ", "z");
	expect(apply(editor).presets[0]!.layout).toEqual(layout());
	keys(editor, "z");
	clean(editor);
	keys(editor, "y", "y");
	expect(apply(editor).presets).toEqual([]);
	keys(editor, esc, end);
	expect(editor.input("\r")).toEqual({ type: "cancel" });
	expect(saved).toEqual([personal()]);
});

test("a selected layout crosses profiles only on explicit export and import, without replacing an alias", () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-transfer-"));
	try {
		const exchange = presetExchange(dir);
		const editor = new Editor(layout(), [personal()], "en", false, { exchange });
		keys(editor, "i");
		expect(screen(editor, 50, 12)).toContain("statusline-presets");
		keys(editor, esc, end, "x", esc);
		expect(exchange.list()).toEqual([]);
		keys(editor, "m", down, "\r", " ");
		const file = exchange.list()[0]!;
		expect(exchange.read(file)).toEqual(personal());
		expect(screen(editor, 100, 28)).toContain(file);
		keys(editor, esc, "i", "\r", "\r");
		expect(screen(editor, 50, 15)).toContain("in use");
		keys(editor, ..."Transferred", "\r");
		expect(apply(editor).presets[1]).toEqual({ name: "Transferred", layout: personal().layout });
		expect(apply(editor).layout).toEqual(layout());
		keys(editor, "z");
		clean(editor);
		writeFileSync(join(dir, "statusline-presets", file), "{broken");
		keys(editor, "i", "\r");
		expect(screen(editor, 50, 12)).toMatch(/JSON/i);
		const compact = screen(editor, 24, 3);
		expect(compact).toContain(file);
		expect(compact).toContain("JSON");
		expect(compact).toContain("Enter");
		keys(editor, esc);
		clean(editor);
	} finally { rmSync(dir, { recursive: true }); }
});

test("finding a personal preset moves only the cursor; subsequent rename targets the original library index", () => {
	const saved = [personal(), { name: "Day shift", layout: layout() }, { name: "Night shift", layout: baseLayout() }];
	const editor = new Editor(baseLayout(), saved, "en", true);
	keys(editor, "f", ..."SHIFT");
	const results = screen(editor, 52, 10);
	expect(results).toContain("1/2");
	expect(results).toContain("Day shift");
	expect(results).not.toContain("My night");
	keys(editor, down, "\r");
	expect(screen(editor, 60, 16)).toContain("› Night shift");
	clean(editor);
	keys(editor, "n", ..."Late", "\r");
	const result = apply(editor);
	expect(result.presets.map(p => p.name)).toEqual(["My night", "Day shift", "Late"]);
	expect(result.layout).toEqual(baseLayout());
	keys(editor, "z");
	clean(editor);
});

test("search owns shortcuts, handles empty results and restores the cursor on Escape", () => {
	const editor = new Editor(layout(), [personal()], "ru", true);
	keys(editor, end, "а", ..."vzp ad", "\r", " ", down, "\t");
	expect(screen(editor, 40, 7)).toContain("Нет совпадений");
	keys(editor, "\x15", ..."forGE", esc);
	expect(screen(editor, 70, 18)).toContain("› My night");
	keys(editor, "/", ..."FOR", "\r");
	expect(screen(editor, 70, 18)).toContain("› Forge");
	clean(editor);
	keys(editor, " ");
	expect(apply(editor).activePreset).toBe("Forge");
});

test("search handles 100 presets, Cyrillic paste, word and grapheme deletion, and small screens", () => {
	const saved = Array.from({ length: 100 }, (_, i) => ({ name: `Смена ${i}`, layout: layout() }));
	const editor = new Editor(baseLayout(), saved, "en", true);
	keys(editor, "F", "\x1b[200~смЕНА 9e\u0301\x1b[201~", "\x7f");
	for (const [cols, rows] of [[24, 4], [40, 9], [120, 25]] as const) {
		const view = screen(editor, cols, rows);
		expect(view).toContain("1/11");
		expect(view).toContain("› Смена 9");
	}
	keys(editor, "\x17", end);
	expect(screen(editor, 44, 9)).toContain("100/100");
	keys(editor, "\x1b[5~");
	expect(screen(editor, 44, 9)).not.toContain("100/100");
	keys(editor, end, "\r");
	expect(screen(editor, 54, 15)).toContain("› Смена 99");
	keys(editor, " ");
	expect(apply(editor).activePreset).toBe("Смена 99");
});

test("an oversized Kitty text event cannot confirm the previous match until the query is edited", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, "f", ..."Forge", `\x1b[0;1;${"97:".repeat(32)}98u`, "\r");
	expect(screen(editor, 48, 9)).toContain("printable");
	keys(editor, "\x15", ..."Relay", "\r");
	expect(screen(editor, 60, 20)).toContain("› Relay");
	clean(editor);
});

test("unsafe paste cannot leak terminal sequences or confirm a stale search match", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, down, "/", ..."Forge", "\x1b[200~\x1b]0;title\x07\x1b[201~", "\r");
	expect(screen(editor, 48, 9)).not.toContain("title");
	keys(editor, esc);
	expect(screen(editor, 60, 20)).toContain("› Focus");
	clean(editor);
});

test("the reason a long name cannot be accepted stays visible on short screens", () => {
	const name = "界".repeat(32);
	const editor = new Editor(layout(), [{ name, layout: layout() }], "en", true);
	keys(editor, "c", ...name, "\r");
	for (const [columns, rows] of [[34, 7], [50, 12], [100, 28]] as const) {
		const view = screen(editor, columns, rows);
		expect(view).toContain("Name in use");
		expect(view).toContain("Esc");
	}
	keys(editor, esc);
	clean(editor);
});

test("a copy of an active preset keeps its existing name until explicitly loaded, including after a rename at capacity", () => {
	const saved = Array.from({ length: 99 }, (_, i) => ({ name: `Local ${i}`, layout: layout() }));
	const editor = new Editor(layout(), saved, "en", true, { activePreset: "Local 3" });
	keys(editor, "c", ..."Clone", "\r", "n", ..."Spare", "\r");
	expect(apply(editor).activePreset).toBe("Local 3");
	keys(editor, "c", ..."One more", "\r");
	expect(screen(editor, 50, 12)).toContain("100");
	keys(editor, esc, " ");
	expect(apply(editor).activePreset).toBe("Spare");
	keys(editor, "z");
	expect(apply(editor).activePreset).toBe("Local 3");
});

test("ambiguous legacy names require a rename before any overwrite is offered", () => {
	const saved = [{ name: "Dev", layout: personal().layout }, { name: "Dev", layout: layout() }];
	const editor = new Editor(layout(), saved, "en", true, { activePreset: "Dev" });
	keys(editor, "s", ..."DEV", "\r");
	expect(screen(editor, 50, 15)).toContain("duplicate");
	keys(editor, esc);
	clean(editor);
	keys(editor, "n", ..."New Dev", "\r");
	expect(apply(editor).activePreset).toBe("New Dev");
	expect(apply(editor).presets[0]).toEqual(saved[0]);
	keys(editor, "s", ..."DEV", "\r");
	expect(screen(editor, 50, 15)).toContain("Replace preset?");
	keys(editor, esc);
	expect(saved[1]!.name).toBe("Dev");
});

test("confirming an unchanged save keeps redo, while saving to an equivalent alias changes identity", () => {
	const saved = ["Dev", "Night"].map(name => ({ name, layout: layout() }));
	const editor = new Editor(layout(), saved, "en", true, { activePreset: "Dev" });
	keys(editor, "c", ..."Copy", "\r", "z", "s", ..."Dev", "\r", " ", "y");
	expect(apply(editor).presets.map(p => p.name)).toEqual(["Dev", "Night", "Copy"]);
	keys(editor, "s", ..."Night", "\r", " ");
	expect(apply(editor).activePreset).toBe("Night");
	keys(editor, "z");
	expect(apply(editor).activePreset).toBe("Dev");
});

test("history keeps 64 actual changes, not key presses, and cancelled edits do not invalidate redo", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, backTab, ...Array(65).fill(right), ...Array(65).fill("z"));
	expect(apply(editor).layout.separator).toBe("pipe");
	keys(editor, down, "s", esc, "y");
	expect(apply(editor).layout.separator).toBe("slash");
	// Redo restores the separator cursor. Change a different field to fork the history.
	keys(editor, down, " ", "y");
	expect(apply(editor).layout).toEqual({ ...layout(), separator: "slash", contextLine: "percentage" });
});

test("restore is gated and never carries staged library or language changes", () => {
	const unavailable = new Editor(layout(), [], "en", false);
	keys(unavailable, "R");
	expect(unavailable.input(esc)).toEqual({ type: "cancel" });
	const available = new Editor(layout(), [], "en", true);
	keys(available, "s", ..."Dev", "\r", "l", "к", "\r");
	expect(screen(available, 50, 12)).toContain("Вернуть исходную строку?");
	keys(available, esc);
	expect(apply(available).activePreset).toBe("Dev");
	keys(available, "z");
	expect(apply(available).presets).toEqual([]);
	keys(available, "y", "r");
	expect(available.input(" ")).toEqual({ type: "restore", lang: "ru" });
});

test("moving between equal neighbours does not consume redo", () => {
	const editor = new Editor({ ...layout(), leftSegments: ["model", "model"], rightSegments: [] }, [], "en", false);
	keys(editor, "\t", right, "z", "+");
	expect(screen(editor, 50, 12)).toMatch(/› Model[^\n]*Left 2\/2/);
	keys(editor, "y");
	expect(apply(editor).layout.rightSegments).toEqual(["model"]);
});

test("a low rule composer leaves room for focus, load and apply in both locales", () => {
	for (const lang of ["ru", "en"] as const) {
		const editor = new Editor(layout(), [], lang, true, { session: { ...demo, shape: "rule" } });
		keys(editor, "v", "\x1b[H", down, " ", "\x1b[A");
		for (const rows of [9, 10, 11, 12, 13, 15]) {
			const view = screen(editor, 50, rows);
			for (const text of ["› Orbit", "Space", "Enter", "Esc"]) expect(view).toContain(text);
		}
	}
});

test("comparison always uses the opening layout, not the selection or a newly saved source", () => {
	const before = layout();
	const editor = new Editor(before, [personal()], "ru", true);
	keys(editor, end, " ", "s", ..."Dev", "\r", "\x1b[H", "и", "r", " ");
	const view = screen(editor, 120, 25);
	expect(view).toContain("До");
	expect(view).toContain("После");
	expect(view).toContain(plain(preview(before, 120, demo)[0]!).trim());
	expect(view).toContain(plain(preview(personal().layout, 120, demo)[0]!).trim());
	keys(editor, right, "l");
	expect(screen(editor, 120, 25)).toContain("30 / 120");
	expect(screen(editor, 50, 12)).toContain("Before");
	keys(editor, "\r");
	expect(apply(editor).activePreset).toBe("Dev");
	keys(editor, "z");
	expect(apply(editor).activePreset).toBe("My night");
});

test("width overview counts individual drops, not non-width reasons, and opens the selected comparison without applying", () => {
	const opening: Layout = { ...layout(), leftSegments: ["cost", "session_name"], rightSegments: [], separator: "pipe" };
	const dense: Layout = { ...opening, leftSegments: [...Array<"cost">(8).fill("cost"), "session_name"] };
	const editor = new Editor(opening, [{ name: "Dense", layout: dense }], "en", true);
	keys(editor, end, " ", "\x1b[H", "b");
	expect(screen(editor, 45, 12)).toContain("Tab Widths");
	keys(editor, "\t");
	const table = screen(editor, 45, 12);
	expect(table).toMatch(/Before\s*→\s*After/);
	expect(table).toMatch(/No space\s+Clipped/);
	expect(table).toMatch(/›\s*45\s+0 → 3\s+0 → 0\s+Cost #6/);
	expect(table).toMatch(/\s30\s+0 → 5\s+0 → 0/);
	expect(table).toMatch(/~50\s+0 → 2\s+0 → 0/);
	for (const cells of [80, 120, 160]) expect(table).toMatch(new RegExp(`~${cells}\\s+0 → 0\\s+0 → 0`));
	expect(table).not.toContain("Session title");
	keys(editor, down, "r", " ", "\r");
	const narrow = screen(editor, 45, 14);
	expect(narrow).toContain("30 / 45");
	expect(narrow).toContain("No space: Cost #4");
	expect(narrow).toContain("$0.84");
	keys(editor, "\t", down, "\r");
	const wider = screen(editor, 45, 14);
	expect(wider).toContain("50 / 45");
	expect(wider).toContain("Estimate only");
	expect(wider).not.toContain("$0.84");
	keys(editor, "\t", "l");
	const ru = screen(editor, 50, 10);
	expect(ru).toMatch(/Не влезли\s+Обрезано/);
	expect(ru).toMatch(/›\s*50\s+0 → 2\s+0 → 0\s+Стоимость #7/);
	expect(ru.match(/50\s+0 → 2/g)).toHaveLength(1);
	keys(editor, esc, "l");
	expect(apply(editor).activePreset).toBe("Dense");
	keys(editor, "z");
	clean(editor);
	keys(editor, "y");
	expect(apply(editor).layout).toEqual(dense);
});

test("repair undo restores the loss and width in comparison without applying the draft", () => {
	const opening: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const original = structuredClone(opening);
	const editor = new Editor(opening, [], "en", false);
	keys(editor, "b");
	screen(editor, 100, 18);
	keys(editor, right);
	const before = screen(editor, 100, 18);
	expect(before).toMatch(/1\/5.*E Segments.*Cost #4/);
	keys(editor, "e", " ", "b");
	const fixed = screen(editor, 100, 18);
	expect(fixed).toContain("30 / 100");
	expect(fixed).toMatch(/1\/4.*E Segments/);
	keys(editor, "\t");
	expect(screen(editor, 100, 12)).toMatch(/›\s*30\s+5 → 4/);
	keys(editor, "\r", "z");
	expect(screen(editor, 100, 18)).toBe(before);
	expect(fixed).toContain("Z Undo");
	keys(editor, "\t");
	expect(screen(editor, 100, 12)).toMatch(/›\s*30\s+5 → 5/);
	keys(editor, esc);
	expect(editor.input(esc)).toEqual({ type: "cancel" });
	expect(opening).toEqual(original);
});

function repeatedLoad() {
	const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const editor = new Editor(layout(), [personal(), { name: "Dense", layout: dense }], "en", false);
	// Load the same Dense object on either side of My night.
	keys(editor, end, " ", "\x1b[A", " ", down, " ", "b");
	screen(editor, 100, 14);
	keys(editor, right);
	expect(screen(editor, 100, 14)).toMatch(/1\/5.*E Segments.*Cost #4/);
	keys(editor, "e");
	return editor;
}

test("repair after repeated loads cannot undo an older load after E Z B", () => {
	const editor = repeatedLoad();
	keys(editor, "z", "b");
	const view = screen(editor, 100, 14);
	keys(editor, "z", esc);
	expect(apply(editor).activePreset).toBe("My night");
	expect(view).not.toContain("Z Undo");
});

test("repair after repeated loads still undoes a real edit after E", () => {
	const editor = repeatedLoad();
	keys(editor, " ", "b");
	expect(screen(editor, 100, 14)).toMatch(/1\/4.*E Segments/);
	keys(editor, "z");
	expect(screen(editor, 100, 14)).toMatch(/1\/5.*E Segments/);
	keys(editor, esc);
	expect(apply(editor).activePreset).toBe("Dense");
});

for (const lang of ["ru", "en"] as const) {
	for (const rows of [5, 4]) {
		test(`narrow repair target hint follows +/- at 20×${rows} (${lang})`, () => {
			const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
			const editor = new Editor(dense, [], lang, false);
			keys(editor, "b", "\t");
			screen(editor, 20, rows);
			keys(editor, down, "\r");
			const hint = () => {
				const view = screen(editor, 20, rows);
				expect(view).toContain("30 / 20");
				return view.split("\n").at(-1);
			};
			const first = hint();
			keys(editor, "+");
			const next = hint();
			keys(editor, "-");
			const previous = hint();
			expect([first, next, previous]).toEqual([
				expect.stringMatching(/1\/5.*#4/),
				expect.stringMatching(/2\/5.*#5/),
				expect.stringMatching(/1\/5.*#4/),
			]);
		});

		test(`narrow repair estimate after Tab Enter at 20×${rows} (${lang})`, () => {
			const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
			const editor = new Editor(dense, [], lang, false);
			keys(editor, "b", "\t");
			screen(editor, 20, rows);
			keys(editor, down, "\r");
			const view = screen(editor, 20, rows);
			expect(view).toContain(lang === "ru" ? "До" : "Before");
			expect(view).toContain(lang === "ru" ? "После" : "After");
			if (rows === 5) expect(view).toContain(lang === "ru" ? "Не влезли:" : "No space:");
			expect(view).toContain("30 / 20");
			expect(view).toContain(lang === "ru" ? "Расчёт" : "Est.");
		});

		test(`compact repair comparison after Tab Enter at ${rows} rows (${lang})`, () => {
			const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
			const editor = new Editor(dense, [], lang, false);
			keys(editor, "b");
			screen(editor, 100, rows);
			keys(editor, right, "\t");
			screen(editor, 100, rows);
			keys(editor, "\r");
			const view = screen(editor, 100, rows);
			if (rows === 5) {
				const loss = lang === "ru" ? "Не влезли: Стоимость #4" : "No space: Cost #4";
				expect(view.split("\n").filter(line => line.includes(loss)).length).toBeGreaterThan(0);
			} else {
				expect(view).toContain(lang === "ru" ? "После · черновик · причин: 1" : "After · draft · reasons: 1");
			}
		});
	}
}

test("repair undo in Russian cannot consume an earlier preset change or follow a stale loss", () => {
	const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const editor = new Editor(layout(), [{ name: "Dense", layout: dense }], "ru", false);
	keys(editor, end, " ", "и");
	expect(screen(editor, 30, 14)).toContain("E/У");
	keys(editor, "у", " ", "и");
	expect(screen(editor, 80, 16)).toContain("Z/Я Отменить");
	keys(editor, "я", "я", "у");
	const restored = screen(editor, 80, 16);
	expect(restored).toContain("30 / 80");
	expect(restored).toMatch(/1\/5.*E\/У.*#4/);
	keys(editor, esc, "я");
	clean(editor);
});

test("leaving a repair comparison and discarding the edit preserves the profile", () => {
	const opening: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const original = structuredClone(opening);
	const editor = new Editor(opening, [], "ru", false);
	keys(editor, "и");
	expect(screen(editor, 30, 14)).toContain("E/У");
	keys(editor, "у", " ", "и");
	expect(screen(editor, 80, 16)).toContain("30 / 80");
	keys(editor, esc, esc, end);
	expect(editor.input("\r")).toEqual({ type: "cancel" });
	expect(opening).toEqual(original);
});

test("comparison jumps to the selected draft loss and rechecks the same width without applying", () => {
	const dense: Layout = { ...layout(), leftSegments: ["session_name", ...Array<"cost">(8).fill("cost")], rightSegments: [], separator: "pipe" };
	const compact: Layout = { ...dense, leftSegments: ["session_name", "cost"] };
	const editor = new Editor(dense, [{ name: "Compact", layout: compact }], "en", false);
	keys(editor, "b", "\t");
	expect(screen(editor, 100, 14)).toMatch(/\s30\s+5 → 5/);
	keys(editor, down, "e", "\r");
	const details = screen(editor, 100, 14);
	expect(details).toContain("30 / 100");
	expect(details).toContain("Band hides: Session title");
	expect(details).toContain("No space: Cost #4");
	keys(editor, "+", "e");
	const selected = screen(editor, 100, 16);
	expect(selected).toMatch(/› Cost\s+Left 6\/9/);
	expect(selected).toContain("B Back to 30");
	expect(details).toMatch(/-\/\+.*1\/5.*E Segments.*Cost #4/);
	keys(editor, "b");
	expect(screen(editor, 100, 14)).toContain("30 / 100");
	keys(editor, "l", "-");
	expect(screen(editor, 100, 14)).toMatch(/-\/\+.*5\/5.*E\/У Состав.*Стоимость #8/);
	keys(editor, "у");
	expect(screen(editor, 100, 16)).toContain("B/И Назад к 30");
	keys(editor, " ", "и", "l");
	const fixed = screen(editor, 45, 14);
	expect(fixed).toContain("30 / 45");
	expect(fixed).not.toContain("No display changes");
	keys(editor, backTab);
	expect(screen(editor, 45, 12)).toMatch(/›\s*30\s+5 → 4/);
	keys(editor, "\r", "\r", "z");
	clean(editor);

	// A loss only in the opening layout and a band-hidden title are not draft width losses.
	keys(editor, backTab, end, " ", "b");
	const fits = screen(editor, 45, 14);
	expect(fits).toContain("Before No space");
	expect(fits).toContain("Band hides");
	expect(fits).not.toContain("E Segments");
	keys(editor, "+", "e", esc);
	expect(apply(editor).activePreset).toBe("Compact");

	const clocks = new Editor({ ...dense, leftSegments: [], rightSegments: Array<"time">(12).fill("time") }, [], "en", false);
	keys(clocks, "b");
	expect(screen(clocks, 45, 14)).toContain("No space: Clock");
	keys(clocks, "e", "e", right, "b");
	expect(screen(clocks, 45, 14)).not.toContain("E Segments");
	keys(clocks, "e", esc);
	expect(screen(clocks, 45, 14)).toContain("› Time format");
	keys(clocks, "\r", "b");
	const edited = screen(clocks, 100, 18);
	expect(edited).toContain("45 / 100");
	expect(edited).toContain("Clock · Time format");
	keys(clocks, esc, "z");
	clean(clocks);

	const session: SessionView = { ...demo, shape: "rule", facts: { ...demo.facts, sessionName: "X".repeat(28) } };
	const title = new Editor({ ...layout(), leftSegments: [], rightSegments: ["session_name"] }, [], "en", false, { session });
	keys(title, "b");
	expect(screen(title, 30, 14)).toMatch(/E Segments\s+Session title/);
	keys(title, "e");
	expect(screen(title, 45, 14)).toMatch(/› Session title\s+Right 1\/1/);
	keys(title, "b");
	expect(screen(title, 45, 14)).toContain("30 / 45");
	session.facts = { ...session.facts, sessionName: "Short" };
	expect(screen(title, 45, 14)).not.toContain("E Segments");
	keys(title, "e", esc);
	clean(title);
});

test("comparison ignores the old jump after resizing in the width overview before details redraw", () => {
	const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const editor = new Editor(dense, [], "en", false);
	keys(editor, "b");
	expect(screen(editor, 45, 14)).toMatch(/E Segments.*Cost #6/);
	keys(editor, "\t");
	expect(screen(editor, 80, 14)).toMatch(/›\s*80\s+0 → 0\s+0 → 0/);
	keys(editor, "\r", "e");
	const details = screen(editor, 80, 14);
	expect(details).toContain("80 / 80");
	expect(details).not.toContain("E Segments");
});

test("comparison ignores stale draft loss targets before the next render", () => {
	const current: Layout = { ...layout(), leftSegments: [], rightSegments: ["session_name"] };
	for (const change of ["\x1b[15~", "v", "checkout"]) {
		const session: SessionView = { ...demo, shape: "rule", facts: { ...demo.facts, sessionName: "X".repeat(28) } };
		const short = { ...session.facts, sessionName: "Short" };
		const editor = new Editor(current, [], "en", false, { session, refresh: () => ({ ...session, facts: short }) });
		keys(editor, "b");
		expect(screen(editor, 30, 14)).toContain("E Segments");
		if (change === "checkout") session.facts = short;
		else keys(editor, change);
		keys(editor, "e");
		const updated = screen(editor, 30, 14);
		expect(updated).toContain("30 / 30");
		expect(updated).not.toContain("E Segments");
		keys(editor, esc);
		clean(editor);
	}
});

test("comparison distinguishes draft loss copies at 20 columns in Russian", () => {
	const dense: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const editor = new Editor(dense, [], "ru", false);
	keys(editor, "и");
	expect(screen(editor, 20, 12)).toContain("20 / 20");
	keys(editor, right);
	expect(screen(editor, 20, 12)).toMatch(/-\/\+.*1\/5.*E\/У.*#4/);
	keys(editor, "+");
	expect(screen(editor, 20, 12)).toMatch(/-\/\+.*2\/5.*E\/У.*#5/);
	keys(editor, "у");
	expect(screen(editor, 45, 12)).toMatch(/› Стоимость\s+Слева 5\/8/);
});

test("a narrower draft can restore space without hiding missing readings or gauge transfers in details", () => {
	const opening: Layout = { ...layout(), leftSegments: Array<"cost">(8).fill("cost"), rightSegments: [], separator: "pipe" };
	const draft: Layout = { ...opening, leftSegments: ["cost", "context_pct", "pr", "token_in"] };
	const session = { ...demo, facts: { ...demo.facts, git: undefined, usage: { ...demo.facts.usage, input: 0 } } };
	const editor = new Editor(opening, [{ name: "Compact", layout: draft }], "en", false, { session });
	keys(editor, end, " ", "b", "\t");
	expect(screen(editor, 30, 10)).toMatch(/›\s*30\s+5 → 0\s+0 → 0/);
	keys(editor, "\r");
	const details = screen(editor, 30, 24);
	expect(details).toContain("Zero: Input tokens");
	expect(details).toContain("Gauge: Context %");
	expect(details).toMatch(/Demo only: Pull\s+request/);
});

test("width overview keeps both two-digit counts visible at 20 columns", () => {
	const opening: Layout = { ...layout(), leftSegments: Array<"cost">(15).fill("cost"), rightSegments: [], separator: "pipe" };
	const dense: Layout = { ...opening, leftSegments: [...opening.leftSegments, "cost"] };
	for (const language of ["ru", "en"] as const) {
		const editor = new Editor(opening, [{ name: "Dense", layout: dense }], language, true);
		keys(editor, end, " ", "\x1b[H", "b", "\t");
		expect(screen(editor, 20, 10)).toMatch(/›\s*20\s+\d{2}→\d{2}\s+0→0/);
		keys(editor, "\x1b[A", "\r");
		const heading = screen(editor, 20, 10).split("\n")[0]!;
		expect(heading).toContain(language === "ru" ? "Расчёт" : "Est.");
		expect(heading).toContain("160 / 20");
	}
});
test("width overview distinguishes clipping, updates both sides on snapshot changes and keeps focus on a short terminal", () => {
	const current: Layout = { ...layout(), leftSegments: [], rightSegments: ["session_name"] };
	const short = { ...demo.facts, sessionName: "Short" };
	const long = { ...demo.facts, sessionName: "X".repeat(28) };
	const session: SessionView = { ...demo, shape: "rule", facts: long };
	const editor = new Editor(current, [], "ru", false, { session, refresh: () => ({ ...session, facts: long }) });
	keys(editor, "и", "\t");
	expect(screen(editor, 30, 10)).toMatch(/›\s*30\s+0 → 0\s+1 → 1/);
	session.facts = short;
	expect(screen(editor, 30, 10)).toMatch(/›\s*30\s+0 → 0\s+0 → 0/);
	keys(editor, "\x1b[15~");
	expect(screen(editor, 30, 10)).toMatch(/›\s*30\s+0 → 0\s+1 → 1/);
	keys(editor, "м");
	const sample = screen(editor, 30, 10);
	expect(sample).toContain("Демо");
	expect(sample).toMatch(/›\s*30\s+0 → 0\s+0 → 0/);
	keys(editor, "\x1b[A");
	expect(screen(editor, 30, 5)).toMatch(/›\s*~160/);
	expect(screen(editor, 20, 5)).toContain("~160");
	keys(editor, "\r");
	expect(screen(editor, 30, 10)).toContain("160 / 30");
	keys(editor, esc);
	clean(editor);
});

test("comparison shares refreshed facts, conceals the live model in demo and returns to the inspector", () => {
	const snapshot = (name: string) => ({ ...demo, facts: { ...demo.facts, model: { ...demo.facts.model!, name } } });
	const editor = new Editor(layout(), [], "en", false, { session: snapshot("Private"), refresh: () => snapshot("Updated") });
	keys(editor, "\t", "e", down, right, "b", "\x1b[15~");
	expect(screen(editor, 110, 18).match(/Updated/g)).toHaveLength(2);
	keys(editor, "v");
	const view = screen(editor, 110, 18);
	expect(view).not.toContain("Updated");
	expect(view).toContain("demo/Nova Pro");
	keys(editor, "\r");
	expect(screen(editor, 50, 12)).toContain("› Provider");
	keys(editor, esc);
	clean(editor);
});

test("an enabled PR explains its absence on both sides of the inspector breakpoint", () => {
	const current: Layout = { ...layout(), leftSegments: ["pr"], rightSegments: [] };
	const session = { ...demo, facts: { ...demo.facts, git: undefined } };
	const editor = new Editor(current, [], "en", false, { session });
	keys(editor, "\t");
	for (const columns of [50, 77, 78, 120]) expect(screen(editor, columns, 15)).toContain("Demo only");
	keys(editor, "l");
	expect(screen(editor, 50, 12)).toContain("Только в демо");
	keys(editor, "v");
	const shown = screen(editor, 50, 12);
	expect(shown).not.toContain("Только в демо");
	expect(shown).toContain("#42");
	expect(apply(editor).layout).toEqual(current);
});

test("the zero row uses the selected theme colour without altering the exported layout or undo history", () => {
	const current: Layout = { ...layout(), leftSegments: ["token_in"], rightSegments: [] };
	const session = { ...demo, facts: { ...demo.facts, usage: { ...demo.facts.usage, input: 0 } } };
	const editor = new Editor(current, [{ name: "Dev", layout: current }], "en", true, { session, activePreset: "Dev" });
	keys(editor, backTab, end, " ", "\x1b[A", right);
	expect(editor.render(100, 25).join("\n")).toContain(session.theme.fg("accent", "in 0"));
	expect(apply(editor).activePreset).toBe("Dev");
	expect(apply(editor).layout).toEqual(current);
	keys(editor, "z");
	expect(apply(editor).zeroColor).toBeUndefined();
	keys(editor, "y");
	const result = apply(editor);
	expect(result.zeroColor).toBe("accent");
	const reopened = new Editor(current, result.presets, "en", true, { ...result, session });
	expect(reopened.render(90, 20).join("\n")).toContain(session.theme.fg("accent", "in 0"));
});

test("a delayed checkout updates both cached bars without losing the selection or changing the draft", () => {
	const current = { ...layout(), leftSegments: ["git"] as Layout["leftSegments"], rightSegments: [] };
	const session: SessionView = { ...demo, facts: { ...demo.facts, git: undefined } };
	const editor = new Editor(current, [], "en", false, { session });
	keys(editor, down, down);
	expect(screen(editor, 120, 25)).toContain("No data");
	session.facts = { ...session.facts, git: { branch: "new-branch", pr: null, status: null } };
	const updated = screen(editor, 120, 25);
	expect(updated).toContain("› Forge");
	expect(updated.match(/new-branch/g)).toHaveLength(2);
	clean(editor);
});

test("switching snapshots and refreshing preserves the draft and never exposes session data in demo", () => {
	const current = { ...layout(), leftSegments: ["model"] as Layout["leftSegments"], rightSegments: [] };
	const snapshot = (name: string) => ({ ...demo, facts: { ...demo.facts, model: { ...demo.facts.model!, name } } });
	const editor = new Editor(current, [], "ru", false, { session: snapshot("Private"), refresh: () => snapshot("Updated") });
	keys(editor, "\t", right);
	expect(screen(editor, 100, 28)).toContain("Private");
	keys(editor, "м");
	const sample = screen(editor, 100, 28);
	expect(sample).toContain("Демо");
	expect(sample).toContain("Nova Pro");
	expect(sample).not.toContain("Private");
	keys(editor, "v", "\x1b[15~", "l");
	const refreshed = screen(editor, 100, 28);
	expect(refreshed).toContain("Snapshot");
	expect(refreshed).toContain("Updated");
	expect(apply(editor).layout.rightSegments).toEqual(["model"]);
});

for (const lang of ["ru", "en"] as const satisfies readonly Lang[]) {
	test(`bounded ${lang} controls, previews and long names at 50×15 and 100×28`, () => {
		const wide = "界".repeat(32);
		for (const [columns, rows] of [[50, 15], [100, 28]] as const) {
			const editor = new Editor(layout(), [{ name: wide, layout: layout() }], lang, true);
			for (const key of [end, "\t", end, "\t", end, "\t"]) {
				keys(editor, key);
				const view = screen(editor, columns, rows);
				expect(view).toContain("Enter");
				expect(view).toContain("Esc");
				expect(view).toContain(lang === "ru" ? "Закрыть" : "Close");
				expect(view).toContain(plain(preview(layout(), columns, demo)[0]!).trim());
			}
			keys(editor, "s", "\x1b[200~" + wide + "\x1b[201~");
			expect(screen(editor, columns, rows)).toContain("Esc");
			keys(editor, "\r");
			expect(screen(editor, columns, rows)).toContain("Space");
		}
	});
}
