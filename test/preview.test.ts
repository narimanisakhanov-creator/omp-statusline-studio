import { expect, test } from "bun:test";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { baseLayout, gauges, segments, separators, type Layout, type Segment } from "../src/model.ts";
import { builtins } from "../src/presets.ts";
import { demo, preview } from "../src/preview.ts";

function sample(...leftSegments: Segment[]): Layout {
	return { ...baseLayout(), leftSegments, rightSegments: [], contextLine: "off", showHookStatus: false };
}

function plain(row: Layout, columns = 96) {
	return Bun.stripANSI(preview(row, columns, demo)[0] ?? "").trim();
}

test("narrow demos fit without splitting SGR or leaking controls into the editor", () => {
	for (const { layout } of builtins) {
		for (const columns of [0, 1, 2, 5, 11, 18, 30, 48, 80, 120]) {
			for (const line of preview(layout, columns, demo)) {
				expect(line.replace(/\x1b\[[\d;:]*m/g, "")).not.toMatch(/[\x00-\x1f]/);
				expect(Bun.stringWidth(line)).toBeLessThanOrEqual(columns);
			}
		}
		expect(plain(layout)).not.toBe("");
	}
});

test("empty sides create no separators; a right-side value anchors to the edge of the band", () => {
	const row = sample();
	expect(preview(row, 40, demo)).toEqual([]);
	row.leftSegments = ["cost"];
	expect(plain(row)).toStartWith("$0.84");
	row.leftSegments = [];
	row.rightSegments = ["cost"];
	expect(plain(row, 40)).toEndWith("$0.84");
});

test("every segment has sample data in demo; OMP may move titles or badges", () => {
	for (const id of Object.keys(segments) as Segment[]) {
		const line = preview(sample(id), 96, { ...demo, shape: "borderless" })[0];
		expect(Bun.stripANSI(line ?? "").trim(), id).not.toBe("");
	}
	const row = sample("mode", "time");
	const lines = separators.map(separator => plain({ ...row, separator }));
	expect(new Set(lines).size).toBe(separators.length);
});

test("changing the gauge reflows labels and compaction marks using the same rules as session data", () => {
	const row = sample("context_pct", "cost");
	row.rightSegments = ["context_total"];
	const render = (contextLine: Layout["contextLine"]) => preview({ ...row, contextLine }, 96, demo)[0]!;
	expect(Bun.stripANSI(render("embedded"))).toMatch(/\$0.84.*38%.*128K/);
	expect(Bun.stripANSI(render("off"))).toMatch(/37\.5%\/128K.*\$0.84.*128K/);
	expect(new Set(gauges.map(render)).size).toBe(gauges.length);
	row.leftSegments = ["cost"];
	row.rightSegments = [];
	expect(render("embedded")).not.toContain("%");
});

test("model detail, path truncation direction and clock options affect demo without disclosing the session", () => {
	const row = sample("model");
	row.segmentOptions.model = { display: "full", showProvider: true, showThinkingLevel: true };
	expect(plain(row)).toContain("demo/nova-pro-v2 (Nova Pro)");
	row.segmentOptions.model = { display: "name", showProvider: false, showThinkingLevel: false, maxLength: 6 };
	expect(plain(row)).toContain("Nova …");
	row.leftSegments = ["path"];
	row.segmentOptions.path = { maxLength: 8, truncate: "start" };
	expect(plain(row)).toContain("…/studio");
	row.segmentOptions.path.truncate = "end";
	expect(plain(row)).toContain("~/demo/…");
	row.leftSegments = ["time"];
	row.segmentOptions.time = { format: "12h", showSeconds: true };
	expect(plain(row)).toContain("2:32:08pm");
	row.segmentOptions.time = { format: "24h", showSeconds: false };
	expect(plain(row)).toContain("14:32");
	expect(plain(row)).not.toContain(":08");
});

test("hiding every git detail leaves exactly the same row as removing Git", () => {
	const row = sample("git", "cost");
	row.separator = "pipe";
	row.segmentOptions.git = { showBranch: false, showStaged: false, showUnstaged: false, showUntracked: false };
	expect(plain(row)).toBe(plain(sample("cost")));
});
