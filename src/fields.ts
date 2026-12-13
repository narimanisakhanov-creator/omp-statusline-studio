import { gauges, separators, type Layout, type Segment } from "./model.ts";

export type Words = readonly [ru: string, en: string];

export interface Setting {
	label: Words;
	value: (draft: Layout, language: 0 | 1) => string;
	change: (draft: Layout, delta: number, source: Layout) => void;
}

interface Binding<T> {
	read: (draft: Layout) => T;
	write: (draft: Layout, value: T, source: Layout) => void;
}

function globalField<K extends keyof Layout>(key: K): Binding<Layout[K]> {
	return { read: l => l[key], write: (l, v) => { l[key] = v; } };
}

type Options = Required<Layout["segmentOptions"]>;

// A preset without an override is distinct from one that pins the current default.
// Preserve that distinction even when a field is revisited in a later edit.
function option<K extends keyof Options, P extends keyof Options[K], const D extends Options[K][P]>(
	id: K, key: P, fallback: D,
): Binding<NonNullable<Options[K][P]> | D> {
	const get = (l: Layout): Options[K] | undefined => l.segmentOptions[id];
	return {
		read: (l: Layout) => get(l)?.[key] ?? fallback,
		write(l: Layout, value: Options[K][P], source: Layout) {
			const original = get(source);
			if (value === undefined || (value === fallback && original?.[key] === undefined)) {
				const section = get(l);
				if (!section) return;
				delete section[key];
				if (!original && !Object.keys(section).length) delete l.segmentOptions[id];
			} else {
				const section: Options[K] = get(l) ?? (l.segmentOptions[id] = {});
				section[key] = value;
			}
		},
	};
}

function flag(label: Words, field: Binding<boolean>): Setting {
	return {
		label,
		value: (l, i) => field.read(l) ? (i ? "On" : "Вкл") : (i ? "Off" : "Выкл"),
		change: (l, _, source) => field.write(l, !field.read(l), source),
	};
}

function choice<T extends string>(label: Words, values: readonly T[], names: Record<T, Words>, field: Binding<NoInfer<T>>): Setting {
	return {
		label,
		value: (l, i) => names[field.read(l)][i],
		change: (l, d, source) => field.write(l, values[(values.indexOf(field.read(l)) + d + values.length) % values.length]!, source),
	};
}

function limit(label: Words, id: "model" | "path"): Setting {
	const field = option(id, "maxLength", id === "path" ? 40 : undefined);
	return {
		label,
		value: (l, i) => String(field.read(l) ?? (i ? "No limit" : "Без лимита")),
		change(l, d, source) {
			const old = field.read(l);
			// Only wrap at the editor's endpoints; imported widths can lie outside the cycle.
			const wrap = d > 0 ? 8 : 80;
			if (old === undefined) field.write(l, wrap, source);
			else if ((old === 8 && d < 0) || (old === 80 && d > 0)) field.write(l, id === "model" ? undefined : wrap, source);
			else if (old + d > 0 && Number.isSafeInteger(old + d)) field.write(l, old + d, source);
		},
	};
}

export const styleFields: readonly Setting[] = [
	choice(["Разделитель", "Separator"], separators, {
		block: ["Блок", "Block"], pipe: ["Черта", "Pipe"], slash: ["Слеш", "Slash"], powerline: ["Powerline", "Powerline"],
		"powerline-thin": ["Тонкий Powerline", "Powerline thin"], ascii: ["ASCII", "ASCII"], none: ["Нет", "None"],
	}, globalField("separator")),
	choice(["Шкала контекста", "Context gauge"], gauges, {
		embedded: ["В строке", "Embedded"], percentage: ["Проценты", "Percentage"], annotated: ["С подписью", "Annotated"], off: ["Выкл", "Off"],
	}, globalField("contextLine")),
	flag(["Прозрачный фон", "Transparent background"], globalField("transparent")),
	flag(["Цвет сессии", "Session accent"], globalField("sessionAccent")),
	flag(["Статус хуков", "Hook status"], globalField("showHookStatus")),
];

const fields: Partial<Record<Segment, readonly Setting[]>> = {
	model: [
		choice(["Имя модели", "Model display"], ["name", "id", "full"] as const, {
			name: ["Название", "Name"], id: ["ID", "ID"], full: ["Полное", "Full"],
		}, option("model", "display", "name")),
		flag(["Провайдер", "Provider"], option("model", "showProvider", false)),
		limit(["Ширина модели", "Model width"], "model"),
		flag(["Уровень мышления", "Thinking level"], option("model", "showThinkingLevel", true)),
		flag(["Краткий уровень", "Compact thinking"], globalField("compactThinkingLevel")),
	],
	path: [
		limit(["Ширина пути", "Path width"], "path"),
		flag(["Сокращать путь", "Abbreviate path"], option("path", "abbreviate", true)),
		choice(["Обрезать путь", "Truncate path"], ["start", "end"] as const, {
			start: ["С начала", "At start"], end: ["С конца", "At end"],
		}, option("path", "truncate", "start")),
		flag(["Убрать рабочий префикс", "Strip work prefix"], option("path", "stripWorkPrefix", true)),
	],
	git: [
		flag(["Ветка", "Branch"], option("git", "showBranch", true)),
		flag(["В индексе", "Staged"], option("git", "showStaged", true)),
		flag(["Вне индекса", "Unstaged"], option("git", "showUnstaged", true)),
		flag(["Неотслеживаемые", "Untracked"], option("git", "showUntracked", true)),
	],
	time: [
		choice(["Формат времени", "Time format"], ["24h", "12h"] as const, {
			"24h": ["24 ч", "24h"], "12h": ["12 ч", "12h"],
		}, option("time", "format", "24h")),
		flag(["Секунды", "Show seconds"], option("time", "showSeconds", false)),
	],
	pi: [
		flag(["Профиль OMP", "OMP profile"], option("pi", "showProfile", true)),
	],
	usage: [
		flag(["Показывать оставшиеся сбросы", "Show remaining resets"], option("usage", "showResetCredits", true)),
	],
};

const noFields: readonly Setting[] = [];

export function segmentFields(id: Segment): readonly Setting[] {
	return fields[id] ?? noFields;
}
