import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
import { Editor, type Action } from "./src/editor.ts";
import { presetExchange } from "./src/exchange.ts";
import { applyDraft, fields, initialDraft, prepareRecovery, readLibrary, saveLibrary, validate, type Library, type Snapshot } from "./src/storage.ts";
import type { Lang } from "./src/model.ts";
import { sessionView, type SessionView } from "./src/session.ts";
import { checkout } from "./src/checkout.ts";
import { createZeroWidget } from "./src/zeros.ts";

interface Profile {
	snapshot(): Snapshot;
	write(target: Snapshot, before: Snapshot): Promise<boolean>;
}

function settingsAdapter(api: ExtensionAPI, lang: Lang): Profile {
	const scope = api.pi.settings;
	const handles = fields.map(key => {
		const setting = lookup(`statusLine.${key}`);
		if (!setting) throw new Error(lang === "ru" ? `Нет statusLine.${key}. Проверь совместимость версии OMP в README.`
			: `Missing statusLine.${key}. Check the supported OMP versions in the README.`);
		return { key, setting };
	});

	function snapshot(): Snapshot {
		const assigned: Snapshot["assigned"] = [];
		const values = Object.fromEntries(handles.map(({ key, setting }) => {
			const source = setting.provenance(scope);
			if (source === "global") assigned.push(key);
			else if (source !== "default") {
				throw new Error(lang === "ru" ? `statusLine.${key} задан в слое ${source}. Открой OMP без переопределений.`
					: `statusLine.${key} comes from ${source}. Open OMP without this override.`);
			}
			return [key, setting.get(scope)];
		}));
		const state = { values: structuredClone(values), assigned };
		validate(state);
		return state;
	}

	async function write(target: Snapshot, before: Snapshot) {
		// An unset key inherits today's default, not the value from an older OMP snapshot.
		const matches = ({ key, setting }: typeof handles[number]) => target.assigned.includes(key)
			? setting.provenance(scope) === "global" && equal(setting.get(scope), target.values[key])
			: setting.provenance(scope) === "default";
		const changes = handles.filter(handle => !matches(handle));
		if (!changes.length) return true;
		for (const { key, setting } of changes) {
			if (target.assigned.includes(key)) setting.assertWritable(target.values[key]);
		}
		const set = ({ key, setting }: typeof handles[number], state: Snapshot) => {
			if (state.assigned.includes(key)) setting.set(scope, state.values[key]);
			else setting.unset(scope);
		};
		try {
			for (const handle of changes) set(handle, target);
			await scope.flush();
		} catch (error) {
			// Flush failed: withdraw our still-pending changes before OMP retries them.
			for (const handle of changes) if (matches(handle)) set(handle, before);
			await scope.flush();
			throw error;
		}
		// OMP can skip stale keys. A successful flush supplies no ownership information for rollback.
		return handles.every(matches);
	}

	return { snapshot, write };
}

type SaveAction = Exclude<Action, { type: "cancel" }>;

type SaveResult = { error: string } | {
	ru: boolean;
	restoring: "restore" | "previous" | false;
	target: Snapshot;
	next: Library;
	writeProfile: boolean;
	verified?: boolean;
};

