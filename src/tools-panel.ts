import { clip, graphemes, width, type Layout, type Preset, type Segment } from './model.ts';
import { mint, muted, warm } from './chrome.ts';
import { differences, type LineState } from './comparison.ts';
import { helpLines } from './context-help.ts';
import { optimize, type Optimization } from './optimizer.ts';
import { builtins } from './presets.ts';
import { preview, visibilityHint } from './preview.ts';
import type { SessionView } from './session.ts';

interface PanelContext {
	draft: LineState;
	history: LineState[];
	diagnostics: string[][];
	view: SessionView;
	columns: number;
	lang: 0 | 1;
	tab: string;
	position: number;
	context: string;
	detail: string;
	segment?: Segment;
	fieldIndex?: number;
	saved: Preset[];
}

function wrap(text: string, cells: number) {
	const lines: string[] = [];
	let line = '';
	for (const word of text.split(/ +/)) {
		if (line && width(line) + 1 + width(word) > cells) {
			lines.push(line);
			line = '';
		}
		if (width(word) <= cells) line += (line ? ' ' : '') + word;
		else for (const {segment} of graphemes.segment(word)) {
			if (width(line) + width(segment) > cells) { lines.push(line); line = ''; }
			line += segment;
		}
	}
	if (line) lines.push(line);
	return lines;
}

// A panel owns selection and scrolling only. Space returns a single new revision.
export class ToolsPanel {
	private offset = 0;
	private helpOffset?: number;
	private page = 1;
	private index = 0;
	private threshold: number;
	private readonly choices: Preset[] = [];
	private readonly wide: Layout;
	private proposal?: Optimization;
	private narrowTarget = false;
	private measuredWidth = 0;
	private measuredFacts?: SessionView['facts'];

	constructor(private readonly key: string, private readonly data: PanelContext) {
		const { adaptive, ...wide } = data.draft.layout;
		this.wide = wide;
		this.threshold = adaptive?.threshold ?? 90;
		if (key === 'w') {
			if (adaptive) this.choices.push({ name: data.lang ? 'Current' : 'Текущая', layout: adaptive.narrow });
			this.choices.push(...builtins, ...data.saved);
			if (!adaptive) this.index = builtins.findIndex(p => p.name === 'Focus');
		}
	}

	input(key: string): 'close' | LineState | undefined {
		if (this.key !== 'h' && (key === 'h' || key === '?')) {
			if (this.helpOffset === undefined) { this.helpOffset = this.offset; this.offset = 0; }
			else { this.offset = this.helpOffset; this.helpOffset = undefined; }
			return;
		}
		if (this.helpOffset !== undefined) {
			if (key === 'escape' || key === 'enter') { this.offset = this.helpOffset; this.helpOffset = undefined; }
			if (key === 'up' || key === 'down') this.offset += key === 'up' ? -1 : 1;
			return;
		}
		if (key === 'escape' || key === 'enter' || key === this.key || (this.key === 'h' && key === '?')) return 'close';
		const { history, draft } = this.data;
		const count = this.key === 'j' ? history.length : this.choices.length;
		if (key === 'pageDown' || key === 'pageUp') this.offset += key === 'pageDown' ? this.page : -this.page;
		if (key === 'home') this.offset = 0;
		if (key === 'end') this.offset = Number.MAX_SAFE_INTEGER;
		if (key === 'up' || key === 'down') {
			const move = key === 'up' ? -1 : 1;
			if (!count) this.offset += move;
			else { this.index = (this.index + count + move) % count; this.offset = 0; }
		}
		if (this.key === 'w') {
			if (key === 'left' || key === 'right') this.threshold = Math.max(40, Math.min(240, this.threshold + (key === 'left' ? -1 : 1)));
			if (key === 'd' && draft.layout.adaptive) return { ...draft, layout: this.wide };
			if (key === ' ') {
				const { adaptive: _nested, ...narrow } = this.choices[this.index]!.layout;
				return { ...draft, layout: { ...this.wide, adaptive: { threshold: this.threshold, narrow } } };
			}
		}
		if (key !== ' ') return;
		if (this.key === 'j') return history[this.index];
		if (this.proposal && this.measuredFacts === this.data.view.facts) {
			const adaptive = draft.layout.adaptive;
			const layout = !adaptive ? this.proposal.layout : this.narrowTarget
				? { ...this.wide, adaptive: { ...adaptive, narrow: this.proposal.layout } }
				: { ...this.proposal.layout, adaptive };
			return { ...draft, layout };
		}
	}

