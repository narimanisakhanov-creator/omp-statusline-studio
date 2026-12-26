export type Lang = "ru" | "en";
export type Side = "leftSegments" | "rightSegments";

export const segments = {
	model: ["Модель", "Model"],
	mode: ["Режим", "Mode"],
	path: ["Папка", "Directory"],
	git: ["Ветка Git", "Git branch"],
	pr: ["Пул-реквест", "Pull request"],
	context_pct: ["Контекст, %", "Context %"],
	context_total: ["Размер окна", "Context window"],
	token_in: ["Входящие токены", "Input tokens"],
	token_out: ["Исходящие токены", "Output tokens"],
	token_total: ["Всего токенов", "Total tokens"],
	token_rate: ["Токенов в секунду", "Tokens per second"],
	cost: ["Стоимость", "Cost"],
	usage: ["Лимиты аккаунта", "Account limits"],
	cache: ["Состояние кеша", "Cache state"],
	cache_read: ["Чтение кеша", "Cache reads"],
	cache_write: ["Запись кеша", "Cache writes"],
	cache_hit: ["Попадания в кеш", "Cache hit rate"],
	subagents: ["Субагенты", "Subagents"],
	status: ["Статусы расширений", "Extension status"],
	session_name: ["Название сессии", "Session title"],
	session: ["ID сессии", "Session ID"],
	time_spent: ["Время работы", "Active time"],
	time: ["Часы", "Clock"],
	pi: ["Логотип и таймер", "Logo and timer"],
	hostname: ["Компьютер", "Hostname"],
	tree: ["Дерево диалога", "Conversation tree"],
	collab: ["Участники", "Collaboration"],
	stream: ["Трансляция", "Stream"],
	vim: ["Режим Vim", "Vim mode"],
} as const;

export type Segment = keyof typeof segments;
export const separators = ["block", "pipe", "slash", "powerline", "powerline-thin", "ascii", "none"] as const;
export const gauges = ["embedded", "percentage", "annotated", "off"] as const;

export interface Layout {
	adaptive?: { threshold: number; narrow: Layout };
	leftSegments: Segment[];
	rightSegments: Segment[];
	separator: typeof separators[number];
	contextLine: typeof gauges[number];
	compactThinkingLevel: boolean;
	transparent: boolean;
	sessionAccent: boolean;
	showHookStatus: boolean;
	segmentOptions: {
		model?: { showThinkingLevel?: boolean; showProvider?: boolean; display?: "name" | "id" | "full"; maxLength?: number };
		path?: { maxLength?: number; abbreviate?: boolean; truncate?: "start" | "end"; stripWorkPrefix?: boolean };
		git?: { showBranch?: boolean; showStaged?: boolean; showUnstaged?: boolean; showUntracked?: boolean };
		time?: { format?: "12h" | "24h"; showSeconds?: boolean };
		pi?: { showProfile?: boolean };
		usage?: { showResetCredits?: boolean };
	};
}

export interface Preset { name: string; layout: Layout }

export function layoutAt(layout: Layout, columns: number): Layout {
	return layout.adaptive && columns < layout.adaptive.threshold ? layout.adaptive.narrow : layout;
}

export function baseLayout(): Layout {
	return {
		leftSegments: ["vim", "model", "mode", "path", "git", "pr"],
		rightSegments: ["session_name", "token_total", "cost", "context_pct"],
		separator: "block", contextLine: "embedded", compactThinkingLevel: false,
		transparent: false, sessionAccent: true, showHookStatus: true, segmentOptions: {},
	};
}

export function validName(name: string): boolean {
	return !!name.trim() && Array.from(name).length <= 32 && !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name);
}

export function width(text: string): number {
	return Bun.stringWidth(text);
}

export const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function dropLastGrapheme(text: string): string {
	if (!text) return text;
	const last = graphemes.segment(text).containing(text.length - 1)!;
	return text.slice(0, last.index);
}

export function dropLastWord(text: string): string {
	let start = 0;
	let afterSpace = true;
	for (const { segment, index } of graphemes.segment(text)) {
		const space = /^\s/u.test(segment);
		if (afterSpace && !space) start = index;
		afterSpace = space;
	}
	return text.slice(0, start);
}

/** Never split a grapheme or an SGR sequence at a terminal edge. */
export function clip(text: string, max: number): string {
	if (max <= 0) return "";
	if (width(text) <= max) return text;
	let line = "";
	let remaining = max - 1;
	for (const part of text.split(/(\x1b\[[\d;:]*m)/)) {
		if (part.startsWith("\x1b[")) {
			line += part;
			continue;
		}
		for (const { segment } of graphemes.segment(part)) {
			remaining -= width(segment);
			if (remaining < 0) return line + "…" + (line.includes("\x1b") ? "\x1b[0m" : "");
			line += segment;
		}
	}
	return line;
}
