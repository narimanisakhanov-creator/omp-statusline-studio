import { lavender, mint, muted, pad, warm, white } from "./chrome.ts";
import { segmentFields } from "./fields.ts";
import { clip, segments, width, type Layout, type Segment, type Side } from "./model.ts";

export interface SegmentSlot {
	id: Segment;
	previous?: { side: Side; index: number };
}

export interface SegmentPanelOptions {
	draft: Layout;
	order: readonly SegmentSlot[];
	position: number;
	lang: 0 | 1;
	columns: number;
	rows: number;
	editing: number | undefined;
	sample: string | undefined;
	visibility?: string;
	shared: boolean;
}

const divider = muted(" │ ");

function windowStart(position: number, count: number, rows: number): number {
	return Math.max(0, Math.min(position - Math.floor(rows / 2), count - rows));
}

function listRow(options: SegmentPanelOptions, index: number, columns: number): string {
	const { draft, order, position, lang, editing } = options;
	const left = draft.leftSegments.length, right = draft.rightSegments.length;
	// An occurrence's position, not its ID, identifies its side and rank.
	const state = index < left ? `${lang ? "Left" : "Слева"} ${index + 1}/${left}`
		: index < left + right ? `${lang ? "Right" : "Справа"} ${index + 1 - left}/${right}`
		: lang ? "Off" : "Выкл";
	const selected = index === position;
	const focused = selected && editing === undefined;
	const ink = focused ? mint : selected ? lavender : index < left + right ? white : muted;
	const mark = focused ? "›" : selected ? "·" : " ";
	const name = segments[order[index]!.id][lang];
	const room = columns - width(state) - 3;
	return ink(room >= 2 ? `${mark} ${pad(name, room)} ${state}` : mark + clip(` ${name}`, columns - 1));
}

function pair(label: string, value: string, columns: number): string {
	const room = columns - width(value) - 1;
	return room > 0 ? `${pad(label, room)} ${value}` : clip(value, columns);
}

function inspector(options: SegmentPanelOptions, columns: number): string[] {
	const { draft, order, position, lang, rows, editing, sample, shared } = options;
	const { id } = order[position]!;
	const fields = segmentFields(id);
	const note = shared && fields.length ? warm(lang ? "Shared by all copies" : "Общие для всех копий") : "";
	const reason = options.visibility && warm(options.visibility);
	if (reason && rows === 1 && editing === undefined) return [clip(reason, columns)];
	const lines: string[] = [];
	// Reserve at least one row for the current field, even when the terminal shrinks.
	if (rows > 1) {
		let title = lavender(segments[id][lang]);
		if (editing !== undefined && fields.length > Math.max(1, rows - 2)) {
			title += muted(`  ${editing + 1}/${fields.length}`);
		}
		const example = sample ?? reason ?? muted(lang ? "No data" : "Нет данных");
		if (rows === 2 && reason && fields.length) lines.push(pair(note || title, reason, columns));
		else {
			if (rows === 2 && !reason) title += `  ${example}`;
			const besideTitle = reason && sample && fields.length && !note && width(title) + width(reason) < columns;
			const detail = besideTitle ? reason : note;
			lines.push(detail ? pair(title, detail, columns) : clip(title, columns));
			if (reason && sample && !besideTitle) {
				if (rows >= (fields.length ? 4 : 3)) lines.push(clip(sample, columns), clip(reason, columns));
				else lines.push(pair(sample, reason, columns));
			} else if (rows > 2 || reason) lines.push(clip(example, columns));
			if (fields.length && rows > lines.length + fields.length) lines.push("");
		}
	}
	if (!fields.length) {
		if (!reason) lines.push(muted(clip(lang ? "No settings. Move it in the list." : "Нет настроек. Перемещайте в списке.", columns)));
		return lines;
	}
	const available = rows - lines.length;
	const start = windowStart(editing ?? 0, fields.length, available);
	for (let i = start; i < Math.min(start + available, fields.length); i++) {
		const field = fields[i]!;
		const focused = i === editing;
		const label = (focused ? mint : white)(` ${field.label[lang]}`);
		let value = (focused ? mint : lavender)(field.value(draft, lang));
		if (rows === 1 && note && columns >= width(value) + width(note) + 7) value += `  ${note}`;
		lines.push((focused ? mint("›") : " ") + pair(label, value, columns - 1));
	}
	return lines;
}

export function inspectorWidth(columns: number) {
	if (columns < 76) return columns;
	const usable = columns - width(divider);
	return usable - Math.min(48, Math.floor(usable / 2));
}

export function segmentPanel(options: SegmentPanelOptions): string[] {
	const { columns, rows, editing, order, position } = options;
	const wide = columns >= 76;
	if (!wide && editing !== undefined) return inspector(options, columns);
	const panelWidth = inspectorWidth(columns);
	const listWidth = wide ? columns - panelWidth - width(divider) : columns;
	const lines = wide ? inspector(options, panelWidth) : [];
	const start = windowStart(position, order.length, rows);
	const count = Math.max(lines.length, Math.min(rows, order.length));
	for (let row = 0; row < count; row++) {
		const index = start + row;
		const item = index < order.length ? listRow(options, index, listWidth) : " ".repeat(listWidth);
		lines[row] = wide ? item + divider + (lines[row] ?? "") : item;
	}
	return lines;
}
