import { expect, test } from "bun:test";
import { baseLayout, clip, width, validName } from "../src/model.ts";
import { initialDraft, applyDraft, readLibrary, saveLibrary, prepareRecovery, assertLayout, type Library, type Snapshot } from "../src/storage.ts";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

function original(): Snapshot {
	return { values: { ...baseLayout(), preset: "minimal" }, assigned: ["preset"] };
}

test("saving library edits keeps the native preset, hidden lists and inherited settings", () => {
	const before = original();
	before.values.leftSegments = ["model"];
	const draft = initialDraft(before);
	expect(draft.leftSegments).not.toEqual(before.values.leftSegments);
	expect(applyDraft(before, draft)).toEqual(before);
});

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
	for (const name of ["", "  ", "x\x1b[2J", "a\nb", "bad\ud800", "x".repeat(33)]) expect(validName(name)).toBe(false);
	for (const patch of [{ leftSegments: ["fake"] }, { rightSegments: null }, { separator: "bogus" },
		{ segmentOptions: { model: { maxLength: -3 } } }, { transparent: "false" }]) {
		expect(() => assertLayout({ ...baseLayout(), ...patch })).toThrow();
	}
});

function libraryTest(name: string, run: (file: string, library: Library) => Promise<void>) {
	test(name, async () => {
		const dir = mkdtempSync(join(tmpdir(), "studio-test-"));
		try {
			await run(join(dir, "library.json"), { version: 1, original: original(), lang: "ru", presets: [{ name: "Dev", layout: baseLayout() }] });
		} finally { rmSync(dir, { recursive: true }); }
	});
}

libraryTest("stale windows cannot replace newer presets; malformed data is never overwritten", async (file, library) => {
	await saveLibrary(file, undefined, library);
	await expect(saveLibrary(file, undefined, { ...library, presets: [] })).rejects.toThrow();
	expect(readLibrary(file)?.presets[0].name).toBe("Dev");
	writeFileSync(file, "{broken");
	await expect(saveLibrary(file, library, library)).rejects.toThrow();
	expect(readFileSync(file, "utf8")).toBe("{broken");
	expect(readLibrary(file + ".bak")).toEqual(library);
});

libraryTest("v1 upgrades retain the exact legacy backup and reject unsafe display metadata", async (file, old) => {
	const legacy = JSON.stringify(old);
	writeFileSync(file, legacy);
	const next: Library = { ...old, activePreset: "Dev", showZeros: true, zeroColor: "success" };
	await saveLibrary(file, readLibrary(file), next);
	expect(readLibrary(file)).toEqual(next);
	expect(readFileSync(file + ".bak", "utf8")).toBe(legacy);
	await expect(saveLibrary(file, next, { ...next, activePreset: "bad\x1b[2J" })).rejects.toThrow();
	await expect(saveLibrary(file, next, { ...next, detached: true })).rejects.toThrow();
	for (const invalid of [{ showZeros: "false" }, { zeroColor: "rainbow" }]) {
		writeFileSync(file, JSON.stringify({ ...next, ...invalid }));
		expect(() => readLibrary(file)).toThrow();
	}
});

libraryTest("first save seeds a private backup; unchanged Apply preserves the previous generation", async (file, initial) => {
	const backup = file + ".bak";
	await saveLibrary(file, undefined, initial);
	expect(readLibrary(backup)).toEqual(initial);
	const next = { ...initial, showZeros: true };
	await saveLibrary(file, initial, next);
	for (const path of [file, backup]) {
		if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
		utimesSync(path, 1, 1);
	}
	await expect(saveLibrary(file, next, structuredClone(next), async () => {
		await expect(saveLibrary(file, next, initial)).rejects.toThrow();
		throw new Error("flush failed");
	})).rejects.toThrow("flush failed");
	expect(readLibrary(backup)).toEqual(initial);
	for (const path of [file, backup]) expect(statSync(path).mtimeMs).toBe(1000);
});

