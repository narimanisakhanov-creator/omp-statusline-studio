import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetExchange } from "../src/exchange.ts";
import { baseLayout, layoutAt, type Layout } from "../src/model.ts";
import { applyDraft, initialDraft, prepareRecovery, readLibrary, saveLibrary, validate, type Library, type Snapshot } from "../src/storage.ts";

const original: Snapshot = { values: { ...baseLayout(), preset: "minimal" }, assigned: ["preset"] };
const wide = baseLayout();
const narrow: Layout = { ...baseLayout(), leftSegments: ["time"], rightSegments: [], segmentOptions: { time: { format: "12h" } } };
const adaptive = { threshold: 40, narrow };
const layout = { ...wide, adaptive };
const legacy: Library = { version: 1, lang: "ru", original, presets: [{ name: "A", layout: wide }, { name: "B", layout: wide }], activePreset: "B" };

function profile(name: string, run: (dir: string, file: string) => Promise<void> | void) {
	test(name, async () => {
		const dir = mkdtempSync(join(tmpdir(), "studio-data-"));
		try { await run(dir, join(dir, "library.json")); }
		finally { rmSync(dir, { recursive: true }); }
	});
}

test("width selects by reference; OMP never receives Studio metadata or loses native provenance", () => {
	expect(layoutAt(layout, 39)).toBe(narrow);
	expect(layoutAt(layout, 40)).toBe(layout);
	expect(layoutAt(wide, 1)).toBe(wide);
	expect(applyDraft(original, { ...initialDraft(original), adaptive })).toBe(original);
	const target = applyDraft(original, layout);
	expect(target.values).toEqual({ ...wide, preset: "custom" });
	expect(target.assigned).not.toContain("adaptive");
	expect(layout.adaptive.narrow).toBe(narrow);
	expect(() => validate({ ...target, values: { ...target.values, adaptive } })).toThrow();
	expect(() => validate({ ...target, assigned: ["adaptive"] })).toThrow();
});

profile("v1 retains the exact alias and backup through an adaptive save and recovery", async (_, file) => {
	const bytes = JSON.stringify(legacy);
	writeFileSync(file, bytes);
	const loaded = readLibrary(file)!;
	const next: Library = { ...loaded, favorites: ["B", "A", "Orbit"], adaptive: { wide, ...adaptive },
		previous: { snapshot: original, showZeros: true, adaptive: { wide, narrow, threshold: 240 } },
		history: Array.from({ length: 10 }, (_, i) => ({ layout: i ? wide : layout, showZeros: !i, zeroColor: "accent" })) };
	await saveLibrary(file, loaded, next);
	expect(readLibrary(file)).toEqual({ ...next, activePreset: "B" });
	expect(readFileSync(file + ".bak", "utf8")).toBe(bytes);
	prepareRecovery(file).restore();
	expect(readFileSync(file, "utf8")).toBe(bytes);
	expect(readLibrary(file + ".bak")).toEqual(next);
});

profile("legacy collisions keep all layouts, reserve later unique names and follow the first exact saved alias", async (_, file) => {
	const names = ["Orbit", "orbit", "Orbit (2)", "Work", "work", "Work", "work (2)", "Ж".repeat(32), "ж".repeat(32)];
	const presets = names.map((name, i) => ({ name, layout: { ...wide, segmentOptions: { path: { maxLength: i + 1 } } } }));
	const bytes = JSON.stringify({ ...legacy, presets, activePreset: "Orbit", favorites: ["Orbit", "orbit", "Work", "work", "Focus"] });
	writeFileSync(file, bytes);
	const loaded = readLibrary(file)!;
	const actual = loaded.presets.map(p => p.name);
	expect(actual).toEqual(["Orbit (3)", "orbit (4)", "Orbit (2)", "Work", "work (3)", "Work (4)", "work (2)", "Ж".repeat(32), "ж".repeat(28) + " (2)"]);
	expect(loaded.presets.map(p => p.layout)).toEqual(presets.map(p => p.layout));
	expect(loaded.activePreset).toBe("Orbit (3)");
	expect(loaded.favorites).toEqual(["Orbit (3)", "orbit (4)", "Work", "work (3)", "Focus"]);
	expect(readFileSync(file, "utf8")).toBe(bytes);
	await saveLibrary(file, loaded, loaded);
	expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(loaded);
	expect(readFileSync(file + ".bak", "utf8")).toBe(bytes);
	expect(prepareRecovery(file).library).toEqual(loaded);
});