	render(columns: number, rows: number) {
		if (columns < 3 || rows < 1) return [];
		const { draft, history, diagnostics, view, lang, context, position, detail, segment } = this.data;
		const cells = columns - 2;
		const t = (ru: string, en: string) => lang ? en : ru;
		const body: string[] = [];
		const add = (text: string) => body.push(...wrap(text, cells));
		const bar = (label: string, layout: Layout, limit = columns) => {
			body.push(warm(label));
			const lines = preview(layout, Math.min(columns, limit), view);
			body.push(...(lines.length ? lines : [muted(t('Нет видимых сегментов', 'No visible segments'))]));
		};
		let title: string;
		let accept = false;
		const select = this.helpOffset === undefined && (this.key === 'j' || this.key === 'w');
		if (this.helpOffset !== undefined) {
			title = t('Справка', 'Help');
			if (this.key === 'g') add(t('Версия и возможности хоста. Если редактор не открывается, введи /statusline doctor.', 'Host version and capabilities. If the editor cannot open, run /statusline doctor.'));
			if (this.key === 'w') add(t('Ниже порога видна узкая строка, начиная с порога — широкая. ←→ порог · ↑↓ пресет · D отключить. Для своей узкой строки заранее сохрани её через S.', 'Below the threshold the narrow layout is shown; at or above it the wide one is used. ←→ threshold · ↑↓ preset · D disable. Use S first to save your own narrow variant.'));
			if (this.key === 'o') add(t('Сравни потери по ширинам. Копии считаются отдельно. Пустые показания не считаются потерями. Z отменит предложение целиком.', 'Compare losses by width. Copies count separately, missing readings do not. Z undoes the entire suggestion.'));
			if (this.key === 'j') add(t('↑↓ выбирают одну из десяти последних применённых строк. Сравнение — с черновиком. В отличие от P сразу профиль не меняет.', '↑↓ select one of the ten latest applications. Compare against the draft. Unlike P, restoring does not immediately change the profile.'));
			if (this.key === 'j' || this.key === 'w') add(t('PgUp/PgDn листают подробности.', 'PgUp/PgDn page through details.'));
			if (this.key !== 'g') add(t('Space переносит выбор в черновик. Enter в редакторе применяет его.', 'Space stages the selection. Enter in the editor applies it.'));
		} else if (this.key === 'g') {
			title = t('Диагностика', 'Diagnostics');
			for (const pair of diagnostics) add(pair[lang]!);
		} else if (this.key === 'j') {
			title = t('История', 'History');
			const chosen = history[this.index];
			if (!chosen) add(t('История пуста. Здесь появятся последние 10 применённых строк.', 'No history yet. The last 10 applied lines will appear here.'));
			else {
				title += `  ${this.index + 1}/${history.length}`;
				accept = true;
				bar(t('Черновик', 'Draft'), draft.layout);
				bar(t('Из истории', 'From history'), chosen.layout);
				const changes = differences(draft, chosen, lang, true);
				if (!changes.length) add(t('Нет видимых отличий', 'No visible differences'));
				for (const change of changes) add(change);
				if (chosen.layout.adaptive) bar(`< ${chosen.layout.adaptive.threshold}`, chosen.layout.adaptive.narrow, chosen.layout.adaptive.threshold - 1);
			}
			add(t('↑↓ от новых к старым. Это не Z/Y и не быстрый откат P.', '↑↓ newest first. Separate from Z/Y edits and P restore.'));
		} else if (this.key === 'w') {
			const chosen = this.choices[this.index]!;
			title = `← ${this.threshold} →  ${t('ячеек', 'cells')}`;
			accept = true;
			bar(`< ${this.threshold}  ↑↓ ${chosen.name}`, chosen.layout, this.threshold - 1);
			bar(`≥ ${this.threshold}  ${t('Черновик', 'Draft')}`, this.wide);
			add(t('←→ порог 40–240 · ↑↓ узкий пресет. Образцы ограничены шириной окна.', '←→ threshold 40–240 · ↑↓ narrow preset. Samples fit the viewport.'));
			if (draft.layout.adaptive) add(t('D отключить в черновике', 'D disable in draft'));
		} else if (this.key === 'o') {
			title = t('Оптимизация', 'Optimise');
			if (columns !== this.measuredWidth || view.facts !== this.measuredFacts) {
				this.measuredWidth = columns;
				this.measuredFacts = view.facts;
				this.narrowTarget = !!draft.layout.adaptive && columns < this.threshold;
				this.proposal = optimize(this.narrowTarget ? draft.layout.adaptive!.narrow : this.wide, view, columns, lang, draft.layout);
				this.offset = 0;
			}
			if (!this.proposal) add(t('Нет улучшения на проверенных ширинах. Отсутствие данных не считается потерей.', 'No improvement at tested widths. Missing data does not count as a loss.'));
			else {
				accept = true;
				bar(t('До', 'Before'), this.narrowTarget ? draft.layout.adaptive!.narrow : this.wide);
				bar(t('После', 'After'), this.proposal.layout);
				for (const line of this.proposal.lines) add(line);
			}
		} else {
			title = t('Справка', 'Help');
			if (segment && (context === 'segments' || context === 'inspector')) {
				if (draft.layout.adaptive && columns < draft.layout.adaptive.threshold) add(t('Правишь широкую строку. Сейчас видна узкая.', 'Editing the wide layout. The narrow one is visible.'));
				const reason = visibilityHint(draft.layout, position, columns, view, lang);
				if (position >= draft.layout.leftSegments.length + draft.layout.rightSegments.length) add(t('Сегмент выключен', 'Segment disabled'));
				else if (reason) add(reason);
			}
			for (const line of helpLines(context, position, detail, lang, segment)) add(line);
		}
		if (accept) add(t('Применить: Enter в редакторе.', 'Apply with Enter in the editor.'));
		this.page = Math.max(1, rows - 2);
		const last = Math.max(0, body.length - this.page);
		this.offset = Math.max(0, Math.min(last, this.offset));
		const scroll = last ? `${select ? 'Pg↑↓' : '↑↓'} ${this.offset+1}/${last+1}` : '';
		const action = accept ? t('Space в черновик', 'Space to draft') : '';
		const controls = [action, scroll, 'Esc'].filter(Boolean);
		if (accept && width(controls.join('  ')) > cells) controls[0] = 'Space';
		if (width(controls.join('  ')) > cells && scroll) controls[controls.length - 2] = select ? 'Pg↑↓' : '↑↓';
		const lines = [mint(title), ...body.slice(this.offset, this.offset + this.page), muted(controls.join('  '))];
		return lines.slice(0, rows).map(line => width(line) > cells && width(line) <= columns ? line : ' ' + clip(line, cells));
	}
}