libraryTest("invalid previous profile snapshots and zero settings cannot be used for restore or backup", async (file, initial) => {
	const previous = { snapshot: initial.original, showZeros: true, zeroColor: "warning" as const };
	const valid = { ...initial, previous };
	await saveLibrary(file, undefined, valid);
	expect(readLibrary(file)).toEqual(valid);
	const values = { ...initial.original.values, leftSegments: ["unknown"] };
	for (const bad of [null, {}, { ...previous, snapshot: { ...initial.original, values } },
		{ ...previous, snapshot: { ...initial.original, assigned: ["unknown"] } },
		{ ...previous, showZeros: "false" }, { ...previous, zeroColor: "rainbow" }]) {
		writeFileSync(file, JSON.stringify({ ...initial, previous: bad }));
		expect(() => readLibrary(file)).toThrow();
	}
});

libraryTest("first failed flush leaves no phantom library, backup or lock", async (file, initial) => {
	await expect(saveLibrary(file, undefined, initial, async () => {
		expect(readLibrary(file + ".bak")).toEqual(initial);
		throw new Error("flush failed");
	})).rejects.toThrow("flush failed");
	expect(readdirSync(dirname(file))).toEqual([]);
	await saveLibrary(file, undefined, initial);
	expect(readLibrary(file)).toEqual(initial);
});

libraryTest("flush holds the lock for Apply and recovery, then rolls back both generations on failure", async (file, initial) => {
	const current = { ...initial, showZeros: true };
	const next = { ...current, presets: [] };
	await saveLibrary(file, undefined, initial);
	await saveLibrary(file, initial, current);
	await expect(saveLibrary(file, current, next, async () => {
		await Promise.resolve();
		expect(readLibrary(file)).toEqual(next);
		expect(readLibrary(file + ".bak")).toEqual(current);
		await expect(saveLibrary(file, next, initial)).rejects.toThrow();
		const recovery = prepareRecovery(file);
		expect(() => recovery.restore()).toThrow();
		throw new Error("flush failed");
	})).rejects.toThrow("flush failed");
	expect(readLibrary(file)).toEqual(current);
	expect(readLibrary(file + ".bak")).toEqual(initial);
});

libraryTest("an external edit during flush is reported and never overwritten, even on rollback", async (file, initial) => {
	await saveLibrary(file, undefined, initial);
	for (const fail of [false, true]) {
		const external = { ...initial, activePreset: "Dev", showZeros: fail };
		await expect(saveLibrary(file, readLibrary(file), { ...initial, presets: [] }, async () => {
			writeFileSync(file, JSON.stringify(external));
			if (fail) throw new Error("flush failed");
		})).rejects.toThrow();
		expect(readLibrary(file)).toEqual(external);
	}
});

libraryTest("a backup edited during a successful profile write does not revert the committed library", async (file, initial) => {
	await saveLibrary(file, undefined, initial);
	const next = { ...initial, zeroColor: "accent" as const, showZeros: true };
	const external = JSON.stringify({ ...initial, lang: "en" });
	await expect(saveLibrary(file, initial, next, async () => {
		writeFileSync(file + ".bak", external);
	})).rejects.toThrow(/changed/);
	expect(readLibrary(file)).toEqual(next);
	expect(readFileSync(file + ".bak", "utf8")).toBe(external);
});

libraryTest("recovery is read-only until confirmed, and a valid library can be recovered in either direction", async (file, initial) => {
	const next = { ...initial, presets: [] };
	await saveLibrary(file, undefined, initial);
	await saveLibrary(file, initial, next);
	const recovery = prepareRecovery(file);
	expect(recovery.library).toEqual(initial);
	expect(readLibrary(file)).toEqual(next);
	recovery.restore();
	expect(readLibrary(file)).toEqual(initial);
	expect(readLibrary(file + ".bak")).toEqual(next);
	prepareRecovery(file).restore();
	expect(readLibrary(file)).toEqual(next);
	expect(readdirSync(dirname(file)).sort()).toEqual(["library.json", "library.json.bak"]);
});

