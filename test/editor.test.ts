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
	expect(view).toContain(plain(preview(current, 100, demo)[0]!).trim());
	expect(view).toContain(plain(preview(saved[0]!.layout, 100, demo)[0]!).trim());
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
	expect(apply(editor).layout).toEqual(current);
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
	expect(apply(editor).activePreset).toBe("Dev");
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
	expect(apply(editor).layout).toEqual(current);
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
		expect(apply(editor).layout.segmentOptions).toEqual({ model: { maxLength: after }, path: { maxLength: after } });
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

test("renaming an active alias preserves the draft, its identity and the unmodified source", () => {
	const saved = [personal(), { name: "Dev", layout: layout() }, { name: "Duplicate", layout: layout() }];
	const editor = new Editor(layout(), saved, "ru", true, { activePreset: "Dev" });
	keys(editor, "ь", end, "\x1b[A", "\r", ..."Работа", "\r");
	expect(screen(editor, 50, 15)).toMatch(/› Работа[^\n]*Активен/);
	expect(apply(editor).activePreset).toBe("Работа");
	keys(editor, "я");
	expect(apply(editor).activePreset).toBe("Dev");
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
	expect(apply(editor).presets).toEqual([personal()]);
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
	expect(apply(editor).layout).toEqual(row);
	keys(editor, "y", "e", right, esc, "y");
	expect(apply(editor).layout.segmentOptions.model).toEqual({ display: "id", showProvider: true });
	keys(editor, "z", " ", "y");
	expect(apply(editor).layout).toEqual(row);
	keys(editor, "\t", end, " ", "z");
	expect(apply(editor).showZeros).toBe(false);
	keys(editor, "y");
	expect(apply(editor).showZeros).toBe(true);
});

test("undo and redo cover overwrites and deletions without changing the open profile", () => {
	const saved = [personal()];
	const editor = new Editor(layout(), saved, "en", true);
	keys(editor, "s", ..."My night", "\r", " ", "d", " ", "z");
	expect(apply(editor).presets[0]!.layout).toEqual(layout());
	keys(editor, "z");
	expect(apply(editor).presets).toEqual(saved);
	keys(editor, "y", "y");
	expect(apply(editor).presets).toEqual([]);
	expect(editor.input(esc)).toEqual({ type: "cancel" });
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
		expect(apply(editor).presets).toEqual([personal()]);
		writeFileSync(join(dir, "statusline-presets", file), "{broken");
		keys(editor, "i", "\r");
		expect(screen(editor, 50, 12)).toContain("Cannot import");
		keys(editor, esc);
		expect(apply(editor).presets).toEqual([personal()]);
	} finally { rmSync(dir, { recursive: true }); }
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
	expect(apply(editor).presets).toEqual([{ name, layout: layout() }]);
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
	expect(apply(editor).presets).toEqual(saved);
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
	keys(editor, end, " ", "s", ..."Dev", "\r", "\x1b[H", "и", "\r", "r", " ");
	const view = screen(editor, 120, 25);
	expect(view).toContain("До");
	expect(view).toContain("После");
	expect(view).toContain(plain(preview(before, 120, demo)[0]!).trim());
	expect(view).toContain(plain(preview(personal().layout, 120, demo)[0]!).trim());
	keys(editor, right, "l");
	expect(screen(editor, 120, 25)).toContain("50 / 120");
	expect(screen(editor, 50, 12)).toContain("Before");
	keys(editor, esc);
	expect(apply(editor).activePreset).toBe("Dev");
	keys(editor, "z");
	expect(apply(editor).activePreset).toBe("My night");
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
	keys(editor, "b");
	expect(screen(editor, 50, 12)).toContain("› Provider");
	keys(editor, esc);
	expect(apply(editor).layout).toEqual(layout());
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
	const editor = new Editor(current, [{ name: "Dev", layout: current }], "en", true, { session });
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
	expect(apply(editor).layout).toEqual(current);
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
				expect(view).toContain(lang === "ru" ? "глобально" : "globally");
				expect(view).toContain(plain(preview(layout(), columns, demo)[0]!).trim());
			}
			keys(editor, "s", "\x1b[200~" + wide + "\x1b[201~");
			expect(screen(editor, columns, rows)).toContain("Esc");
			keys(editor, "\r");
			expect(screen(editor, columns, rows)).toContain("Space");
		}
	});
}
