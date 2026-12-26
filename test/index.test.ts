import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import "@oh-my-pi/pi-coding-agent/ui/styles/status/top";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import statuslineStudio from "../index.ts";
import { fields, readLibrary, saveLibrary } from "../src/storage.ts";
import { baseLayout } from "../src/model.ts";

const esc = "\x1b", end = "\x1b[F", up = "\x1b[A";
type Overlay = { handleInput(key: string): void; render(columns: number): string[] };

function profile(dir: string) {
	const settings = Settings.isolated();
	settings.getAgentDir = () => dir;
	lookup("git.enabled")!.set(settings, false);
	lookup("statusLine.preset")!.set(settings, "minimal");
	const file = join(dir, "statusline-studio.json");
	const snapshot = () => fields.map(key => {
		const setting = lookup(`statusLine.${key}`)!;
		return [key, setting.get(settings), setting.provenance(settings)];
	});
	let handler!: (args: string, ctx: object) => Promise<void>;
	const registry = { list: () => [], get: () => undefined };
	statuslineStudio({
		pi: { settings, AgentRegistry: { global: () => registry } },
		getThinkingLevel: () => "off", on() {},
		registerCommand(_name: string, command: { handler: typeof handler }) { handler = command.handler; },
	} as unknown as ExtensionAPI);
	function open() {
		let overlay!: Overlay;
		let onRender: (() => void) | undefined;
		const errors: string[] = [];
		const size = { columns: 120, rows: 32 };
		const done = handler("en", {
			hasUI: true, cwd: dir, agent: { id: "one", kind: "main" }, isIdle: () => true,
			getAsyncJobSnapshot: () => undefined, getContextUsage: () => undefined,
			sessionManager: {
				getSessionId: () => "one", getSessionName: () => "Test", getBranch: () => [],
				getUsageStatistics: () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }),
			},
			ui: {
				theme: currentTheme(),
				notify(text: string, level: string) { if (level !== "info") errors.push(text); },
				custom(build: (ui: object, theme: unknown, keys: unknown, finish: (value: unknown) => void) => Overlay) {
					const { promise, resolve } = Promise.withResolvers<unknown>();
					overlay = build({ size: () => size, requestRender() { onRender?.(); } }, undefined, undefined, resolve);
					return promise;
				},
			},
		});
		expect(errors).toEqual([]);
		return {
			keys(...inputs: string[]) { for (const key of inputs) overlay.handleInput(key); },
			size,
			screen: () => Bun.stripANSI(overlay.render(size.columns).join("\n")),
			async rejectedRestore() {
				const { promise, resolve } = Promise.withResolvers<void>();
				onRender = resolve;
				overlay.handleInput(" ");
				await promise;
				onRender = undefined;
			},
			async finish(...expected: string[]) { await done; expect(errors).toEqual(expected); },
		};
	}
	return { file, settings, open, snapshot, handler };
}

test("ten successful applications survive reopening; history never writes on browse, undo, or failed flush", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-journal-"));
	try {
		const { open, file, snapshot, settings } = profile(dir);
		for (let i = 0; i < 12; i++) {
			const editor = open();
			editor.keys("\x1b[Z", "\x1b[C", "\r");
			await editor.finish();
		}
		const before = readFileSync(file), native = snapshot();
		const history = readLibrary(file)!.history!;
		expect(history).toHaveLength(10);
		expect(history[0]!.layout.separator).not.toBe(history[1]!.layout.separator);
		for (const exit of [[esc], [" ", "z"]]) {
			const e = open(); e.keys("j", "\x1b[B");
			expect(e.screen()).toContain("From history");
			e.keys(...exit, esc);
			await e.finish();
			expect(readFileSync(file)).toEqual(before);
			expect(snapshot()).toEqual(native);
		}
		const rejected = open();
		const flush = settings.flush.bind(settings);
		settings.flush = async () => { settings.flush = flush; throw Error("flush rejected"); };
		rejected.keys("p"); rejected.screen();
		await rejected.rejectedRestore();
		expect(readFileSync(file)).toEqual(before);
		rejected.keys(esc, esc); await rejected.finish();
		const restore = open(); restore.keys("о", "\x1b[B", " ");
		expect(readFileSync(file)).toEqual(before);
		restore.keys("\r"); await restore.finish();
		expect(readLibrary(file)!.history).toEqual([history[1], ...history.slice(0, 9)]);
	} finally { rmSync(dir, {recursive:true, force:true}); }
});

