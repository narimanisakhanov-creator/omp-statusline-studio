import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetExchange } from "../src/exchange.ts";
import { LibraryDialogs } from "../src/library.ts";
import { baseLayout } from "../src/model.ts";
import { builtins } from "../src/presets.ts";

function profile(run: (agentDir: string, folder: string) => void) {
	const agentDir = mkdtempSync(join(tmpdir(), "studio-exchange-"));
	try { run(agentDir, join(agentDir, "statusline-presets")); }
	finally { rmSync(agentDir, { recursive: true }); }
}

test("export shares only the named layout, preserving Unicode, repeated segments and explicit options", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		const layout = baseLayout();
		layout.leftSegments = ["model", "path", "model"];
		layout.rightSegments = [];
		layout.segmentOptions = { model: { display: "full", showProvider: false }, path: { maxLength: 96 } };
		const name = "Поток 2 茶";
		const source = { ...builtins[0], name, layout, activePreset: "private", original: {}, showZeros: true };
		const filename = files.write(source);
		expect(filename).toContain(name);
		const path = join(folder, filename);
		expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, name, layout });
		if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
		expect(files.read(filename)).toEqual({ name, layout });
	});
});

test("profiles share nothing until a file is copied manually", () => {
	profile((first, source) => profile((second, destination) => {
		const a = presetExchange(first);
		const b = presetExchange(second);
		const filename = a.write(builtins[0]);
		expect(b.list()).toEqual([]);
		expect(readdirSync(second)).toEqual([]);
		expect(() => b.read(filename)).toThrow();
		mkdirSync(destination);
		writeFileSync(join(destination, "Мой вариант.json"), readFileSync(join(source, filename)));
		expect(b.read("Мой вариант.json")).toEqual({ name: builtins[0].name, layout: builtins[0].layout });
		expect(a.list()).toEqual([filename]);
	}));
});

test("export replaces each Unicode space only in filenames without overwriting a matching export", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const unicode = { name: "Dev\u00a0Team\u202f\u00a0v1.2", layout: builtins[0].layout };
		const plain = { name: "Dev Team  v1.2", layout: builtins[1].layout };
		const first = files.write(unicode);
		expect(first).toBe("Dev Team  v1.2.json");
		const second = files.write(plain);
		expect(second).toBe("Dev Team  v1.2 (2).json");
		const names = files.list();
		expect(names).toContain(first);
		expect(names).toContain(second);
		expect(files.read(first)).toEqual(unicode);
		expect(files.read(second)).toEqual(plain);
	});
});

test("export groups presentation selectors with replaced symbols only in filenames", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const plain = { name: "Dev\u2764", layout: builtins[0].layout };
		const emoji = { name: "Dev\u2764\ufe0f", layout: builtins[1].layout };
		const first = files.write(plain);
		const second = files.write(emoji);
		expect(first).toBe("Dev_.json");
		expect(second).toBe("Dev_ (2).json");
		expect(files.read(first)).toEqual(plain);
		expect(files.read(second)).toEqual(emoji);
		expect(files.write({ name: "Dev\u2764\ufe0e\u2764\ufe0f", layout: plain.layout })).toBe("Dev_ (3).json");
		expect(files.write({ name: "1\ufe0f", layout: plain.layout })).toBe("1\ufe0f.json");
	});
});

