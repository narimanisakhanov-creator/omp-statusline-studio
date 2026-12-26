import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup, type AnySetting } from "@oh-my-pi/pi-coding-agent/config/registry";
import { isDeepStrictEqual as equal } from "node:util";
import type { Layout } from "./model.ts";
import { fields, type Library, type Values } from "./storage.ts";
import { mainTui, watchWidth } from "./zeros.ts";

type Spec = Library["adaptive"];

// OMP merges records recursively. Mask only wide options omitted by the narrow layout;
// otherwise e.g. wide's seconds and provider flags would leak across the breakpoint.
function narrowOptions(wide: Layout["segmentOptions"], narrow: Layout["segmentOptions"]) {
	const defaults = {
		model: { showThinkingLevel: true, showProvider: false, display: "name", maxLength: Number.MAX_SAFE_INTEGER },
		path: { maxLength: 40, abbreviate: true, truncate: "start", stripWorkPrefix: true },
		git: { showBranch: true, showStaged: true, showUnstaged: true, showUntracked: true },
		time: { format: "24h", showSeconds: false }, pi: { showProfile: true }, usage: { showResetCredits: true },
	} satisfies Required<Layout["segmentOptions"]>;
	const options = { ...narrow };
	for (const id of Object.keys(wide) as (keyof typeof wide)[]) {
		if (!equal(wide[id], narrow[id])) Object.assign(options, { [id]: { ...defaults[id], ...narrow[id] } });
	}
	return options;
}

// 19.6.0 exposes own overrides as a layer, not a per-setting getter. Read that
// layer once per transition, never on a repaint and never into diagnostics.
function overrideReader(scope: ExtensionAPI["pi"]["settings"]) {
	if ("ownOverrideValue" in scope && typeof scope.ownOverrideValue === "function") {
		return scope.ownOverrideValue.bind(scope) as (setting: AnySetting) => unknown;
	}
	const layer = scope.overlayLayers().overrides.statusLine as Record<string, unknown> | undefined;
	return (setting: AnySetting) => layer?.[setting.id.slice("statusLine.".length)];
}

export function supportsAdaptive(api: ExtensionAPI): boolean {
	const scope = api.pi.settings;
	return typeof scope.onLayersChange === "function" && (typeof scope.overlayLayers === "function" || "ownOverrideValue" in scope)
		&& typeof scope.underlyingValue === "function" && fields.every(key => {
			const setting = lookup(`statusLine.${key}`);
			return typeof setting?.override === "function" && typeof setting.clearOverride === "function";
		});
}

export function createAdaptiveRuntime(api: ExtensionAPI, load: (ctx: ExtensionContext) => Spec,
	onConflict?: (ctx: ExtensionContext) => void) {
	let dispose: (() => void) | undefined;

	function update(ctx: ExtensionContext, spec: Spec): void {
		if (!mainTui(ctx)) return;
		dispose?.();
		if (!spec || !supportsAdaptive(api)) return;

		const scope = api.pi.settings;
		const target: Values = { ...spec.narrow, preset: "custom" };
		const handles: { setting: AnySetting; before: unknown; value: unknown }[] = [];
		for (const key of fields) {
			const setting = lookup(`statusLine.${key}`)!;
			if (!["global", "default"].includes(setting.provenance(scope))) return;
			const before = setting.get(scope);
			const value = key === "segmentOptions"
				? narrowOptions(before as Layout["segmentOptions"], target.segmentOptions) : target[key];
			handles.push({ setting, before, value });
		}

		const { threshold } = spec;
		const changes = handles.filter(({ before, value }) => !equal(before, value));
		for (const { setting, value } of changes) setting.assertWritable(value);
		let applied = 0;
		let unsubscribe: () => void;
		function release() {
			if (!applied) return;
			const own = overrideReader(scope);
			while (applied > 0) {
				const { setting, value } = changes[--applied];
				if (!equal(own(setting), value)) continue;
				try {
					setting.clearOverride(scope);
				} catch {
					api.logger.warn("Statusline Studio: could not remove a runtime override; restart OMP");
				}
			}
		}
		function stop() {
			dispose = undefined;
			detach();
			unsubscribe();
			release();
		}
		// Effective-value listeners miss global edits hidden under our own override.
		function changed() {
			const own = applied ? overrideReader(scope) : undefined;
			for (const { setting, before, value } of handles) {
				if (own && !equal(before, value)) {
					if (equal(own(setting), value)
						&& equal(scope.underlyingValue(setting) ?? setting.default, before)) continue;
				} else if (["global", "default"].includes(setting.provenance(scope)) && equal(setting.get(scope), before)) continue;
				stop();
				onConflict?.(ctx);
				return;
			}
		}
		function resize(next: boolean) {
			// Layer listeners run synchronously, including during our own writes.
			unsubscribe();
			if (next) {
				try {
					for (const { setting, value } of changes) {
						// A synchronous listener can throw after the host has written the value.
						applied++;
						setting.override(scope, value);
					}
				} catch {
					stop();
					api.logger.warn("Statusline Studio: width switching stopped; check /statusline doctor");
					onConflict?.(ctx);
					return;
				}
			} else release();
			unsubscribe = scope.onLayersChange(changed);
		}
		dispose = stop;
		unsubscribe = scope.onLayersChange(changed);
		const detach = watchWidth(ctx, "omp-statusline-studio:width", threshold, resize);
	}

	function start(_event: unknown, ctx: ExtensionContext) {
		if (!mainTui(ctx)) return;
		dispose?.();
		update(ctx, load(ctx));
	}
	api.on("session_start", start);
	api.on("session_switch", start);
	api.on("session_shutdown", (_event, ctx) => update(ctx, undefined));
	return update;
}
