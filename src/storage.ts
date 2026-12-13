import { closeSync, existsSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { baseLayout, gauges, segments, separators, validName, type Lang, type Layout, type Preset, type Segment } from "./model.ts";

// Native preset groups in OMP v19.6.0. Their inactive custom lists are NOT what the user sees.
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
export interface Library {
	version: 1;
	lang: Lang;
	presets: Preset[];
	original: Snapshot;
	activePreset?: string;
	showZeros?: boolean;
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
	const values: Values = { ...layout, preset: "custom" };
	return { values, assigned: fields.filter(key => before.assigned.includes(key) || !equal(before.values[key], values[key])) };
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function guard(test: unknown): asserts test {
	if (!test) throw new Error("Invalid Statusline Studio data / Некорректные данные Statusline Studio");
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

function checkLibrary(data: Library) {
	guard(record(data) && data.version === 1 && (data.lang === "ru" || data.lang === "en"));
	validate(data.original);
	guard(data.activePreset === undefined || (typeof data.activePreset === "string" && validName(data.activePreset)));
	guard(data.showZeros === undefined || typeof data.showZeros === "boolean");
	guard(Array.isArray(data.presets) && data.presets.length <= 100);
	for (const p of data.presets) {
		guard(record(p) && typeof p.name === "string" && validName(p.name));
		assertLayout(p.layout);
	}
}

export function readLibrary(path: string): Library | undefined {
	if (!existsSync(path)) return;
	const state: Library = JSON.parse(readFileSync(path, "utf8"));
	checkLibrary(state);
	return state;
}

/** Compare-and-swap under an exclusive lock; never truncate a damaged or newer file. */
export function saveLibrary(path: string, previous: Library | undefined, state: Library) {
	checkLibrary(state);
	const lock = path + ".lock";
	const fd = openSync(lock, "wx", 0o600);
	try {
		if (!equal(previous, readLibrary(path))) throw new Error("Presets changed. Reopen /statusline. / Открой /statusline заново.");
		const tmp = path + "." + randomUUID();
		try {
			writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600, flag: "wx" });
			renameSync(tmp, path);
		} finally {
			if (existsSync(tmp)) unlinkSync(tmp);
		}
	} finally {
		closeSync(fd);
		unlinkSync(lock);
	}
}
