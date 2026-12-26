import { expect, test } from "bun:test";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { STATUS_LINE_PRESET_VALUES } from "@oh-my-pi/pi-coding-agent/config/status-line-schema";
import { effectiveStatusSettings } from "@oh-my-pi/pi-coding-agent/ui/status/segments";
import { segmentFields } from "../src/fields.ts";
import { baseLayout, gauges, segments, separators, type Segment } from "../src/model.ts";
import { applyDraft, fields, initialDraft, validate } from "../src/storage.ts";

test("opening a native OMP preset preserves its visible groups and effective segment controls", () => {
	const scope = Settings.isolated();
	for (const preset of STATUS_LINE_PRESET_VALUES) {
		lookup("statusLine.preset")!.set(scope, preset);
		const values = Object.fromEntries(fields.map(key => [key, lookup(`statusLine.${key}`)!.get(scope)]));
		const snapshot = { values, assigned: ["preset"] };
		validate(snapshot);
		const draft = initialDraft(snapshot);
		const native = effectiveStatusSettings(snapshot.values);
		expect(draft.leftSegments).toEqual(native.leftSegments);
		expect(draft.rightSegments).toEqual(native.rightSegments);
		const visible = { ...draft, segmentOptions: native.segmentOptions };
		for (const id of [...draft.leftSegments, ...draft.rightSegments]) {
			for (const field of segmentFields(id)) expect(field.value(draft, 1)).toBe(field.value(visible, 1));
		}
	}
});

test("OMP accepts Studio's complete catalog on either side, with each separator and context gauge", () => {
	const scope = Settings.isolated();
	const before = { values: { ...baseLayout(), preset: "default" as const }, assigned: [] };
	for (const side of ["leftSegments", "rightSegments"] as const) {
		const layout = baseLayout();
		layout[side] = Object.keys(segments) as Segment[];
		const target = applyDraft(before, layout);
		for (const key of target.assigned) lookup(`statusLine.${key}`)!.set(scope, target.values[key]);
		expect(lookup(`statusLine.${side}`)!.get(scope)).toEqual(layout[side]);
		expect(lookup("statusLine.preset")!.get(scope)).toBe("custom");
	}
	for (const [key, choices] of [["separator", separators], ["contextLine", gauges]] as const) {
		const setting = lookup(`statusLine.${key}`)!;
		for (const value of choices) {
			setting.set(scope, value);
			expect(setting.get(scope)).toBe(value);
		}
	}
});