test("export replaces hash and star keycaps as whole symbols only in filenames", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const layout = builtins[0].layout;
		const names = ["Dev#\u20e3", "Dev#\ufe0f\u20e3", "Dev*\u20e3", "Dev*\ufe0f\u20e3", "Dev#\ufe0e\u20e3", "Dev*\ufe0e\u20e3"];
		const filenames = names.map(name => files.write({ name, layout }));
		expect(filenames).toEqual(["Dev_.json", "Dev_ (2).json", "Dev_ (3).json", "Dev_ (4).json", "Dev_ (5).json", "Dev_ (6).json"]);
		expect(filenames.map(filename => files.read(filename).name)).toEqual(names);
		expect(files.write({ name: "A!#\u20e3*\ufe0f\u20e3!B", layout })).toBe("A_B.json");
		expect(files.write({ name: "1\ufe0f\u20e32\u20e3", layout })).toBe("1\ufe0f\u20e32\u20e3.json");
		const mixed = { name: "A!#\ufe0e\u20e3*\ufe0e\u20e3!B", layout };
		expect(files.write(mixed)).toBe("A_B (2).json");
		expect(files.write(mixed)).toBe("A_B (3).json");
		expect(files.read("A_B (2).json").name).toBe(mixed.name);
		expect(files.write({ name: "1\ufe0e\u20e3", layout })).toBe("1\ufe0e\u20e3.json");
	});
});

test("export normalizes only filenames to NFC without overwriting equivalent names", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const decomposed = { name: "Cafe\u0301", layout: builtins[0].layout };
		const composed = { name: "Café", layout: builtins[1].layout };
		const first = files.write(decomposed);
		const second = files.write(composed);
		expect(first).toBe("Café.json");
		expect(second).toBe("Café (2).json");
		expect(files.read(first)).toEqual(decomposed);
		expect(files.read(second)).toEqual(composed);
	});
});

test("export keeps NFC equivalents together when cleanup shortens an expanded name", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const prefix = "\u{1D160}".repeat(20);
		const decomposed = { name: prefix + "e\u0301", layout: builtins[0].layout };
		const composed = { name: prefix + "é", layout: builtins[1].layout };
		const first = files.write(decomposed);
		const second = files.write(composed);
		expect(second).toBe(first.slice(0, -5) + " (2).json");
		expect(first).toMatch(/é\.json$/u);
		expect(Buffer.byteLength(first)).toBe(182 + 5);
		expect(files.read(first)).toEqual(decomposed);
		expect(files.read(second)).toEqual(composed);
	});
});

test("export reserves room for collision suffixes when NFC expands a preset name", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const name = "\u{1D160}".repeat(32);
		// NFC yields a symbol and two combining marks; filename cleanup replaces the symbol.
		const stem = "_\u{1D165}\u{1D16E}".repeat(26);
		const original = { name, layout: builtins[0].layout };
		const copy = { name, layout: builtins[1].layout };
		const first = files.write(original);
		const second = files.write(copy);
		expect(first).toBe(stem + ".json");
		expect(Buffer.byteLength(first) + Buffer.byteLength(" (12345678)")).toBeLessThanOrEqual(255);
		expect(Buffer.byteLength(second)).toBeLessThanOrEqual(255);
		expect(second).toBe(first.slice(0, -5) + " (2).json");
		expect(files.read(first)).toEqual(original);
		expect(files.read(second)).toEqual(copy);
	});
});

test("shortening an unnumbered export cleans spaces and exposed dots before the extension and copy number", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const symbol = "\u{1D160}";
		const stem = "_\u{1D165}\u{1D16E}".repeat(26);
		// The expanded prefix takes 234 bytes, leaving four bytes before the next grapheme.
		for (const [separator, ending] of [["    ", ""], [".   ", "_"]] as const) {
			const name = symbol.repeat(26) + separator + symbol;
			const original = { name, layout: builtins[0].layout };
			const copy = { name, layout: builtins[1].layout };
			const first = files.write(original);
			const second = files.write(copy);
			expect(first).toBe(stem + ending + ".json");
			expect(second).toBe(stem + ending + " (2).json");
			expect(files.read(first)).toEqual(original);
			expect(files.read(second)).toEqual(copy);
		}
	});
});

