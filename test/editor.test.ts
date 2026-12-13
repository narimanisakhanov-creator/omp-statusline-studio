import { expect, test } from "bun:test";
import { Editor } from "../src/editor.ts";
import { baseLayout, segments, width, type Lang, type Layout, type Preset } from "../src/model.ts";
import { builtins } from "../src/presets.ts";
import { preview } from "../src/preview.ts";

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

test("a legacy custom line opens on its matching personal preset, separate from the cursor", () => {
	const dev = { name: "Dev", layout: layout() };
	const editor = new Editor(layout(), [personal(), dev], "ru", true);
	expect(screen(editor, 50, 15)).toMatch(/› Dev[^\n]*Активен/);
	keys(editor, "\x1b[A");
	const moved = screen(editor, 100, 28);
	expect(moved).toContain("› My night");
	expect(moved).toMatch(/ Dev[^\n]*Активен/);
	expect(apply(editor).activePreset).toBe("Dev");
	keys(editor, " ");
	expect(apply(editor).activePreset).toBe("My night");
	expect(screen(editor, 100, 28)).toMatch(/ Dev[^\n]*Активен/);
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
	expect(apply(reopened).activePreset).toBe("Dev");
});

test("stale names and deleted presets never mark a different layout as applied", () => {
	const dev = { name: "Dev", layout: layout() };
	const changed = new Editor({ ...layout(), transparent: true }, [dev], "en", true, { activePreset: "Dev" });
	expect(screen(changed, 100, 28)).not.toContain("Active");
	expect(apply(changed).activePreset).toBeUndefined();
	const editor = new Editor(layout(), [dev], "en", true, { activePreset: "Dev" });
	keys(editor, "d", " ");
	expect(screen(editor, 100, 28)).not.toContain("Active");
	expect(apply(editor).activePreset).toBeUndefined();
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
	const editor = new Editor(layout(), [{ name: "Dev", layout: layout() }], "ru", true);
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
	expect(reopened.input(esc)).toEqual({ type: "cancel" });
});

test("browsing a personal preset shows both samples but Enter still applies the previous draft", () => {
	const current = layout();
	const saved = [personal()];
	const editor = new Editor(current, saved, "en", true);
	keys(editor, end);
	const view = screen(editor, 100, 28);
	expect(view).toContain("Draft");
	expect(view).toContain("Preview");
	expect(view).toContain(plain(preview(current, 98, "en")).trim());
	expect(view).toContain(plain(preview(saved[0]!.layout, 98, "en")).trim());
	const result = apply(editor);
	expect(result.layout).toEqual(current);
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
	expect(view).toContain(plain(preview(edited, 98, "ru")).trim());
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

test("style cycling preserves unrelated options and does not normalize custom widths on entry", () => {
	const current = layout();
	current.separator = "none";
	current.contextLine = "off";
	current.segmentOptions = { model: { display: "id", maxLength: 101 }, path: { abbreviate: false } };
	const editor = new Editor(current, [], "en", false);
	keys(editor, "\x1b[9;2u", right, down, " ", down, left, down, " ", down, right);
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
	keys(editor, backTab, down, down, down, down, down, left, right, right, down, left);
	const options = apply(editor).layout.segmentOptions;
	expect(options.model?.maxLength).toBe(8);
	expect(options.path?.maxLength).toBe(39);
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

test("a case-insensitive overwrite needs a separate confirmation; Enter cannot leak through", () => {
	const saved = [personal()];
	const cancel = new Editor(layout(), saved, "en", true);
	keys(cancel, "s", ..."MY NIGHT", "\r", "\r", esc);
	expect(apply(cancel).presets).toEqual([personal()]);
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
	expect(apply(editor).presets).toEqual([personal()]);
	const remove = new Editor(layout(), saved, "ru", true);
	keys(remove, end, "\x1b[3~", " ");
	expect(apply(remove).presets).toEqual([]);
	const cancel = new Editor(layout(), saved, "en", true);
	keys(cancel, end, "d", " ", "l", "\t", " ");
	expect(cancel.input("\x1b[27u")).toEqual({ type: "cancel" });
	expect(saved).toEqual([personal()]);
});

test("blank, reserved, oversized and control-bearing names never save a valid prefix", () => {
	const editor = new Editor(layout(), [], "en", false);
	keys(editor, "s", "\r", esc, "s", ...builtins[0]!.name.toUpperCase(), "\r", esc);
	keys(editor, "s", ..."界".repeat(33), "\r", esc);
	keys(editor, "s", "x", "\x1b[200~bad\nname\x1b[201~", "\r", esc);
	expect(apply(editor).presets).toEqual([]);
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

test("restore is gated and never carries staged library or language changes", () => {
	const unavailable = new Editor(layout(), [], "en", false);
	keys(unavailable, "R");
	expect(unavailable.input(esc)).toEqual({ type: "cancel" });
	const available = new Editor(layout(), [], "en", true);
	keys(available, "s", "r", "\r", "l");
	expect(available.input("к")).toEqual({ type: "restore" });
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
				expect(view).toContain(lang === "ru" ? "глобально" : "globally");
				expect(view).toContain(plain(preview(layout(), columns - 2, lang)).trim());
			}
			keys(editor, "s", "\x1b[200~" + wide + "\x1b[201~");
			expect(screen(editor, columns, rows)).toContain("Esc");
			keys(editor, "\r");
			expect(screen(editor, columns, rows)).toContain("Space");
		}
	});
}
