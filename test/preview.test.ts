import { expect, test } from "bun:test";
import { baseLayout, gauges, segments, separators, type Layout, type Segment } from "../src/model.ts";
import { builtins } from "../src/presets.ts";
import { preview } from "../src/preview.ts";

function sample(...leftSegments: Segment[]): Layout {
	return {
		...baseLayout(), leftSegments, rightSegments: [], contextLine: "off",
		showHookStatus: false, segmentOptions: {},
	};
}

function plain(text: string): string {
	return text.replace(/\x1b\[[0-9;]*m/g, "");
}

test("narrow previews fit without splitting SGR or leaking color into the editor", () => {
	for (const { layout } of builtins) {
		for (const columns of [0, 1, 2, 5, 11, 18, 30, 48, 80, 120]) {
			const line = preview(layout, columns, "ru");
			const visible = plain(line);
			expect(visible).not.toMatch(/[\x00-\x1f]/);
			expect(Bun.stringWidth(visible)).toBeLessThanOrEqual(columns);
			if (columns === 0) expect(line).toBe("");
			else expect(visible.trim()).not.toBe("");
			if (line.includes("\x1b")) expect(line).toEndWith("\x1b[0m");
		}
	}
});

test("empty sides create no separators and moving a value right anchors it", () => {
	const layout = sample();
	layout.separator = "pipe";
	expect(preview(layout, 40, "en")).toBe("");
	layout.leftSegments = ["cost"];
	const cost = plain(preview(layout, 40, "en")).trim();
	expect(cost).toMatch(/^\$\d+\.\d+$/);
	layout.leftSegments = [];
	layout.rightSegments = ["cost"];
	expect(plain(preview(layout, 40, "en"))).toBe(cost.padStart(40));
	layout.leftSegments = ["path", "model"];
	expect(plain(preview(layout, 18, "en"))).toEndWith(cost);
});

test("each segment has a sample and separators are distinguishable", () => {
	for (const id of Object.keys(segments) as Segment[]) {
		const value = preview(sample(id), 96, "en");
		expect(value).toContain("\x1b[38;2;");
		expect(plain(value).trim()).not.toBe("");
	}
	const layout = sample("mode", "time");
	const lines = separators.map(separator => plain(preview({ ...layout, separator }, 96, "en")));
	expect(new Set(lines).size).toBe(separators.length);
});

test("embedded context keeps both utilization and capacity inside the gauge", () => {
	const layout = sample("context_pct", "cost");
	layout.rightSegments = ["context_total"];
	const render = (contextLine: Layout["contextLine"]) => plain(preview({ ...layout, contextLine }, 96, "en"));
	expect(render("embedded")).toMatch(/^\$[^%]*\[.*\d+%.*\d+k.*\]$/);
	expect(render("off")).toMatch(/^\d+%.*\$.*\d+k$/);
	expect(new Set(gauges.map(render)).size).toBe(gauges.length);
	layout.leftSegments = ["cost"];
	expect(render("embedded")).not.toContain("%");
	layout.rightSegments = [];
	expect(render("percentage")).toContain("%");
	expect(render("off")).not.toContain("%");
});

test("model detail, path truncation direction and time options affect the selected values", () => {
	const layout = sample("model");
	const value = () => plain(preview(layout, 96, "en")).trim();
	layout.segmentOptions.model = { display: "full", showProvider: true, showThinkingLevel: true };
	const full = value();
	layout.segmentOptions.model = { display: "name", showProvider: false, showThinkingLevel: false };
	expect(value()).not.toBe(full);
	layout.segmentOptions.model.maxLength = 6;
	expect(Bun.stringWidth(value())).toBeLessThanOrEqual(6);
	layout.leftSegments = ["path"];
	layout.segmentOptions.path = { maxLength: 8, truncate: "start" };
	expect(value()).toStartWith("…");
	layout.segmentOptions.path.truncate = "end";
	expect(value()).toEndWith("…");
	layout.leftSegments = ["time"];
	layout.segmentOptions.time = { format: "12h", showSeconds: true };
	expect(value()).toMatch(/\d+:\d\d:\d\d PM/);
	layout.segmentOptions.time = { format: "24h", showSeconds: false };
	expect(value()).toMatch(/^\d\d:\d\d$/);
});

test("hiding every git detail does not leave a dangling separator", () => {
	const layout = sample("git", "cost");
	layout.separator = "pipe";
	layout.segmentOptions.git = { showBranch: false, showStaged: false, showUnstaged: false, showUntracked: false };
	expect(plain(preview(layout, 48, "en")).trim()).toStartWith("$");
});