test("shortening an NFC-expanded export keeps the copy number and continues from it", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		for (const [suffix, next] of [[" (9)", /^ \(10\)\.json$/], [" (99)", /^ \([0-9a-f]{8}\)\.json$/]] as const) {
			const name = "\u{1D160}".repeat(27) + suffix;
			const original = { name, layout: builtins[0].layout };
			const copy = { name, layout: builtins[1].layout };
			const first = files.write(original);
			const stem = "_\u{1D165}\u{1D16E}".repeat(26);
			expect(first).toBe(stem + suffix + ".json");
			const second = files.write(copy);
			expect(second.startsWith(stem)).toBe(true);
			expect(second.slice(stem.length)).toMatch(next);
			expect(Buffer.byteLength(first)).toBeLessThanOrEqual(255);
			expect(Buffer.byteLength(second)).toBeLessThanOrEqual(255);
			expect(files.read(first)).toEqual(original);
			expect(files.read(second)).toEqual(copy);
		}
	});
});

test("shortening a copy cleans a newly exposed dot or space before numbering", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const symbol = "\u{1D160}";
		const stem = "_\u{1D165}\u{1D16E}".repeat(26);
		for (const [separator, ending] of [[".", "_"], [" ", ""]] as const) {
			const name = symbol.repeat(26) + separator + symbol + " (2)";
			const original = { name, layout: builtins[0].layout };
			const copy = { name, layout: builtins[1].layout };
			const first = files.write(original);
			const second = files.write(copy);
			expect(first).toBe(stem + ending + " (2).json");
			expect(second).toBe(stem + ending + " (3).json");
			expect(files.read(first)).toEqual(original);
			expect(files.read(second)).toEqual(copy);
		}
	});
});

test("export removes only one final JSON extension from a nonempty filename stem", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		for (const [name, filename] of [
			["  Dev  .JsOn  ", "Dev.json"],
			["Team.json.json", "Team.json.json"],
			["Team  .JsOn (99)", "Team (99).json"],
			["Dev  Team   (2)", "Dev  Team (2).json"],
			["Prod\u00a0\u202f(99)", "Prod (99).json"],
			["Stage.JSON\u2003 (10)", "Stage (10).json"],
			["Dev ( 9).JSON", "Dev (9).json"],
			["Dev (10 ).json", "Dev (10).json"],
			["Prod.json (\u00a0 98\u202f)", "Prod (98).json"],
			["Team.json ( 99 ).json", "Team.json (99).json"],
			["Dev ( 2 ) ( 4 )", "Dev ( 2 ) (4).json"],
			["Dev.json   (01)", "Dev.json   (01).json"],
			["Dev   (1)", "Dev   (1).json"],
			["Dev   (100)", "Dev   (100).json"],
			[".json (2)", "_json (2).json"],
			["Dev.json (01)", "Dev.json (01).json"],
			["Dev.json (1)", "Dev.json (1).json"],
			["Dev.json (100)", "Dev.json (100).json"],
			["Dev.json (2).json", "Dev.json (2).json"],
			["Team.json   (2).json", "Team.json (2).json"],
			["Team.json.v2", "Team.json.v2.json"],
			[".json", "_json.json"],
			["CON.json", "_CON.json"],
		]) {
			const preset = { name, layout: baseLayout() };
			expect(files.write(preset)).toBe(filename);
			expect(files.list()).toContain(filename);
			expect(files.read(filename)).toEqual(preset);
		}
	});
});

test("export removes JSON on either side of a copy number without overwriting the numbered file", () => {
	for (const name of ["Dev.json (2)", "Dev.json ( 2 )", "Dev.JSON   (2)", "Dev   (2).JSON", "Dev\u2003 \u00a0(2).json"]) {
		profile(agentDir => {
			const files = presetExchange(agentDir);
			const original = { name, layout: builtins[0].layout };
			const copy = { name, layout: builtins[1].layout };
			expect(files.write(original)).toBe("Dev (2).json");
			expect(files.write(copy)).toBe("Dev (3).json");
			expect(files.read("Dev (2).json")).toEqual(original);
			expect(files.read("Dev (3).json")).toEqual(copy);
		});
	}
});