profile("a concurrent rename cannot be hidden behind the same normalized v1 names", async (_, file) => {
	const twins = { ...legacy, activePreset: "A", presets: [{ name: "A", layout: wide }, { name: "A", layout: narrow }] };
	writeFileSync(file, JSON.stringify(twins));
	const loaded = readLibrary(file)!;
	const renamed = JSON.stringify({ ...twins, presets: [twins.presets[0], { name: "A (2)", layout: narrow }] });
	writeFileSync(file, renamed);
	await expect(saveLibrary(file, loaded, { ...loaded, lang: "en" })).rejects.toThrow(/changed/);
	expect(readFileSync(file, "utf8")).toBe(renamed);
});

profile("corrupt legacy layouts, adaptive branches, history and favorites cannot enter either generation", async (_, file) => {
	await saveLibrary(file, undefined, legacy);
	const entry = { layout, showZeros: false };
	for (const patch of [
		{ presets: [{ name: "A", layout: original.values }] }, { presets: [{ name: "A", layout: { ...wide, segmentOptions: { git: { showSeconds: true } } } }] },
		{ favorites: ["A", "A"] }, { favorites: ["a"] }, { favorites: [null] }, { favorites: "A" },
		{ history: Array(11).fill(entry) }, { history: [null] }, { history: [{ layout }] }, { history: [{ ...entry, zeroColor: "bad" }] },
		{ history: [{ ...entry, layout: original.values }] }, { history: [{ ...entry, layout: { ...wide, adaptive: { ...adaptive, narrow: layout } } }] },
		{ adaptive }, { adaptive: { ...adaptive, wide: layout } }, { adaptive: { ...adaptive, wide, narrow: original.values } },
		{ previous: { snapshot: original, showZeros: true, adaptive: { wide, narrow, threshold: 241 } } },
	]) {
		const bad = { ...legacy, ...patch } as Library;
		await expect(saveLibrary(file, legacy, bad)).rejects.toThrow();
		writeFileSync(file + ".bak", JSON.stringify(bad));
		expect(() => prepareRecovery(file)).toThrow();
		writeFileSync(file + ".bak", JSON.stringify(legacy));
	}
	expect(readLibrary(file)).toEqual(legacy);
});

profile("only confirmed flushes add history, without rotating the backup a second time", async (_, file) => {
	await saveLibrary(file, undefined, legacy);
	const next = { ...legacy, showZeros: true };
	const confirmed = { ...next, history: [{ layout, showZeros: false }] };
	await saveLibrary(file, legacy, next, async () => {
		expect(readLibrary(file)).toEqual(next);
	}, () => confirmed);
	expect(readLibrary(file)).toEqual(confirmed);
	expect(readLibrary(file + ".bak")).toEqual(legacy);
	await saveLibrary(file, confirmed, next, async () => {}, () => undefined);
	expect(readLibrary(file)).toEqual(next);
	await expect(saveLibrary(file, next, legacy, async () => {}, () => ({ ...legacy, history: Array(11).fill(confirmed.history[0]) }))).rejects.toThrow();
	expect(readLibrary(file)).toEqual(legacy);
	expect(readLibrary(file + ".bak")).toEqual(next);
});

profile("v1 exchange checks both layouts, limits, diagnostics and adaptive envelope in both directions", dir => {
	const files = presetExchange(dir);
	const preset = { name: "Desk", layout };
	const name = files.write({ ...preset });
	const path = join(dir, "statusline-presets", name);
	expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, ...preset });
	expect(files.read(name)).toEqual(preset);
	for (const [bad, issue] of [
		...[39, 240.5, 241, "40"].map(threshold => [{ threshold, narrow }, "layout"] as const),
		[{ ...adaptive, wide }, "layout"], [{ ...adaptive, narrow: layout }, "layout"], [{ ...adaptive, narrow: original.values }, "layout"],
		[{ ...adaptive, narrow: { ...narrow, leftSegments: Array(65).fill("time") } }, "size"],
		[{ ...adaptive, narrow: { ...narrow, segmentOptions: { time: { showProvider: true } } } }, "options"],
	] as const) {
		const source = { name: "Desk", layout: { ...wide, adaptive: bad } as Layout };
		writeFileSync(path, JSON.stringify({ version: 1, ...source }));
		expect(() => files.read(name)).toThrow(`exchange: ${issue}`);
		expect(() => files.write(source)).toThrow(`exchange: ${issue}`);
	}
	expect(files.list()).toEqual([name]);
});
