import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { STATUS_LINE_PRESET_VALUES, STATUS_LINE_SEGMENT_IDS } from "@oh-my-pi/pi-coding-agent/config/status-line-schema";
import { effectiveStatusSettings, segmentView } from "@oh-my-pi/pi-coding-agent/ui/status/segments";
import { baseLayout } from "../src/model.ts";
import { demo } from "../src/preview.ts";
import { segmentLook } from "../src/session-preview.ts";
import { initialDraft } from "../src/storage.ts";

test("the compiled OMP extension loader includes Studio's runtime SDK imports", async () => {
	// The SDK's root wildcard resolves more modules from source than omp.exe bundles.
	// The registry generator lives outside the SDK export map; exercise the installed peer's loader boundary.
	const registry = new URL("../node_modules/@oh-my-pi/pi-coding-agent/scripts/legacy-pi-virtual-module.ts", import.meta.url);
	const { collectBundledPiEntries } = await import(registry.href);
	const keys = new Set((await collectBundledPiEntries()).map(({ key }: { key: string }) => key));
	const transpiler = new Bun.Transpiler({ loader: "ts" });
	const root = resolve(import.meta.dir, "..");
	const sources = new Set([resolve(root, "index.ts")]);
	const imports = new Set<string>();
	for (const file of sources) {
		for (const { path } of transpiler.scan(await Bun.file(file).text()).imports) {
			if (path.startsWith(".")) sources.add(resolve(file, "..", path));
			if (path.startsWith("@oh-my-pi/")) imports.add(path);
		}
	}
	expect(imports.size).toBeGreaterThan(0);
	for (const key of imports) expect(keys.has(key), key).toBe(true);
});

test("native presets preserve all effective defaults and overrides without sharing mutable lists or controls", () => {
	for (const preset of STATUS_LINE_PRESET_VALUES) {
		const values = { ...baseLayout(), preset };
		values.leftSegments = [];
		values.segmentOptions = { git: { showUnstaged: true }, model: { display: "id" }, path: { abbreviate: false } };
		const snapshot = { values, assigned: [] };
		const draft = initialDraft(snapshot);
		const expected = effectiveStatusSettings(values);
		expect(draft.segmentOptions, preset).toEqual(expected.segmentOptions);
		expect(draft.leftSegments, preset).toEqual(expected.leftSegments);
		expect(draft.rightSegments, preset).toEqual(expected.rightSegments);
		draft.leftSegments.push("usage");
		draft.segmentOptions.git!.showUnstaged = false;
		expect(expected.leftSegments).not.toEqual(draft.leftSegments);
		expect(initialDraft(snapshot).segmentOptions.git?.showUnstaged).toBe(true);
	}
});

test("every demo segment matches OMP's terminal pieces except for intentionally omitted links", () => {
	const layout = baseLayout();
	const settings = effectiveStatusSettings({ ...layout, preset: "custom" });
	for (const id of STATUS_LINE_SEGMENT_IDS) {
		const native = segmentView(id, demo.facts, settings)?.look;
		const expected = native && { ...native, pieces: native.pieces.map(piece => {
			if (!("href" in piece)) return piece;
			const { href, ...safe } = piece;
			return safe;
		}) };
		expect(segmentLook(id, layout, demo), id).toEqual(expected);
	}
});

test("titles, profiles, models and hook labels stay single-line and cannot inject terminal commands", () => {
	const layout = baseLayout();
	const label = "  alpha\n\x1b]8;;https://example.invalid\x07beta\x1b]8;;\x07\u202e  ";
	const facts = { ...demo.facts, profile: label, sessionName: label, hooks: ["  ", label], model: { ...demo.facts.model!, name: label } };
	const view = { ...demo, facts };
	for (const id of ["pi", "model", "session_name", "status"] as const) {
		const look = segmentLook(id, layout, view)!;
		expect(look.title).toBe("alpha beta");
		expect(JSON.stringify(look.pieces)).toContain("alpha beta");
		expect(JSON.stringify(look.pieces)).not.toContain("example.invalid");
	}
	expect(segmentLook("status", layout, { ...view, facts: { ...facts, hooks: ["\n", "\u202e"] } })).toBeUndefined();
});