test("export numbers a JSON-suffixed preset without overwriting the plain name", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const plain = { name: "Dev", layout: builtins[0].layout };
		const suffixed = { name: "Dev.json", layout: builtins[1].layout };
		expect(files.write(plain)).toBe("Dev.json");
		expect(files.write(suffixed)).toBe("Dev (2).json");
		expect(files.list()).toContain("Dev (2).json");
		expect(files.read("Dev.json")).toEqual(plain);
		expect(files.read("Dev (2).json")).toEqual(suffixed);
	});
});

test("export keeps safe dots distinct from underscores", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const underscored = { name: "Работа 1_2", layout: builtins[0].layout };
		const dotted = { name: "Работа 1.2", layout: builtins[1].layout };
		expect(files.write(underscored)).toBe("Работа 1_2.json");
		expect(files.write(dotted)).toBe("Работа 1.2.json");
		const names = files.list();
		expect(names).toContain("Работа 1_2.json");
		expect(names).toContain("Работа 1.2.json");
		expect(files.read("Работа 1_2.json")).toEqual(underscored);
		expect(files.read("Работа 1.2.json")).toEqual(dotted);
	});
});

test("export keeps dots distinct from underscores when cleaning other characters", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const dotted = { name: "Dev: v1.2", layout: builtins[0].layout };
		const underscored = { name: "Dev: v1_2", layout: builtins[1].layout };
		expect(files.write(dotted)).toBe("Dev_ v1.2.json");
		expect(files.write(underscored)).toBe("Dev_ v1_2.json");
		const names = files.list();
		expect(names).toContain("Dev_ v1.2.json");
		expect(names).toContain("Dev_ v1_2.json");
		expect(files.read("Dev_ v1.2.json")).toEqual(dotted);
		expect(files.read("Dev_ v1_2.json")).toEqual(underscored);
	});
});

test("export preserves internal dots when cleaning leading, trailing or repeated dots", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const cases = [["Dev..v1.2", "Dev_v1.2.json"], [".v1.2", "_v1.2.json"], ["v1.2.", "v1.2_.json"]];
		for (const [name, filename] of cases) {
			expect(files.write({ name, layout: baseLayout() })).toBe(filename);
		}
		const names = files.list();
		for (const [name, filename] of cases) {
			expect(names).toContain(filename);
			expect(files.read(filename).name).toBe(name);
		}
	});
});

test("export cleans a trailing stem dot only before canonical copy numbers", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		for (const [name, filename] of [
			["Dev.", "Dev_.json"],
			["Dev. (2)", "Dev_ (2).json"],
			["Dev. (2).json", "Dev_ (3).json"],
			["Dev. (9)", "Dev_ (9).json"],
			["Dev. (9)", "Dev_ (10).json"],
			["v1.2. (99)", "v1.2_ (99).json"],
			["Dev. (100)", "Dev. (100).json"],
		]) {
			const preset = { name, layout: baseLayout() };
			expect(files.write(preset)).toBe(filename);
			expect(files.list()).toContain(filename);
			expect(files.read(filename)).toEqual(preset);
		}
	});
});

test("export skips an occupied cleaned copy number without replacing its layout", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const original = { name: "Dev_ (2)", layout: builtins[0].layout };
		const copy = { name: "Dev. (2)", layout: builtins[1].layout };
		expect(files.write(original)).toBe("Dev_ (2).json");
		expect(files.write(copy)).toBe("Dev_ (3).json");
		expect(files.list()).toEqual(["Dev_ (2).json", "Dev_ (3).json"]);
		expect(files.read("Dev_ (2).json")).toEqual(original);
		expect(files.read("Dev_ (3).json")).toEqual(copy);
	});
});