async function persist(action: SaveAction, host: Profile, before: Snapshot, file: string, library?: Library): Promise<SaveResult> {
	const ru = action.lang === "ru";
	if (!equal(before, host.snapshot())) {
		throw new Error(ru ? "Настройки изменились. Открой /statusline заново." : "Settings changed. Reopen /statusline.");
	}
	const restoring = action.type === "apply" ? false : action.type;
	let target: Snapshot;
	let next: Library;
	if (action.type === "apply") {
		target = action.libraryOnly ? before : applyDraft(before, action.layout);
		next = { ...library, version: 1, original: library?.original ?? before, lang: action.lang, presets: action.presets };
		if (action.activePreset) next.activePreset = action.activePreset;
		else delete next.activePreset;
		if (action.detached) next.detached = true;
		else delete next.detached;
	} else {
		const saved = action.type === "previous" ? library?.previous?.snapshot : library?.original;
		if (!library || !saved) throw new Error(ru ? "Нет снимка для восстановления" : "No saved line to restore");
		target = saved;
		next = { ...library, detached: true };
		delete next.activePreset;
	}
	const writeProfile = !equal(target, before);
	if (action.type !== "apply" || !action.libraryOnly) {
		const zeros = action.type === "apply" ? action : action.type === "previous" ? library?.previous : undefined;
		if (zeros?.showZeros) next.showZeros = true;
		else delete next.showZeros;
		if (zeros?.zeroColor) next.zeroColor = zeros.zeroColor;
		else delete next.zeroColor;
		if (writeProfile || !!next.showZeros !== !!library?.showZeros || next.zeroColor !== library?.zeroColor) {
			next.previous = { snapshot: before, showZeros: !!library?.showZeros };
			if (library?.zeroColor) next.previous.zeroColor = library.zeroColor;
		}
	}
	let verified: boolean | undefined;
	try {
		await saveLibrary(file, library, next, writeProfile ? async () => { verified = await host.write(target, before); } : undefined);
	} catch (error) {
		if (verified === undefined) throw error;
		// The host already flushed. Never offer to replay a possibly committed write.
		const result = verified ? (ru ? "Строка применена" : "Status line applied")
			: (ru ? "Возможно частичное применение" : "Status line may be partially applied");
		return { error: `${result}. ${error instanceof Error ? error.message : String(error)}` };
	}
	return { ru, restoring, target, next, writeProfile, verified };
}

