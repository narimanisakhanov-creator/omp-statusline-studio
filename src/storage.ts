import { closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import type { LineState } from "./comparison.ts";
import { builtins } from "./presets.ts";
import { baseLayout, gauges, segments, separators, validName, type Lang, type Layout, type Preset } from "./model.ts";

// Native OMP preset groups. Their inactive custom lists are NOT what the user sees.
import { STATUS_LINE_PRESETS as native } from "@oh-my-pi/pi-coding-agent/modes/view-model/status-line/presets";
const standard = baseLayout();

export type Values = Omit<Layout, "adaptive"> & { preset: keyof typeof native | "custom" };
export type Field = keyof Values;
export const fields = [...Object.keys(standard), "preset"] as Field[];
export interface Snapshot { values: Values; assigned: Field[] }
interface ZeroSettings {
	showZeros?: boolean;
	zeroColor?: "accent" | "success" | "warning";
}
type Adaptive = NonNullable<Layout["adaptive"]> & { wide: Layout };
export interface Library extends ZeroSettings {
	version: 1;
	lang: Lang;
	presets: Preset[];
	favorites?: string[];
	history?: LineState[];
	adaptive?: Adaptive;
	original: Snapshot;
	activePreset?: string;
	// Unlike legacy v1 files with no name, an explicit unlink must not infer an alias.
	detached?: true;
	// Keep native presets and explicit vs inherited settings, not just the visible draft.
	previous?: { snapshot: Snapshot; showZeros: boolean; zeroColor?: ZeroSettings["zeroColor"]; adaptive?: Adaptive };
}

export function initialDraft({ values }: Snapshot): Layout {
	const { preset, ...draft } = values;
	if (preset === "custom") return structuredClone(draft);
	const { leftSegments, rightSegments, segmentOptions = {} } = native[preset];
	// ui/status/segments is not bundled for extensions. Match effectiveStatusSettings
	// while keeping both the SDK's preset and the snapshot isolated from edits.
	const options = structuredClone(draft.segmentOptions);
	for (const id of Object.keys(segmentOptions) as (keyof Layout["segmentOptions"])[]) {
		options[id] = { ...segmentOptions[id], ...options[id] };
	}
	return { ...draft, leftSegments: [...leftSegments], rightSegments: [...rightSegments], segmentOptions: options };
}

export function applyDraft(before: Snapshot, layout: Layout): Snapshot {
	assertLayout(layout);
	// Native presets expand into a visible draft, not the stored custom lists.
	const { adaptive: _, ...wide } = layout;
	if (equal(wide, initialDraft(before))) return before;
	const values: Values = { ...wide, preset: "custom" };
	return { values, assigned: fields.filter(key => before.assigned.includes(key) || !equal(before.values[key], values[key])) };
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
class InvalidData extends Error {}
function guard(test: unknown): asserts test {
	if (!test) throw new InvalidData("Invalid Statusline Studio data / Некорректные данные Statusline Studio");
}

type Options = Required<Layout["segmentOptions"]>;
const optionKeys = {
	model: { showThinkingLevel: true, showProvider: true, display: true, maxLength: true },
	path: { maxLength: true, abbreviate: true, truncate: true, stripWorkPrefix: true },
	git: { showBranch: true, showStaged: true, showUnstaged: true, showUntracked: true },
	time: { format: true, showSeconds: true },
	pi: { showProfile: true },
	usage: { showResetCredits: true },
} satisfies { [K in keyof Options]: Record<keyof Options[K], true> };

const enumOptions: Record<string, string[]> = {
	"time.format": ["12h", "24h"], "model.display": ["id", "name", "full"], "path.truncate": ["start", "end"],
};

export class InvalidOptions extends InvalidData {}

function validOptions(data: unknown): boolean {
	if (!record(data)) return false;
	for (const [section, options] of Object.entries(data)) {
		if (!record(options) || !Object.hasOwn(optionKeys, section)) return false;
		const allowed = optionKeys[section as keyof Options];
		for (const [key, value] of Object.entries(options)) {
			if (!Object.hasOwn(allowed, key)) return false;
			const choices = enumOptions[`${section}.${key}`];
			if (choices ? typeof value !== "string" || !choices.includes(value)
				: key === "maxLength" ? typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0
				: typeof value !== "boolean") return false;
		}
	}
	return true;
}

function checkLayout(layout: unknown, extra?: "preset" | "adaptive") {
	guard(record(layout) && Object.keys(layout).every(key => Object.hasOwn(standard, key) || key === extra));
	for (const list of [layout.leftSegments, layout.rightSegments]) {
		guard(Array.isArray(list));
		for (const id of list) guard(typeof id === "string" && Object.hasOwn(segments, id));
	}
	guard(separators.some(s => s === layout.separator) && gauges.some(g => g === layout.contextLine));
	for (const key of ["sessionAccent", "showHookStatus", "compactThinkingLevel", "transparent"]) guard(typeof layout[key] === "boolean");
	if (!validOptions(layout.segmentOptions)) throw new InvalidOptions("Invalid segment options / Некорректные параметры секций");
	if (extra === "adaptive" && layout.adaptive !== undefined) checkAdaptive(layout.adaptive, false);
}

function checkAdaptive(value: unknown, stored: boolean) {
	guard(record(value) && Object.keys(value).length === (stored ? 3 : 2));
	const { threshold, narrow, wide } = value;
	guard(typeof threshold === "number" && Number.isInteger(threshold) && threshold >= 40 && threshold <= 240);
	checkLayout(narrow);
	if (stored) checkLayout(wide);
}

export function assertLayout(layout: unknown): asserts layout is Layout {
	checkLayout(layout, "adaptive");
}

export function validate(snapshot: unknown): asserts snapshot is Snapshot {
	guard(record(snapshot) && Object.keys(snapshot).length === 2 && record(snapshot.values));
	const preset = snapshot.values.preset;
	checkLayout(snapshot.values, "preset");
	guard(typeof preset === "string" && (preset === "custom" || Object.hasOwn(native, preset)));
	guard(Array.isArray(snapshot.assigned) && snapshot.assigned.length <= fields.length);
	for (const key of snapshot.assigned) guard(fields.includes(key));
	guard(new Set(snapshot.assigned).size === snapshot.assigned.length);
}

function checkZeroSettings(data: ZeroSettings) {
	guard(data.showZeros === undefined || typeof data.showZeros === "boolean");
	guard(data.zeroColor === undefined || data.zeroColor === "accent" || data.zeroColor === "success" || data.zeroColor === "warning");
}

function checkLibrary(data: Library) {
	guard(record(data) && data.version === 1 && (data.lang === "ru" || data.lang === "en"));
	guard(Object.keys(data).every(key => ["version", "lang", "original", "presets", "activePreset", "detached", "showZeros", "zeroColor", "previous", "adaptive", "history", "favorites"].includes(key)));
	validate(data.original);
	guard(data.activePreset === undefined || (typeof data.activePreset === "string" && validName(data.activePreset)));
	guard(data.detached === undefined || (data.detached === true && data.activePreset === undefined));
	checkZeroSettings(data);
	if (data.adaptive !== undefined) checkAdaptive(data.adaptive, true);
	if (data.history !== undefined) {
		guard(Array.isArray(data.history) && data.history.length <= 10);
		for (const entry of data.history) {
			guard(record(entry) && typeof entry.showZeros === "boolean");
			guard(Object.keys(entry).every(key => key === "layout" || key === "showZeros" || key === "zeroColor"));
			checkZeroSettings(entry);
			assertLayout(entry.layout);
		}
	}
	if (data.previous !== undefined) {
		guard(record(data.previous) && typeof data.previous.showZeros === "boolean");
		guard(Object.keys(data.previous).every(key => ["snapshot", "showZeros", "zeroColor", "adaptive"].includes(key)));
		if (data.previous.adaptive !== undefined) checkAdaptive(data.previous.adaptive, true);
		validate(data.previous.snapshot);
		checkZeroSettings(data.previous);
	}
	guard(Array.isArray(data.presets) && data.presets.length <= 100);
	for (const p of data.presets) {
		guard(record(p) && Object.keys(p).length === 2 && typeof p.name === "string" && validName(p.name));
		assertLayout(p.layout);
	}
	if (data.favorites !== undefined) {
		guard(Array.isArray(data.favorites) && data.favorites.length <= builtins.length + data.presets.length);
		const names = new Set(builtins.map(p => p.name));
		for (const p of data.presets) names.add(p.name);
		for (const name of data.favorites) guard(names.delete(name));
	}
}

// Keep the pre-migration generation for conflict detection: different v1 files
// can have identical names after migration. Never serialize this bookkeeping.
const migratedFrom = new WeakMap<Library, Buffer>();

function resolveNames(data: Library): Library {
	const seen = new Set(builtins.map(p => p.name.toLowerCase()));
	let reserved: Set<string> | undefined;
	let presets: Preset[] | undefined;
	for (const [index, preset] of data.presets.entries()) {
		const key = preset.name.toLowerCase();
		if (!seen.has(key)) {
			seen.add(key);
			continue;
		}
		// Reserve even later names before generating a suffix for a collision.
		reserved ??= new Set(data.presets.map(p => p.name.toLowerCase()));
		presets ??= data.presets.slice();
		const chars = Array.from(preset.name);
		for (let copy = 2; ; copy++) {
			const suffix = ` (${copy})`;
			const name = chars.slice(0, 32 - suffix.length).join("").trimEnd() + suffix;
			const folded = name.toLowerCase();
			if (reserved.has(folded) || seen.has(folded)) continue;
			seen.add(folded);
			presets[index] = { name, layout: preset.layout };
			break;
		}
	}
	if (!presets) return data;
	const result = { ...data, presets };
	// Match the editor: the first exact saved name takes precedence over a built-in.
	const aliases = new Map<string, string>();
	for (const [index, { name }] of data.presets.entries()) {
		if (!aliases.has(name)) aliases.set(name, presets[index]!.name);
	}
	if (data.activePreset) result.activePreset = aliases.get(data.activePreset) ?? data.activePreset;
	if (data.favorites) result.favorites = data.favorites.map(name => aliases.get(name) ?? name);
	return result;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

function readBytes(path: string): Buffer | undefined {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return;
	if (!stat.isFile()) throw new Error("Expected a regular library file / Ожидается обычный файл библиотеки");
	return readFileSync(path);
}

function decode(bytes: Buffer): Library {
	let data: Library;
	try { data = JSON.parse(utf8.decode(bytes)); }
	catch (cause) { throw new InvalidData("Damaged library / Библиотека повреждена", { cause }); }
	if (record(data) && Object.hasOwn(data, "version") && data.version !== 1) {
		throw new Error("Unsupported library version / Неподдерживаемая версия библиотеки");
	}
	checkLibrary(data);
	const resolved = resolveNames(data);
	if (resolved !== data) migratedFrom.set(resolved, bytes);
	return resolved;
}

function decodeBackup(bytes: Buffer): Library {
	try { return decode(bytes); }
	catch (cause) {
		throw new Error("Invalid or unsupported .bak. Move it to a safe place before saving. / Повреждённая или неподдерживаемая .bak. Перед сохранением перенесите её в безопасное место.", { cause });
	}
}

export function readLibrary(path: string): Library | undefined {
	const bytes = readBytes(path);
	return bytes && decode(bytes);
}

function lockLibrary(path: string) {
	const lock = path + ".lock";
	let fd: number;
	try { fd = openSync(lock, "wx", 0o600); }
	catch (cause) {
		if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
		throw new Error("Library is locked. Retry later. / Библиотека занята. Повторите позже.", { cause });
	}
	return () => {
		try { closeSync(fd); } finally { unlinkSync(lock); }
	};
}

function atomicWrite(path: string, bytes: Buffer) {
	const tmp = path + "." + randomUUID();
	const fd = openSync(tmp, "wx", 0o600);
	try {
		try { writeFileSync(fd, bytes); } finally { closeSync(fd); }
		renameSync(tmp, path);
	} catch (error) {
		unlinkSync(tmp);
		throw error;
	}
}

function conflict(): never {
	throw new Error("Library or backup changed. Reopen /statusline. / Библиотека или копия изменилась. Откройте /statusline заново.");
}

function unchanged(path: string, expected: Buffer | undefined) {
	const actual = readBytes(path);
	if (expected ? !actual?.equals(expected) : actual !== undefined) conflict();
}

/** Only undo our own writes, never a concurrent external edit. */
function replace(path: string, before: Buffer | undefined, next: Buffer) {
	if (before?.equals(next)) return;
	atomicWrite(path, next);
	return () => {
		unchanged(path, next);
		if (before) atomicWrite(path, before);
		else unlinkSync(path);
	};
}

/** Keep the original snapshot on disk and the lock held until OMP finishes flushing. */
export async function saveLibrary(path: string, previous: Library | undefined, state: Library, write?: () => Promise<void>, confirmed?: () => Library | undefined): Promise<void> {
	checkLibrary(state);
	state = resolveNames(state);
	const unlock = lockLibrary(path);
	try {
		const current = readBytes(path);
		const loaded = current && decode(current);
		const source = previous && migratedFrom.get(previous);
		if (!equal(previous, loaded) || (source ? !current?.equals(source) : loaded && migratedFrom.has(loaded))) conflict();
		const backup = readBytes(path + ".bak");
		if (backup) {
			decodeBackup(backup);
			if (!current) throw new Error("Missing library. Run /statusline recover. / Библиотека отсутствует. Выполните /statusline recover.");
		}
		const next = current && !source && equal(previous, state) ? current : Buffer.from(JSON.stringify(state, null, 2) + "\n");
		const nextBackup = backup && current?.equals(next) ? backup : current ?? next;
		const undoBackup = replace(path + ".bak", backup, nextBackup);
		let undoFile: (() => void) | undefined;
		try {
			undoFile = replace(path, current, next);
			if (write) await write();
		} catch (error) {
			try {
				undoFile?.();
				undoBackup?.();
			} catch (rollback) {
				throw new AggregateError([error, rollback], "Save failed; rollback incomplete. Check the library and .bak. / Ошибка сохранения, откат неполный. Проверьте библиотеку и .bak.");
			}
			throw error;
		}
		if (write) {
			unchanged(path, next);
			unchanged(path + ".bak", nextBackup);
			// The host has flushed. A history failure must not roll back the committed state.
			const final = confirmed?.();
			if (final !== undefined) {
				checkLibrary(final);
				replace(path, next, Buffer.from(JSON.stringify(resolveNames(final), null, 2) + "\n"));
			}
		}
	} finally { unlock(); }
}

/** Preview only. Confirmation is bound to the exact bytes of both files. */
export function prepareRecovery(path: string): { library: Library; restore: () => void } {
	const backup = readBytes(path + ".bak");
	if (!backup) throw new Error("No .bak backup found / Резервная копия .bak не найдена");
	const library = decodeBackup(backup);
	const current = readBytes(path);
	let damaged = false;
	if (current) {
		try { decode(current); }
		catch (error) {
			if (!(error instanceof InvalidData)) throw error;
			damaged = true;
		}
	}
	return {
		library,
		restore() {
			const unlock = lockLibrary(path);
			try {
				unchanged(path, current);
				unchanged(path + ".bak", backup);
				if (!current || damaged) {
					if (current) atomicWrite(path + ".corrupt-" + randomUUID(), current);
					atomicWrite(path, backup);
					return;
				}
				if (current.equals(backup)) return;
				// Stage both generations before the swap; even persistent disk errors leave the old bytes on disk.
				const previous = path + ".recovery-" + randomUUID();
				atomicWrite(previous, current);
				try {
					atomicWrite(path, backup);
					unchanged(path + ".bak", backup);
					renameSync(previous, path + ".bak");
				} catch (cause) {
					throw new Error(`Recovery interrupted. Previous library / Прежняя библиотека: ${previous}`, { cause });
				}
			} finally { unlock(); }
		},
	};
}