test("export still cleans unsafe dotted names", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		for (const [name, filename] of [["CON.v2", "CON_v2.json"], [".hidden", "_hidden.json"], ["a..b", "a_b.json"]]) {
			const preset = { name, layout: baseLayout() };
			expect(files.write(preset)).toBe(filename);
			expect(files.read(filename)).toEqual(preset);
		}
	});
});

test("repeated exports never replace an existing file or another export", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		mkdirSync(folder);
		writeFileSync(join(folder, "Dev.json"), "not a preset");
		const first = files.write({ name: "Dev", layout: builtins[0].layout });
		const second = files.write({ name: "Dev", layout: builtins[1].layout });
		expect(first).toBe("Dev (2).json");
		expect(second).toBe("Dev (3).json");
		expect(readFileSync(join(folder, "Dev.json"), "utf8")).toBe("not a preset");
		expect(files.read(first).layout).toEqual(builtins[0].layout);
		expect(files.read(second).layout).toEqual(builtins[1].layout);
	});
});

test("numbered export continues after the requested copy and skips occupied numbers", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const original = { name: "Dev (2).json", layout: builtins[0].layout };
		const next = { name: original.name, layout: builtins[1].layout };
		expect(files.write(original)).toBe("Dev (2).json");
		expect(files.write(next)).toBe("Dev (3).json");
		expect(files.write(next)).toBe("Dev (4).json");
		expect(files.read("Dev (2).json")).toEqual(original);
		expect(files.read("Dev (3).json")).toEqual(next);
		expect(files.read("Dev (4).json")).toEqual(next);
	});
});

test("numbered export replaces only the final canonical suffix and keeps filenames readable", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		for (const [name, copy] of [
			["CON (2)", "CON (3).json"], ["Dev (98)", "Dev (99).json"],
			["Dev (02)", "Dev (02) (2).json"], ["Dev (1)", "Dev (1) (2).json"], ["Dev (100)", "Dev (100) (2).json"],
			["Dev(2)", "Dev(2) (2).json"], ["(2)", "(2) (2).json"], ["Dev (2) v", "Dev (2) v (2).json"],
			["Dev ( 01 )", "Dev ( 01 ) (2).json"], ["Dev ( 1 )", "Dev ( 1 ) (2).json"],
			["Dev ( 100 )", "Dev ( 100 ) (2).json"], ["Dev( 2 )", "Dev( 2 ) (2).json"],
		]) {
			const preset = { name, layout: baseLayout() };
			expect(files.write(preset)).toBe(`${name}.json`);
			expect(files.write(preset)).toBe(copy);
			expect(files.list()).toContain(copy);
			expect(files.read(copy)).toEqual(preset);
		}
	});
});

test("numbered export goes straight from copy 99 to a random code", () => {
	profile(agentDir => {
		const files = presetExchange(agentDir);
		const preset = { name: "Dev (99)", layout: baseLayout() };
		expect(files.write(preset)).toBe("Dev (99).json");
		const copy = files.write(preset);
		expect(copy).toMatch(/^Dev \([0-9a-f]{8}\)\.json$/);
		expect(files.read(copy)).toEqual(preset);
	});
});

test("export fills the first gap and keeps numbered and legacy copies readable", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		const old = { name: "Dev", layout: builtins[0].layout };
		const next = { name: "Dev", layout: builtins[1].layout };
		mkdirSync(folder);
		const existing = ["Dev.json", "Dev (2).json", "Dev (4).json", "Dev (abcd1234).json"];
		for (const name of existing) writeFileSync(join(folder, name), JSON.stringify({ version: 1, ...old }));
		expect(files.write(next)).toBe("Dev (3).json");
		const names = files.list();
		for (const name of existing) {
			expect(names).toContain(name);
			expect(files.read(name)).toEqual(old);
		}
		expect(names).toContain("Dev (3).json");
		expect(files.read("Dev (3).json")).toEqual(next);
	});
});

