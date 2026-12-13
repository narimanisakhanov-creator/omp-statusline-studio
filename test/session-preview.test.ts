import { expect, test } from "bun:test";
import { baseLayout, type Layout, type Segment } from "../src/model.ts";
import { sessionPreview } from "../src/session-preview.ts";
import type { SessionView } from "../src/session.ts";

const model = { id: "opus-v2", name: "Claude Opus Claude 4", provider: "cloud", icon: "M", thinking: "high", thinkingIcon: "H" };
const idle: SessionView = {
	shape: "plain", percent: null, window: 0,
	input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0, agents: 0,
};

function layout(...leftSegments: Segment[]): Layout {
	return { ...baseLayout(), leftSegments, rightSegments: [], separator: "pipe" };
}

function render(row: Layout, data: Partial<SessionView>, columns = 96): string {
	return sessionPreview(row, columns, "en", { ...idle, ...data }, id => `\x1b[36m${id}\x1b[0m`);
}

function plain(text: string): string {
	return text.replace(/\x1b\[[\d;:]*m/g, "");
}

test("Dev places usage proportionally and pins capacity to the other end of the band", () => {
	const row = layout("vim", "model");
	row.compactThinkingLevel = true;
	row.segmentOptions.model = { display: "name", maxLength: 14, showProvider: false };
	row.rightSegments = ["context_total", "token_total", "cache_write", "token_rate", "context_pct", "subagents"];
	const data = { shape: "band", model: { ...model, name: "Claude Sonnet" }, window: 272_000, total: 123_000 };
	const line = plain(render(row, { ...data, percent: 13 }, 116));
	expect(line).toMatch(/^H Sonnet ─+ *13% *─+ *272K Σ 123K$/);
	const start = line.indexOf("─");
	expect(line.indexOf("13%")).toBe(start + Math.round((line.indexOf("272K") - start) * 0.13));
	expect(Bun.stringWidth(line)).toBe(116);
	expect(plain(render(row, { ...data, percent: 99 }, 116))).toMatch(/99% *─+ *272K Σ 123K$/);
});

test("either context segment enables the scale, but unknown usage is not zero", () => {
	const data = { shape: "box", vim: "INSERT", window: 272_000 };
	for (const id of ["context_total", "context_pct"] as const) {
		const row = layout(id, "vim");
		expect(plain(render(row, data))).toMatch(/^INSERT ─+ *272K$/);
		expect(plain(render(row, { ...data, percent: 0 }))).toMatch(/^INSERT ─0%─+272K$/);
	}
});

test("session numbers and small percentages match OMP rather than rounding down to zero", () => {
	const row = layout("model", "context_pct");
	row.rightSegments = ["token_total", "token_rate"];
	const data = { model, shape: "band", window: 272_000, total: 34_200, rate: 5.1, percent: 0.42 };
	expect(plain(render(row, data))).toMatch(/─0\.4%─+272K Σ 34K │ 5\.1 tok\/s$/);
	expect(plain(render(row, { ...data, total: 999_600, percent: 105 }))).toContain("272K─105% Σ 1M");
	expect(plain(render(layout("context_pct"), { window: 272_000 }))).toBe("272K");
});

test("context stays inline without another visible segment, a framed composer, or embedding", () => {
	const row = layout("session_name", "vim", "cache_write", "context_pct", "context_total");
	const data = { shape: "band", percent: 13, window: 272_000 };
	expect(plain(render(row, data))).toMatch(/^13\.0%\/272K │ 272K ─+$/);
	expect(plain(render(row, { ...data, shape: "plain" }))).toBe("session_name │ 13.0%/272K │ 272K");
	for (const contextLine of ["off", "percentage", "annotated"] as const) {
		const line = render({ ...row, contextLine }, { ...data, shape: "box" });
		expect(plain(line)).toMatch(/^session_name │ 13\.0%\/272K │ 272K ─+$/);
		if (contextLine === "off") expect(line.match(/─+/g)).toHaveLength(1);
	}
});

test("model width includes the provider but not the thinking icon", () => {
	const row = layout("model");
	const label = () => plain(render(row, { model }));
	expect(label()).toBe("M Opus Claude 4 · H");
	row.segmentOptions.model = { display: "full" };
	expect(label()).toBe("M opus-v2 (Opus Claude 4) · H");
	expect(plain(render(row, { model: { ...model, name: "" } }))).toBe("M opus-v2 · H");
	row.segmentOptions.model = { display: "id" };
	expect(label()).toBe("M opus-v2 · H");
	row.compactThinkingLevel = true;
	row.segmentOptions.model = { display: "name", showProvider: true, maxLength: 5 };
	expect(label()).toBe("H clou…");
	expect(plain(render(row, { model: { ...model, thinking: undefined } }))).toBe("M clou…");
	row.segmentOptions.model.showThinkingLevel = false;
	expect(label()).toBe("M clou…");
});

test("hidden readings leave no dividers and active agents lead the right group once", () => {
	const row = layout("subagents", "vim", "model", "token_in", "cache_read");
	row.rightSegments = ["token_out", "token_total", "cache_write", "token_rate", "subagents"];
	expect(render(row, {})).toBe("");
	expect(render(row, { rate: 0 })).toBe("");
	const line = render(row, {
		vim: "NORMAL", agents: 2, input: 11, output: 7, total: 75, cacheRead: 19, cacheWrite: 5, rate: 7.84,
		divider: (_style, side) => side === "left" ? "<" : ">",
	});
	expect(plain(line)).toMatch(/^NORMAL < ↑ 11 < read 19 +2 agents > ↓ 7 > Σ 75 > write 5 > 7\.8 tok\/s$/);
});

test("a lone right group stays pinned when its next divider cannot fit", () => {
	const row = layout("vim");
	row.rightSegments = ["token_total", "token_rate"];
	expect(plain(render(row, { total: 42, rate: 7.8 }, 11))).toBe("  7.8 tok/s");
});

test("narrow rows retain both edges without splitting graphemes or passing through terminal controls", () => {
	const row = layout("model", "vim");
	row.rightSegments = ["token_total", "token_rate"];
	const data = {
		model: { ...model, name: "\x1b[31mAe\u0301界界界界\x1b[2J\u202e", icon: "\t", thinking: undefined },
		vim: "\rNORMAL\n", divider: () => "\u2028|\x07", total: 42, rate: 7.8,
	};
	for (const columns of [0, 1, 2, 3, 5, 8, 12, 17, 22, 27, 40, 80]) {
		const line = render(row, data, columns);
		const text = plain(line);
		expect(Bun.stringWidth(text)).toBeLessThanOrEqual(columns);
		expect(text).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]|e(?!\u0301)/u);
		expect(line).not.toContain("\x1b[31m");
		if (line.includes("\x1b")) expect(line).toEndWith("\x1b[0m");
		if (columns >= 22) expect(text).toMatch(/^Ae\u0301.* 7\.8 tok\/s$/);
	}
});