libraryTest("recovery preserves damaged bytes and rescues a deleted library without resetting the backup", async (file, initial) => {
	await saveLibrary(file, undefined, initial);
	const damaged = Buffer.from([0xff, 0x7b]);
	writeFileSync(file, damaged);
	const recovery = prepareRecovery(file);
	expect(readFileSync(file)).toEqual(damaged);
	recovery.restore();
	const dir = dirname(file);
	const saved = readdirSync(dir).find(name => name.includes(".corrupt"));
	expect(readFileSync(join(dir, saved!))).toEqual(damaged);
	expect(readLibrary(file)).toEqual(initial);
	unlinkSync(file);
	await expect(saveLibrary(file, undefined, { ...initial, presets: [] })).rejects.toThrow();
	expect(readLibrary(file)).toBeUndefined();
	prepareRecovery(file).restore();
	expect(readLibrary(file)).toEqual(initial);
	expect(readLibrary(file + ".bak")).toEqual(initial);
});

libraryTest("invalid UTF-8 inside an otherwise valid preset name never becomes a replacement character", async (file, initial) => {
	const damaged = Buffer.from(JSON.stringify(initial));
	damaged[damaged.indexOf("Dev")] = 0xff;
	writeFileSync(file, damaged);
	expect(() => readLibrary(file)).toThrow();
	await expect(saveLibrary(file, initial, { ...initial, presets: [] })).rejects.toThrow();
	expect(readFileSync(file)).toEqual(damaged);
	writeFileSync(file, JSON.stringify(initial));
	writeFileSync(file + ".bak", damaged);
	expect(() => prepareRecovery(file)).toThrow();
	await expect(saveLibrary(file, initial, { ...initial, presets: [] })).rejects.toThrow();
	expect(readFileSync(file + ".bak")).toEqual(damaged);
});

libraryTest("any content change to either file during confirmation cancels recovery", async (file, initial) => {
	await saveLibrary(file, undefined, initial);
	writeFileSync(file, "{broken");
	let pending = prepareRecovery(file);
	writeFileSync(file, "{other");
	expect(() => pending.restore()).toThrow();
	pending = prepareRecovery(file);
	const changed = JSON.stringify({ ...initial, presets: [] });
	writeFileSync(file + ".bak", changed);
	expect(() => pending.restore()).toThrow();
	expect(readFileSync(file + ".bak", "utf8")).toBe(changed);
	expect(readFileSync(file, "utf8")).toBe("{other");
	unlinkSync(file);
	pending = prepareRecovery(file);
	writeFileSync(file, JSON.stringify(initial));
	expect(() => pending.restore()).toThrow();
	expect(readLibrary(file)).toEqual(initial);
});

libraryTest("broken or newer backups cannot be restored or silently rotated; newer libraries are protected", async (file, initial) => {
	writeFileSync(file, JSON.stringify(initial));
	expect(() => prepareRecovery(file)).toThrow();
	const future = JSON.stringify({ ...initial, version: 2 });
	for (const bad of ["{broken", JSON.stringify({ ...initial, original: null }), future]) {
		writeFileSync(file + ".bak", bad);
		expect(() => prepareRecovery(file)).toThrow();
		await expect(saveLibrary(file, initial, { ...initial, presets: [] })).rejects.toThrow();
		expect(readFileSync(file + ".bak", "utf8")).toBe(bad);
		expect(readLibrary(file)).toEqual(initial);
	}
	writeFileSync(file, future);
	writeFileSync(file + ".bak", JSON.stringify(initial));
	expect(() => prepareRecovery(file)).toThrow();
	expect(readFileSync(file, "utf8")).toBe(future);
});

test("clipping keeps terminal colors contained and wide graphemes whole", () => {
	const line = clip("\x1b[36m红茶abc\x1b[0m", 4);
	expect(width(line)).toBeLessThanOrEqual(4);
	expect(line).toContain("红");
	expect(line.endsWith("\x1b[0m")).toBe(true);
	expect(clip("a\u0301bcd", 2)).toBe("a\u0301…");
	expect(clip("abc", 0)).toBe("");
});