test("export uses copy 99 before falling back to an eight-digit UUID prefix", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		const preset = { name: "Dev", layout: baseLayout() };
		files.write(preset);
		for (let n = 2; n < 99; n++) writeFileSync(join(folder, `Dev (${n}).json`), "");
		expect(files.write(preset)).toBe("Dev (99).json");
		const fallback = files.write(preset);
		expect(fallback).toMatch(/^Dev \([0-9a-f]{8}\)\.json$/);
		expect(files.read(fallback)).toEqual(preset);
		expect(files.read("Dev (99).json")).toEqual(preset);
	});
});

test("import lists originals before numbered copies, ignoring only the final JSON extension", () => {
	profile((agentDir, folder) => {
		mkdirSync(folder);
		const json = JSON.stringify({ version: 1, name: "Dev", layout: baseLayout() });
		for (const name of ["Dev (10).json", "Dev (2).json", "Dev.json", "Dev.v10.json", "Dev.v2 (2).JSON", "Dev.v2.JsOn"]) {
			writeFileSync(join(folder, name), json);
		}
		expect(presetExchange(agentDir).list()).toEqual([
			"Dev.json", "Dev (2).json", "Dev (10).json", "Dev.v2.JsOn", "Dev.v2 (2).JSON", "Dev.v10.json",
		]);
	});
});

test("import lists filenames numerically with string order for ties", () => {
	profile((agentDir, folder) => {
		mkdirSync(folder);
		const json = JSON.stringify({ version: 1, name: "Поток", layout: baseLayout() });
		for (const name of ["вариант 10.json", "вариант 2.json", "вариант 02.json"]) {
			writeFileSync(join(folder, name), json);
		}
		expect(presetExchange(agentDir).list()).toEqual(["вариант 02.json", "вариант 2.json", "вариант 10.json"]);
	});
});

test("import skips empty files and files over 16 KiB but accepts exactly 16 KiB", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		mkdirSync(folder);
		const preset = { name: "Поток", layout: baseLayout() };
		const json = JSON.stringify({ version: 1, ...preset });
		const exact = json + " ".repeat(16 * 1024 - Buffer.byteLength(json));
		writeFileSync(join(folder, "empty.json"), "");
		writeFileSync(join(folder, "exact.json"), exact);
		writeFileSync(join(folder, "large.json"), exact + " ");
		expect(files.list()).toEqual(["exact.json"]);
		expect(files.read("exact.json")).toEqual(preset);
		expect(() => files.read("empty.json")).toThrow();
		expect(() => files.read("large.json")).toThrow();
	});
});

test("only a bounded v1 preset with section-specific options can be imported", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		mkdirSync(folder);
		const layout = baseLayout();
		const data = { version: 1, name: "Desk", layout };
		const file = join(folder, "input.json");
		for (const patch of [
			{ version: 2 }, { version: "1" }, { version: undefined }, { original: {} }, { activePreset: "Desk" },
			{ ru: "description" }, { name: "bad\x1b[2J" }, { name: "bad\u202e" }, { name: "x".repeat(33) },
			{ layout: { ...layout, preset: "custom" } }, { layout: { ...layout, leftSegments: ["unknown"] } },
			{ layout: { ...layout, rightSegments: Array(65).fill("time") } },
		]) {
			writeFileSync(file, JSON.stringify({ ...data, ...patch }));
			expect(() => files.read("input.json")).toThrow();
		}
		for (const segmentOptions of [
			{ model: { showSeconds: true } }, { git: { maxLength: 4 } }, { pi: { custom: false } },
			{ status: {} }, { time: { format: "bad" } }, { path: { maxLength: 0 } }, { usage: { showResetCredits: 1 } },
		]) {
			writeFileSync(file, JSON.stringify({ ...data, layout: { ...layout, segmentOptions } }));
			expect(() => files.read("input.json")).toThrow();
		}
		const invalidUtf8 = Buffer.from(JSON.stringify(data));
		invalidUtf8[invalidUtf8.indexOf("Desk")] = 0xff;
		for (const text of ["{broken", invalidUtf8, " ".repeat(16 * 1024) + JSON.stringify(data)]) {
			writeFileSync(file, text);
			expect(() => files.read("input.json")).toThrow();
		}
		expect(() => files.write({ name: "bad\nname", layout })).toThrow();
		const wrong = { ...layout, segmentOptions: { git: { showBranch: true, showProvider: false } } };
		expect(() => files.write({ name: "Desk", layout: wrong })).toThrow();
		expect(() => files.write({ name: "Desk", layout: { ...layout, leftSegments: Array(65).fill("git") } })).toThrow();
		expect(readdirSync(folder)).toEqual(["input.json"]);
	});
});

