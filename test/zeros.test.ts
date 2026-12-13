import { expect, test } from "bun:test";
import { baseLayout } from "../src/model.ts";
import type { Counters } from "../src/session.ts";
import { zeroLine } from "../src/zeros.ts";

const empty: Counters = { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0, agents: 0 };

test("zeroes follow both groups without repeating segments or including disabled counters", () => {
	const layout = baseLayout();
	layout.leftSegments = ["model", "cache_write", "token_out", "cache_write"];
	layout.rightSegments = ["context_total", "subagents", "token_out", "token_in", "cache_read"];
	expect(zeroLine(layout, empty, "en")).toBe("cache write 0 · out 0 · subagents 0 · in 0 · cache read 0");
});

test("unknown streaming rate stays hidden, explicit zero is localized, positive values stay native", () => {
	const layout = baseLayout();
	layout.leftSegments = ["vim", "model"];
	layout.rightSegments = ["context_total", "token_total", "cache_write", "token_rate", "context_pct", "subagents"];
	expect(zeroLine(layout, empty, "ru")).toBe("всего 0 · запись кеша 0 · субагенты 0");
	const active = { ...empty, total: 41, cacheWrite: 10, agents: 1 };
	expect(zeroLine(layout, { ...active, rate: 0 }, "ru")).toBe("0 ток/с");
	expect(zeroLine(layout, { ...active, rate: 0 }, "en")).toBe("0 tok/s");
	expect(zeroLine(layout, { ...active, rate: 0.1 }, "en")).toBe("");
});

test("input and cache reads can be nonzero while output and cache writes are zero", () => {
	const layout = baseLayout();
	layout.leftSegments = ["token_in", "token_out", "cache_read", "cache_write"];
	layout.rightSegments = ["token_total"];
	expect(zeroLine(layout, { ...empty, input: 2, total: 10, cacheRead: 8 }, "en")).toBe("out 0 · cache write 0");
});
