import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { createAdaptiveRuntime, supportsAdaptive } from "./src/adaptive-runtime.ts";
import { diagnostics } from "./src/diagnostics.ts";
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
			try {
				for (const handle of changes) if (matches(handle)) set(handle, before);
				await scope.flush();
				if (!equal(snapshot(), before)) return false;
			} catch {
				// An uncertain rollback must retain the original snapshot, even on first use.
				return false;
			}
			throw error;
		}
		// OMP can skip stale keys. A successful flush supplies no ownership information for rollback.
		return handles.every(matches);
	}

	return { snapshot, write };
}

// A profile edited outside Studio must never inherit an unrelated narrow layout.
function profileLayout(snapshot: Snapshot, spec: Library["adaptive"]) {
	const layout = initialDraft(snapshot);
	if (spec && equal(layout, spec.wide)) layout.adaptive = { threshold: spec.threshold, narrow: spec.narrow };
	return layout;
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
		if (action.favorites?.length) next.favorites = action.favorites;
		else delete next.favorites;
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
	let applied: Library | undefined;
	if (action.type !== "apply" || !action.libraryOnly) {
		const zeros = action.type === "apply" ? action : action.type === "previous" ? library?.previous : undefined;
		if (zeros?.showZeros) next.showZeros = true;
		else delete next.showZeros;
		if (zeros?.zeroColor) next.zeroColor = zeros.zeroColor;
		else delete next.zeroColor;
		const prior = profileLayout(before, library?.adaptive);
		const layout = action.type === "apply" ? action.layout : profileLayout(target, action.type === "previous" ? library?.previous?.adaptive : undefined);
		const { adaptive, ...wide } = layout;
		if (adaptive) next.adaptive = { ...adaptive, wide };
		else delete next.adaptive;
		if (writeProfile || !equal(prior.adaptive, adaptive) || !!next.showZeros !== !!library?.showZeros || next.zeroColor !== library?.zeroColor) {
			next.previous = { snapshot: before, showZeros: !!library?.showZeros };
			if (prior.adaptive) next.previous.adaptive = library!.adaptive;
			if (library?.zeroColor) next.previous.zeroColor = library.zeroColor;
			const line = { layout, showZeros: !!next.showZeros, ...(next.zeroColor && { zeroColor: next.zeroColor }) };
			applied = { ...next, history: [line, ...(library?.history ?? []).slice(0, 9)] };
		}
	}
	let verified: boolean | undefined;
	try {
		await saveLibrary(file, library, writeProfile ? next : applied ?? next,
			writeProfile ? async () => { verified = await host.write(target, before); } : undefined,
			() => verified ? applied : undefined);
	} catch (error) {
		if (verified === undefined) throw error;
		// The host already flushed. Never offer to replay a possibly committed write.
		const result = verified ? (ru ? "Строка применена" : "Status line applied")
			: (ru ? "Возможно частичное применение" : "Status line may be partially applied");
		return { error: `${result}. ${ru ? "Проверь историю и библиотеку перед повтором." : "Check history and library before retrying."}` };
	}
	return { ru, restoring, target, next, writeProfile, verified };
}