function picker(agentDir: string) {
	const dialog = new LibraryDialogs(presetExchange(agentDir));
	const selected = builtins[0];
	dialog.start("i", selected, false);
	return {
		press: (key: string) => dialog.answer(key, undefined, [], selected, selected.layout),
		view(lang: 0 | 1, columns = 32, rows = 4) {
			const lines = dialog.render(selected, false, lang, columns, rows);
			expect(lines.length).toBeLessThanOrEqual(rows);
			for (const line of lines) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(columns);
			const text = lines.join("\n").replace(/\x1b\[[\d;]*m/g, "");
			expect(text).not.toMatch(/PRIVATE|\x1b|\u202e|ENOENT|SyntaxError/);
			return text;
		},
	};
}

test("the picker explains rejected data in both languages without quoting it, then rereads the repaired selection", () => {
	profile((agentDir, folder) => {
		mkdirSync(folder);
		const file = join(folder, "B.json");
		const layout = baseLayout();
		const json = (patch: object) => JSON.stringify({ version: 1, name: "PRIVATE", layout, ...patch });
		writeFileSync(join(folder, "A.json"), json({ name: "Other" }));
		writeFileSync(file, "{broken");
		const { press, view } = picker(agentDir);
		press("down");
		for (const [data, ru, en] of [
			["{PRIVATE\x1b[2J", /Исправьте JSON/, /Fix the JSON/],
			[Buffer.from([0xff]), /Сохраните в UTF-8/, /Save as UTF-8/],
			[json({ extra: true }), /формат/, /format/],
			[json({ version: 2 }), /версия/, /version/],
			[json({ name: "PRIVATE\u202e" }), /Имя.*1–32/, /Name.*1–32/],
			[json({ layout: { ...layout, preset: "custom" } }), /раскладк/, /layout/],
			[json({ layout: { ...layout, segmentOptions: { git: { PRIVATE: true } } } }), /секци/, /section/],
			[json({ layout: { ...layout, segmentOptions: { time: { format: "PRIVATE" } } } }), /секци/, /section/],
			[json({ layout: { ...layout, leftSegments: Array(65).fill("git") } }), /64.*сторон/, /64.*side/],
			[json({ layout: { ...layout, rightSegments: Array(65).fill("git") } }), /64.*сторон/, /64.*side/],
		] as const) {
			writeFileSync(file, data);
			expect(press("enter")).toBeUndefined();
			expect(view(0)).toMatch(ru);
			expect(view(1)).toMatch(en);
			for (const lang of [0, 1] as const) {
				expect(view(lang, 22, 3)).toMatch(/^› B\.json +2\/2\n[^\n]+\nEnter .*Esc$/);
			}
		}
		for (const [data, ru, en] of [
			["", /Пустой файл.*1 Б/, /Empty file.*1 B/],
			[" ".repeat(16 * 1024 + 1), /> 16 КиБ/, /> 16 KiB/],
		] as const) {
			writeFileSync(file, data);
			expect(press("enter")).toBeUndefined();
			expect(view(0, 22, 3)).toMatch(ru);
			expect(view(1, 22, 3)).toMatch(en);
		}
		rmSync(file);
		press("enter");
		expect(view(0)).toContain("Файл недоступен");
		expect(view(1)).toContain("File unavailable");
		press("up");
		expect(view(1)).not.toContain("unavailable");
		press("down");
		writeFileSync(file, json({ name: "Fixed" }));
		press("enter");
		expect(press("enter")).toEqual({ kind: "import", index: 0, preset: { name: "Fixed", layout } });
	});
});

test("an empty picker explains eligibility without disclosing skipped files and refreshes on Enter", () => {
	profile((agentDir, folder) => {
		mkdirSync(folder);
		const file = join(folder, "PRIVATE.json");
		writeFileSync(file, "");
		const { view, press } = picker(agentDir);
		expect(view(0)).toContain("16 КиБ");
		expect(view(1)).toContain("16 KiB");
		expect(view(0, 22, 3)).toContain("statusline-presets/");
		expect(view(1, 50, 7)).toContain("omp config path");
		presetExchange(agentDir).write({ name: "Added", layout: baseLayout() });
		press("enter");
		expect(view(1)).toContain("Added.json");
	});
});

test("listing and opening accept safe leaf names only; preset titles are never paths", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		mkdirSync(folder);
		const json = JSON.stringify({ version: 1, name: "OK", layout: baseLayout() });
		writeFileSync(join(agentDir, "outside.json"), json);
		for (const name of ["Я 2.json", "А 1.json", ".hidden.json", "wrong.txt", "bad\u202e.json"]) {
			writeFileSync(join(folder, name), json);
		}
		mkdirSync(join(folder, "directory.json"));
		expect(files.list()).toEqual(["А 1.json", "Я 2.json"]);
		for (const name of ["../outside.json", "..\\outside.json", join(agentDir, "outside.json"), "./Я 2.json",
			"sub/../Я 2.json", ".hidden.json", "wrong.txt", "bad\u202e.json", "Я 2.json:stream.json", "NUL.json"]) {
			expect(() => files.read(name)).toThrow();
		}
		for (const name of ["../outside", "..\\outside", "C:drive", "CON", "LPT1.txt"]) {
			const filename = files.write({ name, layout: baseLayout() });
			expect(readdirSync(folder)).toContain(filename);
			expect(files.list()).toContain(filename);
			expect(files.read(filename).name).toBe(name);
		}
		expect(readFileSync(join(agentDir, "outside.json"), "utf8")).toBe(json);
	});
});

