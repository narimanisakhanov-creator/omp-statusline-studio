import { baseLayout, type Layout, type Preset } from "./model.ts";

function preset(name: string, ru: string, en: string, options: Partial<Layout>) {
	return { name, ru, en, layout: { ...baseLayout(), ...options } };
}

export const builtins: (Preset & { ru: string; en: string })[] = [
	preset("Orbit", "Модель, путь, контекст и цена", "Model, path, context and cost", {
		leftSegments: ["model", "path"], rightSegments: ["context_pct", "context_total", "cost"],
		separator: "block", contextLine: "embedded", compactThinkingLevel: true,
		segmentOptions: { model: { display: "name" }, path: { stripWorkPrefix: true, maxLength: 20 } },
	}),
	preset("Focus", "Для узких окон", "For narrow panes", {
		leftSegments: ["model"], rightSegments: ["context_pct"],
		separator: "none", contextLine: "off", showHookStatus: false,
		segmentOptions: { model: { display: "name", showThinkingLevel: false, showProvider: false, maxLength: 12 } },
	}),
	preset("Forge", "Ветка, изменения и PR", "Branch, changes and PR", {
		leftSegments: ["path", "git", "pr"], rightSegments: ["model", "context_pct"],
		separator: "powerline", contextLine: "off", compactThinkingLevel: true,
		segmentOptions: {
			path: { abbreviate: true, stripWorkPrefix: true },
			git: { showBranch: true, showStaged: true, showUnstaged: true, showUntracked: true },
		},
	}),
	preset("Flow", "Скорость, длительность и часы", "Throughput, elapsed time and clock", {
		leftSegments: ["model", "token_rate", "token_total"], rightSegments: ["time_spent", "time"],
		separator: "slash", contextLine: "percentage", compactThinkingLevel: true,
		segmentOptions: { time: { format: "24h", showSeconds: true } },
	}),
	preset("Ledger", "Расходы, лимиты и кеш", "Spend, limits and cache", {
		leftSegments: ["cost", "usage"], rightSegments: ["cache_read", "cache_write", "cache_hit"],
		separator: "pipe", contextLine: "annotated",
		segmentOptions: { usage: { showResetCredits: true } },
	}),
	preset("Relay", "Агенты и состояние сессии", "Agents and session status", {
		leftSegments: ["pi", "status", "subagents", "collab"], rightSegments: ["stream", "session_name"],
		separator: "powerline-thin", contextLine: "off", sessionAccent: true, showHookStatus: true,
		segmentOptions: { pi: { showProfile: true } },
	}),
];
