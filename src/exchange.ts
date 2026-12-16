import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, unlinkSync, writeFileSync, type Stats } from "node:fs";
import { join, resolve } from "node:path";
import { graphemes, validName, type Layout, type Preset } from "./model.ts";
import { assertLayout } from "./storage.ts";

const maxBytes = 16 * 1024;
const maxPerSide = 64;
const maxBaseBytes = 255 - "_ (12345678).json".length;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const filenameOrder = new Intl.Collator("en", { numeric: true });
const copySuffix = / \( *([2-9]|[1-9]\d) *\)$/;

function filenameStem(title: string): string {
	const extension = /\s*\.json$/i;
	const stripped = title.replace(extension, "") || title;
	const suffix = copySuffix.exec(stripped);
	if (!suffix) return stripped;
	const stem = stripped.slice(0, suffix.index).replace(/ +$/, "");
	const base = stripped === title ? stem.replace(extension, "") || stem : stem;
	return base.replace(/\.+$/, "_") + ` (${suffix[1]})`;
}

// Storage also accepts OMP snapshots. A portable layout has no preset selector
// and each section supports only its own options, even for boolean values.
type Options = Required<Layout["segmentOptions"]>;
const optionKeys = {
	model: { showThinkingLevel: true, showProvider: true, display: true, maxLength: true },
	path: { maxLength: true, abbreviate: true, truncate: true, stripWorkPrefix: true },
	git: { showBranch: true, showStaged: true, showUnstaged: true, showUntracked: true },
	time: { format: true, showSeconds: true },
	pi: { showProfile: true },
	usage: { showResetCredits: true },
} satisfies { [K in keyof Options]: Record<keyof Options[K], true> };

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error("Invalid preset exchange data or path");
}

function checkedPreset(name: unknown, layout: unknown): Preset {
	check(typeof name === "string" && validName(name));
	assertLayout(layout);
	check(!Object.hasOwn(layout, "preset"));
	for (const side of [layout.leftSegments, layout.rightSegments]) {
		check(side.length <= maxPerSide && Object.keys(side).length === side.length);
	}
	for (const [section, options] of Object.entries(layout.segmentOptions)) {
		check(Object.hasOwn(optionKeys, section));
		const allowed = optionKeys[section as keyof Options];
		check(Object.keys(options).every(key => Object.hasOwn(allowed, key)));
	}
	return { name, layout };
}

const device = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i;
function safeFilename(filename: string): boolean {
	if (typeof filename !== "string" || device.test(filename) || filename.includes("..")) return false;
	return /^[\p{L}\p{M}\p{N}_()-][\p{L}\p{M}\p{N}_(). -]*\.json$/iu.test(filename);
}

function regular(file: Stats | undefined): file is Stats {
	return !!file && file.isFile() && !file.isSymbolicLink() && file.nlink === 1;
}

function directory(path: string, create: boolean): boolean {
	let dir = lstatSync(path, { throwIfNoEntry: false });
	if (!dir) {
		if (!create) return false;
		try { mkdirSync(path, { mode: 0o700 }); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		dir = lstatSync(path);
	}
	check(dir.isDirectory() && !dir.isSymbolicLink());
	return true;
}

function readJson(path: string): unknown {
	const before = lstatSync(path);
	check(regular(before));
	const fd = openSync(path, process.platform === "win32" ? "r" : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const file = fstatSync(fd);
		check(regular(file) && file.dev === before.dev && file.ino === before.ino && file.size <= maxBytes);
		// Bound the read itself, even if the file grows after fstat.
		const bytes = Buffer.allocUnsafe(file.size + 1);
		let length = 0;
		while (length < bytes.length) {
			const n = readSync(fd, bytes, length, bytes.length - length, null);
			if (!n) break;
			length += n;
		}
		check(length === file.size);
		return JSON.parse(utf8.decode(bytes.subarray(0, length)));
	} finally { closeSync(fd); }
}

export function presetExchange(agentDir: string) {
	const profile = resolve(agentDir);
	const folder = join(profile, "statusline-presets");

	const ready = (create = false) => directory(profile, create) && directory(folder, create);

	return {
		list(): string[] {
			if (!ready()) return [];
			return readdirSync(folder).filter(name => {
				if (!safeFilename(name)) return false;
				const file = lstatSync(join(folder, name), { throwIfNoEntry: false });
				return regular(file) && file.size > 0 && file.size <= maxBytes;
			}).sort((a, b) => filenameOrder.compare(a.slice(0, -".json".length), b.slice(0, -".json".length))
				|| (a < b ? -1 : a > b ? 1 : 0));
		},
		read(filename: string): Preset {
			check(safeFilename(filename) && ready());
			const data = readJson(join(folder, filename));
			check(data && typeof data === "object" && "version" in data && data.version === 1
				&& "name" in data && "layout" in data && Object.keys(data).length === 3);
			return checkedPreset(data.name, data.layout);
		},
		write({ name, layout }: Preset): string {
			const data = JSON.stringify({ version: 1, ...checkedPreset(name, layout) }, null, 2) + "\n";
			check(Buffer.byteLength(data) <= maxBytes && ready(true));
			const title = name.normalize("NFC").trim().replace(/\p{Zs}/gu, " ");
			let base = filenameStem(title).replace(/(?:[#*][\uFE0E\uFE0F]?\u20E3|[^\p{L}\p{M}\p{N}_(). -][\uFE0E\uFE0F]*)+/gu, "_");
			if (Buffer.byteLength(base) > maxBaseBytes) {
				let bytes = 0;
				let end = 0;
				for (const { segment } of graphemes.segment(base)) {
					bytes += Buffer.byteLength(segment);
					if (bytes > maxBaseBytes) break;
					end += segment.length;
				}
				const suffix = copySuffix.exec(base);
				if (suffix) {
					const stem = base.slice(0, Math.min(end, suffix.index)).trimEnd().replace(/\.+$/, "_");
					base = (stem || "_") + suffix[0];
				} else base = base.slice(0, end).trimEnd() || "_";
			}
			if (!safeFilename(base + ".json")) {
				base = base.replace(/^\.+|\.{2,}|\.$/g, "_");
				if (device.test(base)) base = base.replace(".", "_");
				if (!safeFilename(base + ".json")) base = "_" + base;
			}
			let filename = base + ".json";
			const numbered = copySuffix.exec(base);
			let copy = 2;
			if (numbered && numbered.index > 0) {
				base = base.slice(0, numbered.index);
				copy = Number(numbered[1]) + 1;
			}
			for (;; copy++) {
				let fd: number;
				const path = join(folder, filename);
				try { fd = openSync(path, "wx", 0o600); }
				catch (error) {
					if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
					const suffix = copy <= 99 ? copy : randomUUID().slice(0, 8);
					filename = `${base} (${suffix}).json`;
					continue;
				}
				let created: Stats | undefined;
				try {
					try {
						created = fstatSync(fd);
						writeFileSync(fd, data);
					} finally { closeSync(fd); }
				} catch (error) {
					const current = lstatSync(path, { throwIfNoEntry: false });
					if (created && current && current.dev === created.dev && current.ino === created.ino) unlinkSync(path);
					throw error;
				}
				return filename;
			}
		},
	};
}
