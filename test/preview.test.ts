import { expect, test } from "bun:test";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { baseLayout, gauges, segments, separators, type Layout, type Segment } from "../src/model.ts";
import { builtins } from "../src/presets.ts";
import { demo, lossSummary, preview, previewSegment, resetPreview, visibilityHint } from "../src/preview.ts";
import { Comparison } from "../src/comparison.ts";
import { inspectorWidth, segmentPanel } from "../src/segment-panel.ts";

function sample(...leftSegments: Segment[]): Layout {
	return { ...baseLayout(), leftSegments, rightSegments: [], contextLine: "off", showHookStatus: false };
}

function plain(row: Layout, columns = 96) {
	return Bun.stripANSI(preview(row, columns, demo)[0] ?? "").trim();
}

test("free limit resets group each expiry and use the earliest calendar date across types", () => {
	const lines = resetPreview(1, false, [
		{ type: "A", expires: "2027-01-01" }, { type: "B", expires: "2027-01-04" },
		{ type: "B", expires: "2026-12-30" },
	]);
	expect(lines).toContain("Nearest: 30.12 · type B");
	expect(lines).toContain("Type B: 2 · by 30.12, 04.01");
	expect(lines).toContain("Type A: 1 · by 01.01");
	expect(resetPreview(0, false, [])).toEqual([]);
});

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
	expect(visibilityHint(row, 0, 96, demo, 1)).toBe("Hidden by Git settings");
	expect(visibilityHint(row, 1, 96, demo, 1)).toBeUndefined();
});

test("only a band or box with a non-badge neighbour folds context fields into the embedded gauge", () => {
	const row = sample("context_pct", "context_total", "session_name", "subagents");
	row.contextLine = "embedded";
	expect(visibilityHint(row, 0, 96, demo, 0)).toBeUndefined();
	expect(visibilityHint(row, 2, 96, demo, 1)).toBe("Band hides the session title");
	expect(visibilityHint(row, 3, 96, demo, 1)).toBeUndefined();
	row.rightSegments = ["cost", "context_pct", "subagents"];
	for (const shape of ["band", "box", "claude", "rule", "borderless"]) {
		const view = { ...demo, shape };
		const folded = shape === "band" || shape === "box";
		for (const pos of [0, 1, 5]) {
			expect(visibilityHint(row, pos, 120, view, 0), shape).toBe(folded ? "Перенесено в шкалу" : undefined);
		}
		expect(visibilityHint(row, 6, 120, view, 1)).toBe("One badge for all copies");
		expect(visibilityHint(row, 7, 120, view, 1)).toBeUndefined();
	}
	row.contextLine = "annotated";
	expect(visibilityHint(row, 0, 120, demo, 0)).toBeUndefined();
});

test("the gauge reserves its label cells before a neighbouring copy can be kept", () => {
	const row = sample("cost", "cost", "context_pct");
	row.separator = "pipe";
	row.contextLine = "embedded";
	expect(plain(row, 25).match(/\$0\.84/g)).toHaveLength(1);
	expect(visibilityHint(row, 1, 25, demo, 1)).toBe("Not enough space");
	expect(plain(row, 26).match(/\$0\.84/g)).toHaveLength(2);
	expect(visibilityHint(row, 1, 26, demo, 1)).toBeUndefined();
});

test("a missing gauge label at the one-neighbour fallback is a width loss, not a transfer", () => {
	const row = sample("cost", "context_pct");
	row.contextLine = "embedded";
	row.separator = "pipe";
	expect(plain(row, 12)).not.toContain("128K");
	expect(visibilityHint(row, 1, 12, demo, 1)).toBe("Not enough space");
	expect(lossSummary(row, 12, demo, 1)).toEqual(["No space: Context %"]);
	expect(lossSummary(row, 80, demo, 1)).toEqual(["Gauge: Context %"]);
});

test("comparison evaluates wider sizes without painting them and keeps the selected width across resize", () => {
	const b = new Comparison();
	const before = { layout: sample("cost"), showZeros: false };
	const after = { layout: sample(...Array<Segment>(8).fill("cost")), showZeros: false };
	after.layout.separator = "pipe";
	const screen = (columns: number) => {
		const lines = b.render(columns, 12, 1, "Demo", before, after, (state, cells) => {
			expect(cells).toBeLessThanOrEqual(columns);
			return preview(state.layout, cells, demo);
		}, demo);
		for (const line of lines) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(columns);
		return Bun.stripANSI(lines.join("\n"));
	};
	expect(screen(45)).toContain("45 / 45");
	for (const cells of [30, 50, 80, 120, 160]) {
		b.input("right");
		const text = screen(45);
		expect(text).toContain(`${cells} / 45`);
		expect(text.includes("No space: Cost")).toBe(cells < 80);
		expect(text.includes("$0.84")).toBe(cells <= 45);
	}
	expect(screen(170)).toContain("$0.84");
	b.input("right");
	expect(screen(170)).toContain("170 / 170");
});

test("an inspector keeps the selected setting, shared-copy warning and example alongside a width hint", () => {
	const row = sample(...Array<Segment>(10).fill("model"));
	const order = row.leftSegments.map(id => ({ id }));
	for (const columns of [48, 76]) {
		const visibility = visibilityHint(row, 9, columns + 2, demo, 1);
		const lines = segmentPanel({ draft: row, order, position: 9, lang: 1, columns, rows: 4, editing: 4, shared: true,
			sample: previewSegment("model", row, inspectorWidth(columns), demo), visibility });
		const text = Bun.stripANSI(lines.join("\n"));
		expect(text).toContain("› Compact thinking");
		expect(text).toContain("Shared by all copies");
		expect(text).toContain("Nova Pro");
		expect(text).toContain("Not enough space");
		expect(lines.length).toBeLessThanOrEqual(4);
		for (const line of lines) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(columns);
	}
});