test("a linked preset cannot bring in a file from outside the exchange folder", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		mkdirSync(folder);
		const outside = join(agentDir, "outside.json");
		const data = JSON.stringify({ version: 1, name: "External", layout: baseLayout() });
		writeFileSync(outside, data);
		linkSync(outside, join(folder, "hard.json"));
		expect(() => files.read("hard.json")).toThrow();
		if (process.platform !== "win32") {
			const target = join(agentDir, "target.json");
			writeFileSync(target, data);
			symlinkSync(target, join(folder, "link.json"));
			expect(() => files.read("link.json")).toThrow();
		}
		expect(files.list()).toEqual([]);
		const exported = files.write({ name: "hard", layout: baseLayout() });
		expect(files.list()).toEqual([exported]);
		expect(readFileSync(outside, "utf8")).toBe(data);
	});
});

test("a redirected exchange folder cannot disclose or receive presets", () => {
	profile((agentDir, folder) => {
		const files = presetExchange(agentDir);
		const outside = join(agentDir, "other");
		mkdirSync(outside);
		writeFileSync(join(outside, "external.json"), JSON.stringify({ version: 1, name: "Other", layout: baseLayout() }));
		symlinkSync(outside, folder, process.platform === "win32" ? "junction" : "dir");
		expect(() => files.list()).toThrow();
		expect(() => files.read("external.json")).toThrow();
		expect(() => files.write(builtins[0])).toThrow();
		expect(readdirSync(outside)).toEqual(["external.json"]);
	});
});
