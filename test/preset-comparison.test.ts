import { expect, test } from "bun:test";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { Editor } from "../src/editor.ts";
import { baseLayout, width, type Layout } from "../src/model.ts";
import { demo } from "../src/preview.ts";

const end = "\x1b[F", down = "\x1b[B", up = "\x1b[A";

function keys(editor: Editor, ...sequence: string[]) {
	for (const key of sequence) expect(editor.input(key)).toBeUndefined();
}

function screen(editor: Editor, columns: number, rows = 16) {
	const lines = editor.render(columns, rows);
	expect(lines.length).toBeLessThanOrEqual(rows);
	for (const line of lines) expect(width(line)).toBeLessThanOrEqual(columns);
	return lines.join("\n").replace(/\x1b\[[\d;]*m/g, "");
}

test("A compares the staged draft with the highlighted preset without loading, repairing or adding history", () => {
	const draft: Layout = { ...baseLayout(), leftSegments: ["cost"], rightSegments: [], separator: "pipe" };
	const dense: Layout = { ...draft, leftSegments: Array<"cost">(8).fill("cost") };
	const editor = new Editor(dense, [{ name: "Light", layout: draft }, { name: "Dense", layout: dense }], "en", false,
		{ activePreset: "Dense" });
	keys(editor, end, up, " ", down, " ", "z", "a");
	const details = screen(editor, 45);
	expect(details).toMatch(/Draft[^\n]*no losses[\s\S]*Preset: Dense[^\n]*reasons/);
	expect(details).not.toMatch(/profile|E Segments|Z Undo/i);
	keys(editor, "e", "z", " ");
	expect(screen(editor, 45)).toBe(details);
	keys(editor, "\t");
	const widths = screen(editor, 45);
	expect(widths).toContain("Draft → Preset: Dense");
	expect(widths).toMatch(/Clipped\s+Preset/);
	expect(widths).toMatch(/›\s*45\s+0 → 3\s+0 → 0\s+Cost #6/);
	keys(editor, down, down, "\r");
	const estimate = screen(editor, 45);
	expect(estimate).toContain("Estimate only");
	expect(estimate).toContain("50 / 45");
	expect(estimate).toContain("Preset: Dense");
	expect(estimate).not.toContain("$0.84");
	keys(editor, "\x1b");
	expect(screen(editor, 100, 25)).toContain("› Dense");
	expect(editor.input("\r")).toMatchObject({ type: "apply", activePreset: "Light", layout: draft });
	keys(editor, "y");
	expect(editor.input("\r")).toEqual({ type: "cancel" });
	keys(editor, "z");
	expect(editor.input("\r")).toMatchObject({ type: "apply", activePreset: "Light" });
	keys(editor, "z");
	expect(editor.input("\r")).toEqual({ type: "cancel" });
});

for (const rows of [3, 4]) {
	test(`A keeps a scrollable difference, return and estimate warning at ${rows} rows`, () => {
		const draft: Layout = { ...baseLayout(), leftSegments: ["cost"], rightSegments: [] };
		const pair: Layout = { ...draft, leftSegments: ["cost", "cost"] };
		const editor = new Editor(draft, [{ name: "Pair", layout: pair }], "en", false);
		keys(editor, end, "a");
		const compact = screen(editor, 45, rows);
		expect(compact).toContain("Draft → Pair");
		expect(compact).toMatch(/Left\s+Cost/);
		expect(compact).toContain("Esc");
		keys(editor, down);
		expect(screen(editor, 45, rows)).toContain("→ Cost · Cost");
		keys(editor, "\x1b[C", "\x1b[C");
		const wider = screen(editor, 45, rows);
		expect(wider).toContain("Estimate only");
		expect(wider).toContain("Draft → Pair");
		expect(wider).toMatch(/Left\s+Cost/);
		expect(wider).toContain("Esc");
	});
}

test("Ф names the selected twin, previews global zero edits on both sides and keeps the original alias", () => {
	const layout: Layout = { ...baseLayout(), leftSegments: ["token_in"], rightSegments: [] };
	const session = { ...demo, facts: { ...demo.facts, usage: { ...demo.facts.usage, input: 0 } } };
	const twin = "Копия 界界界界界界界界界界";
	const editor = new Editor(layout, [{ name: "Мой", layout }, { name: twin, layout }], "ru", true,
		{ activePreset: "Мой", session });
	keys(editor, "\x1b[Z", end, " ", up, "\x1b[C", "\t", end, "ф");
	const details = screen(editor, 100);
	expect(details).toContain(`Пресет: ${twin}`);
	expect(details).toContain("Нет изменений в отображении");
	const zero = session.theme.fg("accent", "вход 0");
	expect(editor.render(100, 16).filter(line => line.includes(zero))).toHaveLength(2);
	expect(screen(editor, 20, 7)).toContain("Копия");
	keys(editor, "\t");
	expect(screen(editor, 20, 7)).toContain("Черновик → Копия");
	expect(screen(editor, 100)).toContain(`Черновик → Пресет: ${twin}`);
	keys(editor, "\r", "\r");
	expect(editor.input("\r")).toMatchObject({ type: "apply", activePreset: "Мой", showZeros: true, zeroColor: "accent" });
});
