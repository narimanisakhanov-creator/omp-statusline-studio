import { Terminal } from "@xterm/headless";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ options: { installed: { type: "boolean" }, screens: { type: "boolean" } }, allowPositionals: true });
assert(positionals.length <= Number(!!values.screens), "Usage: bun scripts/pty-smoke.ts [--installed] [--screens [directory]]");
const screens = values.screens ? (positionals[0] ? resolve(positionals[0]) : mkdtempSync(join(tmpdir(), "studio-screens-"))) : undefined;
if (screens) {
	mkdirSync(screens, { recursive: true });
	console.log(`Screens: ${screens}`);
}
const windows = process.platform === "win32";
const installed = values.installed && Bun.which("omp");
if (values.installed && !installed) throw new Error("omp executable not found");
const cli = installed ? [installed] : [process.execPath, "--no-env-file", "--no-install",
	join(dirname(require.resolve("@oh-my-pi/pi-coding-agent/package.json")), "dist", "cli.js")];
const extension = resolve(import.meta.dir, "../index.ts");
const down = "\x1b[B", enter = "\r", esc = "\x1b";

async function run(lang: "ru" | "en", root: string) {
	const agent = join(root, ".omp", "agent");
	const marker = `pty${root.slice(-6)}`;
	const cwd = join(root, marker);
	mkdirSync(cwd);
	mkdirSync(agent, { recursive: true });
	const library = join(agent, "statusline-studio.json");
	// Never forward the runner's credentials, provider CLI paths or OMP profile.
	const { SystemRoot, ComSpec } = process.env;
	const proxy = "http://127.0.0.1:1";
	const env = {
		...(windows && { SystemRoot, ComSpec, APPDATA: root, LOCALAPPDATA: root }),
		PATH: [dirname(process.execPath), ...(windows ? [join(SystemRoot!, "System32")] : ["/bin", "/usr/bin"])].join(delimiter),
		HOME: root, USERPROFILE: root, TEMP: root, TMP: root, TMPDIR: root, PI_CODING_AGENT_DIR: agent,
		LANG: "en_US.UTF-8", TERM: "xterm-256color", OMP_SKIP_SETUP: "1", PI_PYTHON_SKIP_CHECK: "1",
		HTTP_PROXY: proxy, HTTPS_PROXY: proxy, BUN_CONFIG_REGISTRY: proxy,
	};
	const version = Bun.spawnSync([...cli, "--version"], { cwd, env, timeout: 15000 });
	assert.equal(version.exitCode, 0, "OMP --version failed");
	const banner = version.stdout.toString().trim();
	const actual = banner.match(/\d+\.\d+\.\d+/)?.[0];
	assert(actual, `Missing version in ${banner}`);
	if (screens) writeFileSync(join(screens, `${lang}-version.txt`), `${banner}\n`);
	console.log(`${lang}: ${banner}`);
	const term = new Terminal({ cols: 120, rows: 30, allowProposedApi: true, scrollback: 0 });
	let frame = 0;
	const child = Bun.spawn([...cli, "--no-session", "--offline", "--no-context-files", "--no-skills", "--no-rules",
		"--no-lsp", "--no-prewalk", "--no-extensions", "--trusted-extension", extension], {
		cwd, env, terminal: { cols: term.cols, rows: term.rows, data(_, bytes) { term.write(bytes, () => { frame++; }); } },
	});
	const pty = child.terminal!;
	term.onData(data => { if (!pty.closed) pty.write(data); });
	function screen() {
		const buffer = term.buffer.active;
		return Array.from({ length: term.rows }, (_, row) => {
			const line = buffer.getLine(buffer.viewportY + row)!.translateToString(true, 0, term.cols);
			// ConPTY counts emoji presentation selectors differently from xterm's default Unicode table.
			let end = line.length;
			while (Bun.stringWidth(line.slice(0, end)) > term.cols) end--;
			return line.slice(0, end).trimEnd();
		}).join("\n");
	}
	function capture(name: string) {
		if (screens) writeFileSync(join(screens, `${lang}-${name}-${term.cols}x${term.rows}.txt`), screen() + "\n");
	}
	async function expect(label: string, match: (text: string) => boolean, action?: string | [number, number]) {
		let last = frame;
		if (typeof action === "string") pty.write(action);
		else if (action) {
			term.resize(...action);
			pty.resize(...action);
		}
		const deadline = Date.now() + (action ? 6000 : 45000);
		while (child.exitCode === null && Date.now() < deadline) {
			await Bun.sleep(50);
			if (frame === last) continue;
			last = frame;
			if (match(screen())) {
				await Bun.sleep(100);
				if (match(screen())) return;
			}
		}
		capture("failure");
		throw new Error(`${lang}: ${label} (exit: ${child.exitCode})\n${screen()}`);
	}
	const ru = lang === "ru";
	const draft = ru ? "Черновик" : "Draft";
	const editor = (text: string) => text.includes(draft) && text.includes("Forge") && text.includes("Enter");
	const status = (text: string) => !text.includes(draft) && text.includes(marker);
	async function open() {
		const command = `/statusline ${lang}`;
		await expect("type command", text => text.includes(command), command);
		await expect("open Studio", editor, enter);
	}
	try {
		await expect("initial prompt", status);
		capture("prompt");
		await open();
		capture("editor");
		for (const size of [[78, 20], [40, 9], [120, 30]] as const) {
			await expect("resize Studio", editor, [...size]);
			capture("editor");
			await expect("context help", text => text.includes(ru ? "Справка" : "Help") && !text.includes("Relay"), "?");
			capture("help");
			await expect("leave help", editor, esc);
		}
		await expect("diagnostics", text => text.includes(ru ? "Диагностика" : "Diagnostics") && text.includes("OMP "), "g");
		capture("diagnostics");
		assert.equal(screen().match(/\bOMP (\d+\.\d+\.\d+)\b/)?.[1], actual, `Diagnostics version differs from ${banner}`);
		await expect("leave diagnostics", editor, esc);
		await expect("select Focus", text => /›\s+Focus/.test(text), down);
		await expect("select Forge", text => /›\s+Forge/.test(text), down);
		await expect("load Forge", text => text.includes(`${draft}*`) && /Enter\s+Forge/.test(text), " ");
		await expect("apply Forge", text => status(text) && text.includes("Forge"), enter);
		const saved = readFileSync(library, "utf8");
		const applied = JSON.parse(saved);
		assert.equal(applied.activePreset, "Forge");
		assert.equal(applied.lang, lang);
		await open();
		assert.match(screen(), ru ? /Профиль: Forge/ : /Profile: Forge/);
		capture("reopen");
		await expect("cancel", status, esc);
		assert.equal(readFileSync(library, "utf8"), saved);
		await open();
		await expect("choose Focus below 90", text => text.includes("< 90") && text.includes("Focus") && text.includes("≥ 90"), "w");
		capture("threshold");
		await expect("stage adaptive", text => editor(text) && text.includes(`${draft}*`), " ");
		await expect("apply adaptive", text => status(text) && JSON.parse(readFileSync(library, "utf8")).adaptive?.threshold === 90, enter);
		const state = readFileSync(library, "utf8");
		const config = join(agent, "config.yml");
		const wide = readFileSync(config, "utf8");
		const modified = statSync(config).mtimeMs;
		for (const [step, cols] of [89, 90, 89].entries()) {
			await expect(`adaptive ${cols}`, text => text.includes("no-model") && text.includes(marker) === (cols === 90), [cols, 20]);
			capture(`adaptive-${step}`);
			assert.equal(readFileSync(config, "utf8"), wide, "resize changed the OMP profile");
			assert.equal(statSync(config).mtimeMs, modified, "resize rewrote the OMP profile");
			assert.equal(readFileSync(library, "utf8"), state, "resize rewrote the library");
		}
		await open();
		await expect("saved breakpoint", text => text.includes("< 90") && text.includes("≥ 90") && text.includes(ru ? "Текущая" : "Current"), "w");
		await expect("leave breakpoint", editor, esc);
		await expect("applied history", text => text.includes(ru ? "История" : "History") && text.includes("1/2"), "j");
		capture("history");
		await expect("leave history", editor, esc);
		await expect("cancel at narrow width", text => !text.includes(draft) && text.includes("no-model") && !text.includes(marker), esc);
		assert.equal(readFileSync(library, "utf8"), state, "viewing adaptive settings or history wrote the library");
		assert.equal(statSync(config).mtimeMs, modified, "viewing history wrote the profile");
	} finally {
		if (child.exitCode === null) {
			if (windows) {
				const stop = Bun.spawnSync([join(SystemRoot!, "System32", "taskkill.exe"), "/pid", String(child.pid), "/t", "/f"], { timeout: 5000 });
				if (stop.exitCode !== 0) child.kill("SIGKILL");
			} else child.kill("SIGKILL");
		}
		await child.exited;
		pty.close();
		term.dispose();
	}
}

for (const lang of ["en", "ru"] as const) {
	const root = mkdtempSync(join(tmpdir(), "studio-pty-"));
	try { await run(lang, root); }
	finally {
		// ConPTY and native DLL handles can outlive the child's exit event.
		for (let retry = 0; ; retry++) {
			try {
				await rm(root, { recursive: true, force: true });
				break;
			} catch (error) {
				if (!windows || retry >= 10 || !["EPERM", "EBUSY", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code!)) throw error;
				await Bun.sleep(250);
			}
		}
	}
	console.log(`${lang}: OK`);
}