export default function statuslineStudio(api: ExtensionAPI) {
	const libraryName = "statusline-studio.json";
	function zeroOptions() {
		const file = join(api.pi.settings.getAgentDir(), libraryName);
		try {
			const library = readLibrary(file);
			if (!library?.showZeros) return;
			const current = settingsAdapter(api, library.lang).snapshot();
			return { layout: initialDraft(current), lang: library.lang, zeroColor: library.zeroColor };
		} catch (error) {
			// A damaged file or a project override must not prevent starting OMP.
			api.logger.warn("Statusline Studio: zero counters unavailable", { error: String(error) });
		}
	}
	const updateZeros = createZeroWidget(api, zeroOptions);
	api.registerCommand("statusline", {
		description: "Statusline Studio · Edit layouts and presets / Настроить строку состояния [ru|en|recover]",
		async handler(args, ctx) {
			if (!ctx.hasUI) throw new Error("/statusline requires interactive OMP");
			const agentDir = api.pi.settings.getAgentDir();
			const file = join(agentDir, libraryName);
			const switched = () => api.pi.settings.getAgentDir() !== agentDir;
			const conflict = "Profile changed · Профиль изменился";
			const requested = args.trim().toLowerCase();
			if (requested !== "" && requested !== "ru" && requested !== "en" && requested !== "recover") {
				ctx.ui.notify("/statusline [ru|en|recover]", "warning");
				return;
			}
			try {
				if (requested === "recover") {
					const recovery = prepareRecovery(file);
					const ru = recovery.library.lang === "ru";
					const count = recovery.library.presets.length;
					if (!await ctx.ui.confirm("Statusline Studio", ru
						? `Восстановить библиотеку из .bak? Пресетов в копии: ${count}. Строка OMP не изменится.`
						: `Recover library from .bak (${count} presets)? The OMP status line will not change.`)) return;
					if (switched()) throw new Error(conflict);
					recovery.restore();
					updateZeros(ctx, zeroOptions());
					ctx.ui.notify(ru ? "Библиотека восстановлена" : "Preset library recovered", "info");
					return;
				}
				let library: Library | undefined;
				try { library = readLibrary(file); }
				catch (error) {
					if (!existsSync(file + ".bak")) throw error;
					throw new Error(`${error instanceof Error ? error.message : String(error)} · /statusline recover`);
				}
				if (!library && existsSync(file + ".bak")) throw new Error("Missing library / Нет библиотеки · /statusline recover");
				const lang = requested || library?.lang || (Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ru") ? "ru" : "en");
				const host = settingsAdapter(api, lang);
				const before = host.snapshot();
				const saved = await ctx.ui.custom<SaveResult | undefined>((ui, _theme, _keys, done) => {
					let closed = false, saving = false;
					let current: SessionView;
					const refresh = () => {
						const snapshot = current = sessionView(api, ctx);
						const settings = api.pi.settings;
						if (lookup("git.enabled")?.get(settings)) {
							void checkout(snapshot.facts.cwd, !!lookup("git.childRepoDiscovery")?.get(settings)).then(repo => {
								if (closed || current !== snapshot) return;
								snapshot.facts = { ...snapshot.facts, ...repo };
								ui.requestRender();
							}, error => api.logger.warn("Statusline Studio: checkout unavailable", { error: String(error) }));
						}
						return snapshot;
					};
					const previous = library?.previous;
					const editor = new Editor(initialDraft(before), library?.presets ?? [], lang, !!library, {
						nativePreset: before.values.preset, savedLang: library?.lang ?? lang, activePreset: library?.activePreset, detached: library?.detached,
						showZeros: library?.showZeros, zeroColor: library?.zeroColor, session: refresh(), refresh,
						exchange: presetExchange(agentDir),
					}, previous && { layout: initialDraft(previous.snapshot), showZeros: previous.showZeros, zeroColor: previous.zeroColor });
					let width = 0, height = 0;
					return {
						render(columns: number) {
							if (switched()) return [conflict.slice(0, columns)];
							width = columns;
							height = ui.size().rows;
							return editor.render(width, height);
						},
						handleInput(data: string) {
							if (saving || closed) return;
							if (switched()) return done({ error: conflict });
							const result = editor.input(data);
							if (!result) return ui.requestRender();
							if (result.type === "cancel") return done(undefined);
							const size = ui.size();
							if (result.type === "previous" && (width !== size.columns || height !== size.rows)) return ui.requestRender();
							saving = true;
							void persist(result, host, before, file, library).then(done, error => {
								if (closed) return;
								saving = false;
								editor.saveFailed(error instanceof Error ? error.message : String(error));
								ui.requestRender();
							});
						},
						dispose() { closed = true; },
					};
				}, { overlay: true, fullscreen: true });
				if (!saved) return;
				if (switched()) {
					updateZeros(ctx, zeroOptions());
					throw new Error(conflict);
				}
				if ("error" in saved) {
					updateZeros(ctx, zeroOptions());
					throw new Error(saved.error);
				}
				const { ru, restoring, target, next, writeProfile, verified } = saved;
				if (verified === false) {
					updateZeros(ctx, zeroOptions());
					ctx.ui.notify(ru ? "Конфликт настроек. Библиотека сохранена, строка могла примениться частично. Открой /statusline заново."
						: "Settings conflict. Library saved; status line may be partially applied. Reopen /statusline.", "warning");
					return;
				}
				updateZeros(ctx, next.showZeros ? { layout: initialDraft(target), lang: next.lang, zeroColor: next.zeroColor } : undefined);
				if (restoring === "previous") ctx.ui.notify(ru ? "Предыдущая строка восстановлена" : "Previous status line restored", "info");
				else if (restoring) ctx.ui.notify(ru ? "Исходная строка восстановлена" : "Original status line restored", "info");
				else if (!writeProfile) ctx.ui.notify(ru ? "Библиотека сохранена · профиль без изменений" : "Library saved · profile unchanged", "info");
				else {
					const name = next.activePreset ?? (ru ? "своя раскладка" : "custom layout");
					ctx.ui.notify(ru ? `Строка профиля: ${name}` : `Profile status line: ${name}`, "info");
				}
			} catch (error) {
				ctx.ui.notify(`Statusline Studio: ${error instanceof Error ? error.message : String(error)}`, "error");
			}
		},
	});
}