test("adaptive metadata and favourites persist independently of global settings and swap with P", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-responsive-"));
	try {
		const { open, file, snapshot } = profile(dir);
		const native = snapshot();
		const first = open(); first.keys("k", "w", "\x1b[C", " ", "\r"); await first.finish();
		expect(snapshot()).toEqual(native);
		const applied = readLibrary(file)!;
		expect(applied.favorites).toEqual(["Orbit"]);
		expect(applied.adaptive?.threshold).toBe(91);
		const next = open(); next.keys("w"); expect(next.screen()).toContain("91 →");
		next.keys("d", "\r"); await next.finish();
		expect(readLibrary(file)?.adaptive).toBeUndefined();
		const previous = open(); previous.keys("p"); previous.screen(); previous.keys(" "); await previous.finish();
		expect(readLibrary(file)?.adaptive).toEqual(applied.adaptive);
		expect(snapshot()).toEqual(native);
	} finally { rmSync(dir, { recursive:true, force:true }); }
});

test("failed flush and failed rollback retain first recovery snapshot without adding applied history", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-uncertain-"));
	try {
		const { open, file, settings } = profile(dir);
		settings.flush = async () => { throw Error("write uncertain"); };
		const editor = open(); editor.keys("\t", " ", "\r");
		await editor.finish(expect.stringMatching(/partially applied/));
		expect(readLibrary(file)?.original.values.preset).toBe("minimal");
		expect(readLibrary(file + ".bak")?.original.values.preset).toBe("minimal");
		expect(readLibrary(file)?.history).toBeUndefined();
	} finally { rmSync(dir, {recursive:true, force:true}); }
});

test("doctor works with blocking overrides and does not print private profile values or paths", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-private-"));
	try {
		const { handler, settings, file } = profile(dir);
		lookup("statusLine.separator")!.override(settings, "slash");
		const messages: string[] = [];
		await handler("doctor", {hasUI:true, mode:"test", ui:{notify:(text:string)=>messages.push(text)}});
		const report = messages.join("\n");
		expect(report).toMatch(/OMP \d+\.\d+\.\d+/);
		expect(report).toContain("separator");
		expect(report).not.toContain("slash");
		expect(report).not.toContain(dir);
		writeFileSync(file + ".bak", "{}");
		await handler("doctor", {hasUI:true, mode:"test", ui:{notify:(text:string)=>messages.push(text)}});
		expect(messages.at(-1)).toContain("/statusline recover");
		expect(readLibrary(file)).toBeUndefined();
	} finally { rmSync(dir, { recursive:true, force:true }); }
});

test("previous profile line follows the active directory on reopen and rejects a switch before Space", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-switch-"));
	try {
		const other = mkdtempSync(join(dir, "other-"));
		const { open, settings, snapshot, file } = profile(dir);
		const original = { values: { ...baseLayout(), preset: "minimal" as const }, assigned: [] };
		const files = [file, join(other, "statusline-studio.json")];
		for (const [i, path] of files.entries()) {
			await saveLibrary(path, undefined, { version: 1, lang: "en", original, presets: [],
				previous: { snapshot: original, showZeros: true, zeroColor: i ? "warning" : "success" } });
		}
		const contents = () => files.flatMap(path => [readFileSync(path), readFileSync(path + ".bak")]);
		const before = contents(), native = snapshot();
		settings.getAgentDir = () => other;
		const selected = open();
		selected.keys("p");
		selected.size.rows = 7;
		const view = selected.screen();
		expect(view).toContain("Dim → Warning");
		expect(view).not.toContain("Success");
		expect(view).toContain("Space Restore");
		settings.getAgentDir = () => dir;
		selected.keys(" ");
		await selected.finish(expect.stringMatching(/profile changed/i));
		const reopened = open();
		reopened.keys("p");
		expect(reopened.screen()).toContain("Dim → Success");
		expect(reopened.screen()).not.toContain("Warning");
		settings.getAgentDir = () => other;
		expect(reopened.screen()).not.toContain("Space Restore");
		reopened.keys(esc);
		await reopened.finish(expect.stringMatching(/profile changed/i));
		expect(contents()).toEqual(before);
		expect(snapshot()).toEqual(native);
	} finally { rmSync(dir, { recursive: true }); }
});

