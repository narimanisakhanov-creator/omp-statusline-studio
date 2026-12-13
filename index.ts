import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { join } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import { Editor, type Action } from "./src/editor.ts";
import { applyDraft, fields, initialDraft, readLibrary, saveLibrary, validate, type Snapshot } from "./src/storage.ts";
import type { Lang } from "./src/model.ts";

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
				const file = join(api.pi.settings.getAgentDir(), "statusline-studio.json");
				const library = readLibrary(file);
				const lang = requested || library?.lang || (Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ru") ? "ru" : "en");
				const host = settingsAdapter(api, lang);
				const before = host.snapshot();
				const editor = new Editor(initialDraft(before), library?.presets ?? [], lang, !!library);
				const action = await ctx.ui.custom<Action>((ui, _theme, _keys, done) => ({
					render: (columns: number) => editor.render(columns, ui.size().rows),
					handleInput(data: string) {
						const result = editor.input(data);
						if (result) done(result);
						else ui.requestRender();
					},
				}), { overlay: true, fullscreen: true });
				if (!action || action.type === "cancel") return;
				const ru = (action.type === "apply" ? action.lang : lang) === "ru";
				if (action.type === "restore" && (!library || !await ctx.ui.confirm("Statusline Studio", ru
					? "Вернуть строку профиля до первого применения? Сохранённые пресеты останутся."
					: "Restore the profile’s status line before the first Apply? Saved presets will stay."))) return;

				if (!equal(before, host.snapshot()) || !equal(library, readLibrary(file))) {
					throw new Error(ru ? "Настройки изменились. Открой /statusline заново." : "Settings changed. Reopen /statusline.");
				}
				if (action.type === "restore") {
					await host.write(library!.original, before);
					ctx.ui.notify(ru ? "Исходная строка восстановлена" : "Original status line restored", "info");
				} else {
					const target = applyDraft(before, action.layout);
					// Store recovery data before changing OMP. A failed config save still leaves the backup accessible.
					saveLibrary(file, library, { version: 1, original: library?.original ?? before, lang: action.lang, presets: action.presets });
					await host.write(target, before);
					ctx.ui.notify(ru ? "Строка профиля сохранена" : "Profile status line saved", "info");
				}
			} catch (error) {
				ctx.ui.notify(`Statusline Studio: ${error instanceof Error ? error.message : String(error)}`, "error");
			}
		},
	});
}
