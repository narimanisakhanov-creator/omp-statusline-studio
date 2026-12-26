import { expect, test } from "bun:test";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { baseLayout, type Layout, type Segment } from "../src/model.ts";
import { optimize } from "../src/optimizer.ts";
import { demo, preview, visibilityHint, widthImpact } from "../src/preview.ts";

function row(...leftSegments: Segment[]): Layout {
	return { ...baseLayout(), leftSegments, rightSegments: [], contextLine: "off", separator: "none" };
}

test("recovers a second copy, retaining the first and reporting measured changes in both languages", () => {
	const layout = row("model", "cost", "cost");
	layout.segmentOptions.model = { display: "full", showProvider: true };
	const original = structuredClone(layout);
	const columns = 49;
	expect(widthImpact(layout, columns, demo, 1)).toMatchObject({ dropped: 1, clipped: 0 });
	const result = optimize(layout, demo, columns, 1)!;
	expect(result.layout.leftSegments).toEqual(original.leftSegments);
	expect(result.layout.segmentOptions.model?.showProvider).toBe(true);
	expect(Bun.stripANSI(preview(result.layout, columns, demo).join("")).match(/\$0\.84/g)).toHaveLength(2);
	expect(result.lines.join("\n")).toMatch(/Cost #2/);
	expect(result.lines.join("\n")).toMatch(/Model/i);
	expect(result.lines.join("\n")).toMatch(/49.*1 → 0/);
	expect(result.lines.join("\n")).toMatch(/80.*0 → 0/);
	const ru = optimize(layout, demo, columns, 0)!;
	expect(ru.lines.join("\n")).toContain("Стоимость #2");
	expect(ru.layout).toEqual(result.layout);
	expect(optimize(layout, demo, columns, 1)).toEqual(result);
	result.layout.segmentOptions.model!.showProvider = false;
	expect(layout).toEqual(original);
});

test("fixes elastic clipping without replacing it by a shorter truncation limit", () => {
	const layout = row("model", "path");
	layout.segmentOptions.model = { display: "full" };
	const columns = 48;
	expect(visibilityHint(layout, 1, columns, demo, 1)).toBe("Clipped to fit");
	const result = optimize(layout, demo, columns, 1)!;
	expect(result.layout.segmentOptions.path).toBeUndefined();
	expect(visibilityHint(result.layout, 1, columns, demo, 1)).toBeUndefined();
	expect(result.lines.join("\n")).toMatch(/48.*1 → 0/);
	expect(Bun.stripANSI(preview(result.layout, columns, demo).join(""))).toContain("~/demo/studio");
});

test("combines shared changes without losing a higher-priority copy across frame shapes", () => {
	const layout = row("model", "model", "cost");
	layout.segmentOptions.model = { display: "full" };
	for (const shape of ["box", "rule", "band", "claude", "rail", "field", "borderless"]) {
		const view = { ...demo, shape };
		const columns = shape === "box" ? 44 : 38;
		const result = optimize(layout, view, columns, 1)!;
		expect(result.lines.join("\n"), shape).toContain("all copies");
		expect(result.layout.leftSegments).toEqual(["model", "model", "cost"]);
		expect(result.layout.compactThinkingLevel).toBe(true);
		expect(result.layout.segmentOptions.model?.display).toBe("name");
		expect(Bun.stripANSI(preview(result.layout, columns, view).join("")), shape).toMatch(/Nova Pro.*Nova Pro.*\$0\.84/);
	}
});

test("reports changes only on the optimized side of the adaptive threshold, including equality", () => {
	const narrow = row("model", "cost", "cost");
	narrow.segmentOptions.model = { display: "full", showProvider: true };
	const wide = baseLayout();
	const whole = { ...wide, adaptive: { narrow, threshold: 80 } };
	const small = optimize(narrow, demo, 50, 1, whole)!;
	expect(small.lines.join("\n")).toMatch(/50 · Dropped 1 → 0/);
	expect(small.lines.join("\n")).toMatch(/80 · Dropped 4 → 4/);
	const large = optimize(wide, demo, 80, 1, whole)!;
	expect(large.lines.join("\n")).toMatch(/50 · Dropped 1 → 1/);
	expect(large.lines.join("\n")).toMatch(/80 · Dropped 4 → 3/);
	expect(large.layout.adaptive).toBeUndefined();
	expect(small.layout.adaptive).toBeUndefined();
});

test("never claims gains for absent readings, settings, shared badges, band titles or transfers", () => {
	const view = { ...demo, facts: { ...demo.facts, git: undefined, subagents: 2 } };
	const layout = row("git", "pr", "session_name", "subagents", "subagents", "cost", "context_pct");
	layout.contextLine = "embedded";
	expect(optimize(layout, view, 120, 0)).toBeUndefined();
	expect(optimize(row("git", "pr"), view, 2, 1)).toBeUndefined();
	expect(optimize(row("cost", "cost"), demo, 1, 1)).toBeUndefined();
	expect(optimize(baseLayout(), demo, 0, 0)).toBeUndefined();
});