test("previous profile line blocks Space on resize before the next render", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-resize-"));
	try {
		const { open, file } = profile(dir);
		const original = { values: { ...baseLayout(), preset: "minimal" as const }, assigned: [] };
		await saveLibrary(file, undefined, { version: 1, lang: "en", original, presets: [],
			previous: { snapshot: original, showZeros: true } });
		const before = readFileSync(file);
		for (const size of [{ columns: 12 }, { rows: 2 }]) {
			const editor = open();
			editor.keys("p");
			expect(editor.screen()).toContain("Space Restore");
			Object.assign(editor.size, size);
			editor.keys(" ");
			expect(editor.screen()).not.toContain("Space Restore");
			editor.keys(esc, esc);
			await editor.finish();
			expect(readFileSync(file)).toEqual(before);
		}
	} finally { rmSync(dir, { recursive: true }); }
});
test("previous profile line survives reopening, library edits and Esc, restores exact settings and stays profile-local", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-profile-"));
	try {
		const a = profile(dir), b = profile(mkdtempSync(join(dir, "other-")));
		const native = a.snapshot();
		let editor = a.open();
		editor.keys("\t", " ", "\t", end, " ", up, " ", "\r");
		await editor.finish();
		const first = a.snapshot();
		expect(first).not.toEqual(native);
		expect(readLibrary(a.file)?.showZeros).toBe(true);
		expect(readLibrary(a.file)?.zeroColor).toBe("accent");
		editor = a.open();
		editor.keys("\t", " ", "\t", end, " ", up, " ", "\r");
		await editor.finish();
		const second = a.snapshot();
		expect(second).not.toEqual(first);
		const applied = readLibrary(a.file)!;
		expect(applied.previous).toMatchObject({ showZeros: true, zeroColor: "accent" });
		editor = a.open();
		editor.keys("s", ..."Keep", "\r", esc, "\x1b[B", "\r");
		await editor.finish();
		expect(readLibrary(a.file)?.previous).toEqual(applied.previous);
		const unchanged = [readFileSync(a.file), readFileSync(a.file + ".bak")];
		editor = a.open();
		editor.keys("p");
		expect(editor.screen()).toContain("Zero counters");
		editor.keys(esc, esc);
		await editor.finish();
		expect([readFileSync(a.file), readFileSync(a.file + ".bak")]).toEqual(unchanged);
		expect(a.snapshot()).toEqual(second);
		const other = b.open();
		other.keys("p");
		expect(other.screen()).not.toContain("Previous");
		other.keys(esc);
		await other.finish();
		expect(readLibrary(b.file)).toBeUndefined();
		editor = a.open();
		editor.keys("з");
		expect(editor.screen()).toContain("Restore");
		editor.keys(" ");
		await editor.finish();
		expect(a.snapshot()).toEqual(first);
		expect(readLibrary(a.file)).toMatchObject({ showZeros: true, zeroColor: "accent", original: applied.original,
			presets: [{ name: "Keep" }], previous: { showZeros: false, zeroColor: "success" } });
		expect(b.snapshot()).toEqual(native);
		editor = a.open();
		editor.keys("r", " ");
		await editor.finish();
		expect(a.snapshot()).toEqual(native);
	} finally { rmSync(dir, { recursive: true }); }
});

test("previous profile line rejects stale settings, stale library and failed flush without losing history", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-conflict-"));
	try {
		const { file, open, snapshot, settings } = profile(dir);
		const native = snapshot();
		const first = open();
		first.keys("\t", " ", "\r");
		await first.finish();
		const library = readLibrary(file)!;
		expect(library.previous?.snapshot).toEqual(library.original);
		for (const conflict of ["library", "settings", "flush"]) {
			const editor = open();
			editor.keys("p");
			expect(editor.screen()).toContain("Restore");
			if (conflict === "library") await saveLibrary(file, library, { ...library, lang: "ru" });
			if (conflict === "settings") lookup("statusLine.transparent")!.set(settings, true);
			if (conflict === "flush") {
				const flush = settings.flush.bind(settings);
				settings.flush = async () => { settings.flush = flush; throw new Error("test flush failed"); };
			}
			const before = snapshot(), current = readFileSync(file), backup = readFileSync(file + ".bak");
			await editor.rejectedRestore();
			expect(editor.screen()).toContain(conflict === "library" ? "Library or backup changed" :
				conflict === "settings" ? "Settings changed" : "test flush failed");
			editor.keys(esc, esc);
			await editor.finish();
			expect(snapshot()).toEqual(before);
			expect(readFileSync(file)).toEqual(current);
			expect(readFileSync(file + ".bak")).toEqual(backup);
		}
		const restore = open();
		restore.keys("p");
		expect(restore.screen()).toContain("Restore");
		restore.keys(" ");
		await restore.finish();
		expect(snapshot()).toEqual(native);
	} finally { rmSync(dir, { recursive: true }); }
});

test("previous profile line swaps zero-only changes even without an OMP layout write", async () => {
	const dir = mkdtempSync(join(tmpdir(), "studio-zeros-"));
	try {
		const { file, open, snapshot } = profile(dir);
		const before = snapshot();
		const edit = open();
		edit.keys("\x1b[Z", end, " ", up, " ", "\r");
		await edit.finish();
		for (const visible of [false, true]) {
			const editor = open();
			editor.keys("p");
			expect(editor.screen()).toContain("Zero counters");
			editor.keys(" ");
			await editor.finish();
			const library = readLibrary(file)!;
			expect(!!library.showZeros).toBe(visible);
			expect(library.zeroColor).toBe(visible ? "accent" : undefined);
			expect(library.previous?.showZeros).toBe(!visible);
			expect(snapshot()).toEqual(before);
		}
	} finally { rmSync(dir, { recursive: true }); }
});
