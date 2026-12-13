import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { join } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import { Editor, type Action } from "./src/editor.ts";
import { presetExchange } from "./src/exchange.ts";
import { applyDraft, fields, initialDraft, readLibrary, saveLibrary, validate, type Library, type Snapshot } from "./src/storage.ts";
import type { Lang } from "./src/model.ts";
import { sessionView, type SessionView } from "./src/session.ts";
import { checkout } from "./src/checkout.ts";
import { createZeroWidget } from "./src/zeros.ts";

function settingsAdapter(api: ExtensionAPI, lang: Lang) {
	const scope = api.pi.settings;
	const handles = fields.map(key => {
		const setting = lookup(`statusLine.${key}`);
		if (!setting) throw new Error(`Missing statusLine.${key}. Use OMP 19.6.0.`);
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
		const changes = handles.filter(({ key }) => !equal(target.values[key], before.values[key])
			|| target.assigned.includes(key) !== before.assigned.includes(key));
		for (const { key, setting } of changes) {
			if (target.assigned.includes(key)) setting.assertWritable(target.values[key]);
		}
		const set = (state: Snapshot) => {
			for (const { key, setting } of changes) {
				if (state.assigned.includes(key)) setting.set(scope, state.values[key]);
				else setting.unset(scope);
			}
		};
		try {
			set(target);
			await scope.flush();
		} catch (error) {
			set(before);
			await scope.flush();
			throw error;
		}
		if (!equal(snapshot(), target)) throw new Error("Status line changed during save. Reopen /statusline.");
	}

	return { snapshot, write };
}

export default function statuslineStudio(api: ExtensionAPI) {
	const agentDir = api.pi.settings.getAgentDir();
	const file = join(agentDir, "statusline-studio.json");
	const updateZeros = createZeroWidget(api, () => {
		try {
			const library = readLibrary(file);
			if (!library?.showZeros) return;
			const current = settingsAdapter(api, library.lang).snapshot();
			return { layout: initialDraft(current), lang: library.lang };
		} catch (error) {
			// A damaged file or a project override must not prevent starting OMP.
			api.logger.warn("Statusline Studio: zero counters unavailable", { error: String(error) });
		}
	});
	api.registerCommand("statusline", {
		description: "Statusline Studio · Edit layouts and presets / Настроить строку состояния [ru|en]",
		async handler(args, ctx) {
			if (!ctx.hasUI) throw new Error("/statusline requires interactive OMP");
			const requested = args.trim().toLowerCase();
			if (requested !== "" && requested !== "ru" && requested !== "en") {
				ctx.ui.notify("/statusline [ru|en]", "warning");
				return;
			}
			try {
				const library = readLibrary(file);
				const lang = requested || library?.lang || (Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ru") ? "ru" : "en");
				const host = settingsAdapter(api, lang);
				const before = host.snapshot();
				const action = await ctx.ui.custom<Action>((ui, _theme, _keys, done) => {
					let closed = false;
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
					const editor = new Editor(initialDraft(before), library?.presets ?? [], lang, !!library, {
						activePreset: library?.activePreset, showZeros: library?.showZeros, session: refresh(), refresh,
						exchange: presetExchange(agentDir),
					});
					return {
						render: (columns: number) => editor.render(columns, ui.size().rows),
						handleInput(data: string) {
							const result = editor.input(data);
							if (result) done(result);
							else ui.requestRender();
						},
						dispose() { closed = true; },
					};
				}, { overlay: true, fullscreen: true });
				if (!action || action.type === "cancel") return;
				const ru = (action.type === "apply" ? action.lang : lang) === "ru";
				if (action.type === "restore" && (!library || !await ctx.ui.confirm("Statusline Studio", ru
					? "Вернуть строку профиля до первого применения? Сохранённые пресеты останутся."
					: "Restore the profile’s status line before the first Apply? Saved presets will stay."))) return;

				if (!equal(before, host.snapshot()) || !equal(library, readLibrary(file))) {
					throw new Error(ru ? "Настройки изменились. Открой /statusline заново." : "Settings changed. Reopen /statusline.");
				}
				const restoring = action.type === "restore";
				const target = restoring ? library!.original : applyDraft(before, action.layout);
				const next: Library = {
					version: 1, original: library?.original ?? before,
					lang: restoring ? library!.lang : action.lang,
					presets: restoring ? library!.presets : action.presets,
					...(!restoring && action.activePreset ? { activePreset: action.activePreset } : {}),
					...(!restoring && action.showZeros ? { showZeros: true } : {}),
				};
				const changed = !equal(library, next);
				// Preserve the first backup before mutating OMP. Roll metadata back on a failed flush.
				if (changed) saveLibrary(file, library, next);
				try {
					await host.write(target, before);
				} catch (error) {
					if (changed) saveLibrary(file, next, library ?? { version: 1, original: before, lang, presets: [] });
					throw error;
				}
				updateZeros(ctx, next.showZeros ? { layout: initialDraft(target), lang: next.lang } : undefined);
				if (restoring) ctx.ui.notify(ru ? "Исходная строка восстановлена" : "Original status line restored", "info");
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
