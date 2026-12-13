import { expect, test } from "bun:test";
import { baseLayout, clip, width, validName } from "../src/model.ts";
import { initialDraft, applyDraft, readLibrary, saveLibrary, assertLayout, type Snapshot } from "../src/storage.ts";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

function original(): Snapshot {
	return { values: { ...baseLayout(), preset: "minimal" }, assigned: ["preset"] };
}

test("editing a standard OMP preset starts from its visible groups, not hidden custom lists", () => {
	const before = original();
	const draft = initialDraft(before);
	expect(draft.leftSegments).toEqual(["vim", "path", "git"]);
	expect(draft.segmentOptions.path?.maxLength).toBe(30);
	expect(draft.segmentOptions.git?.showUnstaged).toBe(false);
	draft.leftSegments.splice(0, 1);
	const after = applyDraft(before, draft);
	expect(after.values.preset).toBe("custom");
	expect(after.values.leftSegments).toEqual(["path", "git"]);
	expect(after.assigned).not.toContain("transparent");
	expect(before.values.preset).toBe("minimal");
});

test("compact keeps unstaged changes and explicit Git overrides beat the minimal preset", () => {
	const before = original();
	before.values.preset = "compact";
	expect(initialDraft(before).segmentOptions.git?.showUnstaged).toBe(true);
	before.values.preset = "minimal";
	before.values.segmentOptions.git = { showUnstaged: true };
	expect(initialDraft(before).segmentOptions.git?.showUnstaged).toBe(true);
});

test("an explicitly empty side and custom overrides survive reopening", () => {
	const before = original();
	before.values.preset = "custom";
	before.values.rightSegments = [];
	before.values.segmentOptions = { model: { display: "id" } };
	const draft = initialDraft(before);
	expect(draft.rightSegments).toEqual([]);
	draft.segmentOptions.model!.display = "full";
	expect(before.values.segmentOptions.model?.display).toBe("id");
});

test("rejects unsafe names, corrupt presets and unknown segments", () => {
	expect(validName("Поток 2")).toBe(true);
	for (const name of ["", "  ", "x\x1b[2J", "a\nb", "x".repeat(33)]) expect(validName(name)).toBe(false);
	for (const patch of [{ leftSegments: ["fake"] }, { rightSegments: null }, { separator: "bogus" },
		{ segmentOptions: { model: { maxLength: -3 } } }, { transparent: "false" }]) {
		expect(() => assertLayout({ ...baseLayout(), ...patch })).toThrow();
	}
});

test("stale windows cannot replace newer presets; malformed data is never overwritten", () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-test-"));
	try {
		const file = join(dir, "library.json");
		const library = { version: 1 as const, original: original(), lang: "ru" as const, presets: [{ name: "Тест", layout: baseLayout() }] };
		saveLibrary(file, undefined, library);
		expect(readLibrary(file)).toEqual(library);
		expect(() => saveLibrary(file, undefined, { ...library, presets: [] })).toThrow();
		expect(readLibrary(file)?.presets[0].name).toBe("Тест");
		writeFileSync(file, "{broken");
		expect(() => saveLibrary(file, library, library)).toThrow();
		expect(readFileSync(file, "utf8")).toBe("{broken");
	} finally { rmSync(dir, { recursive: true }); }
});

test("v1 profile upgrades keep original and presets and reject unsafe display metadata", () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-test-"));
	try {
		const file = join(dir, "library.json");
		const old = { version: 1 as const, original: original(), lang: "ru" as const, presets: [{ name: "Dev", layout: baseLayout() }] };
		writeFileSync(file, JSON.stringify(old));
		const next = { ...old, activePreset: "Dev", showZeros: true };
		saveLibrary(file, readLibrary(file), next);
		expect(readLibrary(file)).toEqual(next);
		expect(() => saveLibrary(file, next, { ...next, activePreset: "bad\x1b[2J" })).toThrow();
		writeFileSync(file, JSON.stringify({ ...next, showZeros: "false" }));
		expect(() => readLibrary(file)).toThrow();
	} finally { rmSync(dir, { recursive: true }); }
});

test("clipping keeps terminal colors contained and wide graphemes whole", () => {
	const line = clip("\x1b[36m红茶abc\x1b[0m", 4);
	expect(width(line)).toBeLessThanOrEqual(4);
	expect(line).toContain("红");
	expect(line.endsWith("\x1b[0m")).toBe(true);
	expect(clip("a\u0301bcd", 2)).toBe("a\u0301…");
	expect(clip("abc", 0)).toBe("");
});
