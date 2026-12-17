import { closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { baseLayout, gauges, segments, separators, validName, type Lang, type Layout, type Preset, type Segment } from "./model.ts";

// Native preset groups in OMP v19.6.x. Their inactive custom lists are NOT what the user sees.
const standard = baseLayout();
const fullLeft: Segment[] = ["pi", "vim", "hostname", "model", "mode", "path", "git", "pr", "subagents"];
const native = {
	default: [["pi", "vim", "model", "mode", "collab", "stream", "path", "git", "pr", "context_pct", "cost"], ["session_name"], 40],
	minimal: [["vim", "path", "git"], ["session_name", "mode", "context_pct"], 30],
	compact: [["vim", "model", "mode", "git", "pr"], ["session_name", "cost", "context_pct"], 0],
	full: [fullLeft, ["session_name", "cache_hit", "token_in", "token_out", "token_rate", "cache_read", "cache", "usage", "cost", "context_pct", "time_spent", "time"], 50],
	nerd: [[...fullLeft.slice(0, -1), "session", "subagents"], ["session_name", "token_in", "token_out", "cache_read", "cache_write", "token_rate", "cache", "usage", "cost", "context_pct", "context_total", "time_spent", "time"], 60],
	ascii: [standard.leftSegments, standard.rightSegments, 40],
} satisfies Record<string, [Segment[], Segment[], number]>;

export type Values = Layout & { preset: keyof typeof native | "custom" };
export type Field = keyof Values;
export const fields = [...Object.keys(standard), "preset"] as Field[];
export interface Snapshot { values: Values; assigned: Field[] }
interface ZeroSettings {
	showZeros?: boolean;
	zeroColor?: "accent" | "success" | "warning";
}
export interface Library extends ZeroSettings {
	version: 1;
	lang: Lang;
	presets: Preset[];
	original: Snapshot;
	activePreset?: string;
	// Unlike legacy v1 files with no name, an explicit unlink must not infer an alias.
	detached?: true;
	// Keep native presets and explicit vs inherited settings, not just the visible draft.
	previous?: { snapshot: Snapshot; showZeros: boolean; zeroColor?: ZeroSettings["zeroColor"] };
}

export function initialDraft({ values }: Snapshot): Layout {
	const { preset, ...draft } = structuredClone(values);
	if (preset === "custom") return draft;
	const [left, right, pathLimit] = native[preset];
	draft.leftSegments = [...left];
	draft.rightSegments = [...right];
	const opts = draft.segmentOptions;
	if (pathLimit) opts.path = { maxLength: pathLimit, ...opts.path };
	if (preset === "compact") opts.model = { showThinkingLevel: false, ...opts.model };
	if (preset === "minimal" || preset === "compact") {
		opts.git = { showUntracked: false, showStaged: preset !== "minimal", showUnstaged: preset !== "minimal", ...opts.git };
	}
	if (preset === "nerd") opts.time = { showSeconds: true, ...opts.time };
	return draft;
}

export function applyDraft(before: Snapshot, layout: Layout): Snapshot {
	assertLayout(layout);
	// Native presets expand into a visible draft, not the stored custom lists.
	if (equal(layout, initialDraft(before))) return before;
	const values: Values = { ...layout, preset: "custom" };
	return { values, assigned: fields.filter(key => before.assigned.includes(key) || !equal(before.values[key], values[key])) };
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
class InvalidData extends Error {}
function guard(test: unknown): asserts test {
	if (!test) throw new InvalidData("Invalid Statusline Studio data / Некорректные данные Statusline Studio");
}

const enumOptions: Record<string, string[]> = {
	"time.format": ["12h", "24h"], "model.display": ["id", "name", "full"], "path.truncate": ["start", "end"],
};

export function assertLayout(layout: unknown): asserts layout is Layout {
	guard(record(layout) && Object.keys(layout).every(key => Object.hasOwn(standard, key) || key === "preset"));
	for (const list of [layout.leftSegments, layout.rightSegments]) {
		guard(Array.isArray(list) && list.every(id => typeof id === "string" && Object.hasOwn(segments, id)));
	}
	guard(separators.some(s => s === layout.separator) && gauges.some(g => g === layout.contextLine));
	for (const key of ["sessionAccent", "showHookStatus", "compactThinkingLevel", "transparent"]) guard(typeof layout[key] === "boolean");
	guard(record(layout.segmentOptions));
	for (const [section, options] of Object.entries(layout.segmentOptions)) {
		guard(record(options) && Object.hasOwn(segments, section));
		for (const [key, value] of Object.entries(options)) {
			const choices = enumOptions[`${section}.${key}`];
			if (choices) guard(typeof value === "string" && choices.includes(value));
			else if (key === "maxLength") guard(typeof value === "number" && Number.isSafeInteger(value) && value > 0);
			else guard(typeof value === "boolean");
		}
	}
}

export function validate(snapshot: unknown): asserts snapshot is Snapshot {
	guard(record(snapshot) && record(snapshot.values));
	const preset = snapshot.values.preset;
	assertLayout(snapshot.values);
	guard(typeof preset === "string" && (preset === "custom" || Object.hasOwn(native, preset)));
	guard(Array.isArray(snapshot.assigned) && snapshot.assigned.every(k => fields.includes(k)));
}

function checkZeroSettings(data: ZeroSettings) {
	guard(data.showZeros === undefined || typeof data.showZeros === "boolean");
	guard(data.zeroColor === undefined || data.zeroColor === "accent" || data.zeroColor === "success" || data.zeroColor === "warning");
}

function checkLibrary(data: Library) {
	guard(record(data) && data.version === 1 && (data.lang === "ru" || data.lang === "en"));
	validate(data.original);
	guard(data.activePreset === undefined || (typeof data.activePreset === "string" && validName(data.activePreset)));
	guard(data.detached === undefined || (data.detached === true && data.activePreset === undefined));
	checkZeroSettings(data);
	if (data.previous !== undefined) {
		guard(record(data.previous) && typeof data.previous.showZeros === "boolean");
		validate(data.previous.snapshot);
		checkZeroSettings(data.previous);
	}
	guard(Array.isArray(data.presets) && data.presets.length <= 100);
	for (const p of data.presets) {
		guard(record(p) && typeof p.name === "string" && validName(p.name));
		assertLayout(p.layout);
	}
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
	return data;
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
export async function saveLibrary(path: string, previous: Library | undefined, state: Library, write?: () => Promise<void>): Promise<void> {
	checkLibrary(state);
	const unlock = lockLibrary(path);
	try {
		const current = readBytes(path);
		if (!equal(previous, current && decode(current))) conflict();
		const backup = readBytes(path + ".bak");
		if (backup) {
			decodeBackup(backup);
			if (!current) throw new Error("Missing library. Run /statusline recover. / Библиотека отсутствует. Выполните /statusline recover.");
		}
		const next = current && equal(previous, state) ? current : Buffer.from(JSON.stringify(state, null, 2) + "\n");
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