export default function statuslineStudio(api: ExtensionAPI) {
	const libraryName = "statusline-studio.json";
	const updateZeros = createZeroWidget(api, undefined);
	function load(ctx: ExtensionContext) {
		try {
			const library = readLibrary(join(api.pi.settings.getAgentDir(), libraryName));
			if (library?.adaptive || library?.showZeros) {
				const layout = profileLayout(settingsAdapter(api, library.lang).snapshot(), library.adaptive);
				updateZeros(ctx, library.showZeros ? { layout, lang: library.lang, zeroColor: library.zeroColor } : undefined);
				return layout.adaptive ? library.adaptive : undefined;
			}
		} catch {
			api.logger.warn("Statusline Studio: check profile settings and library with /statusline doctor");
		}
		updateZeros(ctx, undefined);
	}
	const updateAdaptive = createAdaptiveRuntime(api, load, ctx => updateZeros(ctx, undefined));
	api.registerCommand("statusline", {
		description: "Statusline Studio · Edit layouts and presets / Настроить строку состояния [ru|en|doctor|recover]",
		async handler(args, ctx) {
			if (!ctx.hasUI) throw new Error("/statusline requires interactive OMP");
			const agentDir = api.pi.settings.getAgentDir();
			const file = join(agentDir, libraryName);
			const switched = () => api.pi.settings.getAgentDir() !== agentDir;
			const conflict = "Profile changed · Профиль изменился";
			const requested = args.trim().toLowerCase();
			if (requested !== "" && requested !== "ru" && requested !== "en" && requested !== "recover" && requested !== "doctor") {
				ctx.ui.notify("/statusline [ru|en|doctor|recover]", "warning");
				return;
			}
			try {
				updateAdaptive(ctx, undefined);
				if (requested === "doctor") {
					let data: Library | undefined;
					let issue = "";
					try {
						data = readLibrary(file);
						if (!data && existsSync(file + ".bak")) issue = "Missing library / Нет библиотеки · /statusline recover";
					} catch { issue = "Library unreadable / Ошибка библиотеки · /statusline recover"; }
					const info = diagnostics(api, data);
					const lang = data?.lang === "ru" || (!data && Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ru")) ? 0 : 1;
					ctx.ui.notify([...info.map(pair => pair[lang]), issue].filter(Boolean).join("\n"), issue ? "warning" : "info");
					return;
				}
				if (requested === "recover") {
					const recovery = prepareRecovery(file);
					const ru = recovery.library.lang === "ru";
					const count = recovery.library.presets.length;
					if (!await ctx.ui.confirm("Statusline Studio", ru
						? `Восстановить библиотеку из .bak? Пресетов в копии: ${count}. Строка OMP не изменится.`
						: `Recover library from .bak (${count} presets)? The OMP status line will not change.`)) return;
					if (switched()) throw new Error(conflict);
					recovery.restore();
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
					const editor = new Editor(profileLayout(before, library?.adaptive), library?.presets ?? [], lang, !!library, {
						history: library?.history, favorites: library?.favorites, diagnostics: diagnostics(api, library),
						nativePreset: before.values.preset, savedLang: library?.lang ?? lang, activePreset: library?.activePreset, detached: library?.detached,
						showZeros: library?.showZeros, zeroColor: library?.zeroColor, session: refresh(), refresh,
						exchange: presetExchange(agentDir),
					}, previous && { layout: profileLayout(previous.snapshot, previous.adaptive), showZeros: previous.showZeros, zeroColor: previous.zeroColor });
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
							if (((result.type === "apply" && !result.libraryOnly && result.layout.adaptive) || (result.type === "previous" && previous?.adaptive)) && !supportsAdaptive(api)) {
								editor.saveFailed(result.lang === "ru" ? "Нет поддержки адаптивности. W → D отключает её." : "Width switching unavailable. W → D disables it.");
								return ui.requestRender();
							}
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
				if (switched()) throw new Error(conflict);
				if ("error" in saved) throw new Error(saved.error);
				const { ru, restoring, next, writeProfile, verified } = saved;
				if (verified === false) {
					ctx.ui.notify(ru ? "Конфликт настроек. Библиотека сохранена, строка могла примениться частично. Открой /statusline заново."
						: "Settings conflict. Library saved; status line may be partially applied. Reopen /statusline.", "warning");
					return;
				}
				if (restoring === "previous") ctx.ui.notify(ru ? "Предыдущая строка восстановлена" : "Previous status line restored", "info");
				else if (restoring) ctx.ui.notify(ru ? "Исходная строка восстановлена" : "Original status line restored", "info");
				else if (!equal(next.adaptive, library?.adaptive)) {
					const limit = next.adaptive?.threshold;
					ctx.ui.notify(limit ? (ru ? `Узкая строка ниже ${limit} ячеек` : `Narrow layout below ${limit} cells`)
						: (ru ? "Адаптивность отключена" : "Adaptive layout disabled"), "info");
				} else if (!writeProfile) ctx.ui.notify(ru ? "Библиотека сохранена · профиль без изменений" : "Library saved · profile unchanged", "info");
				else {
					const name = next.activePreset ?? (ru ? "своя раскладка" : "custom layout");
					ctx.ui.notify(ru ? `Строка профиля: ${name}` : `Profile status line: ${name}`, "info");
				}
			} catch (error) {
				ctx.ui.notify(requested === "doctor" ? "Diagnostics unavailable / Диагностика недоступна · README"
					: `Statusline Studio: ${error instanceof Error ? error.message : String(error)}`, "error");
			} finally {
				updateAdaptive(ctx, load(ctx));
			}
		},
	});
}
