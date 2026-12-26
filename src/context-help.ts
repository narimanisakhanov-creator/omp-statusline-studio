import { segments, type Segment } from './model.ts';
import type { Words } from './fields.ts';

// Describe the reading, not the current (possibly private) session value.
export const segmentHelp: Record<Segment, Words> = {
	model: ['Активная модель и уровень мышления. E меняет название и лимит ширины.', 'Active model and reasoning level. E changes the label and width limit.'],
	mode: ['Текущий режим работы агента.', 'Current agent mode.'],
	path: ['Рабочая папка. OMP сокращает путь до удаления сегмента.', 'Working directory. OMP shortens it before dropping the segment.'],
	git: ['Ветка и счётчики изменений в репозитории. E настраивает их отдельно.', 'Repository branch and change counts. E configures each count.'],
	pr: ['Запрос на слияние текущей ветки, если он известен OMP.', 'Pull request for this branch, when known to OMP.'],
	context_pct: ['Доля занятого контекста. Может перейти в шкалу.', 'Share of the context window used. May move to the gauge.'],
	context_total: ['Вместимость контекста модели в токенах.', 'Model context capacity in tokens.'],
	token_in: ['Входные токены сессии.', 'Input tokens in this session.'], token_out: ['Выходные токены сессии.', 'Output tokens in this session.'],
	token_total: ['Суммарный расход токенов, не размер окна.', 'Total token use, not context capacity.'],
	token_rate: ['Скорость генерации, токенов в секунду.', 'Generation speed in tokens per second.'],
	cost: ['Стоимость по данным учёта OMP.', 'Cost from OMP accounting.'], usage: ['Остаток лимитов провайдера и их сбросы.', 'Provider allowance and resets.'],
	cache: ['Состояние кеширования запроса.', 'Request cache state.'], cache_read: ['Токены, прочитанные из кеша.', 'Tokens read from cache.'],
	cache_write: ['Токены, записанные в кеш.', 'Tokens written to cache.'], cache_hit: ['Доля попаданий в кеш.', 'Cache hit ratio.'],
	subagents: ['Активные субагенты. OMP сводит их в один значок.', 'Running subagents share a single OMP badge.'],
	status: ['Сообщения расширений, если они передали статус.', 'Messages from extensions that set a status.'],
	session_name: ['Название сессии. Сокращается до удаления.', 'Session title. Shortened before it is dropped.'],
	session: ['Идентификатор текущей сессии.', 'Current session identifier.'], time_spent: ['Время активной работы.', 'Active work duration.'],
	time: ['Местное время. E меняет формат и секунды.', 'Local clock. E adjusts format and seconds.'],
	pi: ['Логотип и таймер OMP. E управляет названием профиля.', 'OMP logo and timer. E controls the profile label.'],
	hostname: ['Имя компьютера, на котором запущен OMP.', 'Name of the host running OMP.'], tree: ['Положение в дереве диалога.', 'Position in the conversation tree.'],
	collab: ['Участники совместной работы.', 'Participants in a shared session.'], stream: ['Состояние трансляции.', 'Streaming status.'],
	vim: ['Режим ввода, когда включён Vim.', 'Input mode when Vim is enabled.'],
};

const styles: Words[] = [
	['Разделитель между соседними сегментами занимает место.', 'Separators between segments use horizontal space.'],
	['Где показывать заполнение контекста. Вид зависит от рамки OMP.', 'Where to show context usage. Appearance depends on the OMP frame.'],
	['Оставляет фон терминала под строкой.', 'Lets the terminal background show through.'],
	['Использует цвет сессии для выделения строки.', 'Uses the session accent to highlight the line.'],
	['Показывает статусы хуков под строкой.', 'Shows hook status below the bar.'],
	['Цвет дополнительной строки нулевых счётчиков.', 'Colour of the additional zero-counter row.'],
	['Показывает нули отдельно, а не вместо отсутствующих данных.', 'Shows zeros separately, not in place of missing readings.'],
];

export function helpLines(context: string, position: number, detail: string, lang: 0|1, segment?: Segment) {
	const t = (ru:string, en:string) => lang ? en : ru;
	const lines = [detail];
	if (context === 'previous') return [...lines, t('Сравнение с предыдущей применённой строкой. ↑↓ листают. Space сразу восстанавливает её; Esc не меняет профиль.', 'Compare with the previous applied line. ↑↓ page through changes. Space restores it immediately; Esc leaves the profile alone.')];
	if (context === 'comparison') return [...lines, t('A сравнивает пресет с черновиком без загрузки. B сравнивает профиль с черновиком.', 'A compares a preset to the draft without loading. B compares the profile to the draft.'), t('←→ ширина · Tab обзор · ↑↓ прокрутка · Esc назад', '←→ width · Tab overview · ↑↓ scroll · Esc back')];
	const dialogs: Record<string, Words> = {
		restore: ['Space возвращает исходную строку в профиль сразу. Несохранённые правки будут потеряны. Esc назад.', 'Space immediately restores the original profile line. Unsaved edits are lost. Esc goes back.'],
		failure: ['Enter или Esc возвращает к несохранённым правкам. Перед повтором проверь профиль и библиотеку.', 'Enter or Esc returns to unsaved edits. Check profile and library before retrying.'],
		menu: ['↑↓ выбрать действие · Enter открыть · Esc назад. Встроенный пресет можно скопировать, но нельзя переименовать или удалить.', '↑↓ select · Enter open · Esc back. Built-ins can be copied, not renamed or deleted.'],
		files: ['↑↓ файл · Enter выбрать или повторить чтение после исправления · Esc назад. Импорт создаёт личный пресет, но не загружает его.', '↑↓ file · Enter select or retry after fixing the file · Esc back. Import adds a personal preset without loading it.'],
		message: ['Enter или Esc закрывает сообщение.', 'Enter or Esc dismisses the message.'],
		replace: ['Space заменяет выбранный пресет черновиком. Esc назад. Z отменяет замену до выхода.', 'Space replaces the selected preset with the draft. Esc back. Z undoes replacement before exit.'],
		delete: ['Space помечает пресет к удалению вместе со звездой. Esc назад. Z отменяет удаление до выхода.', 'Space stages deletion including the star. Esc back. Z undoes deletion before exit.'],
		export: ['Space сразу создаёт JSON выбранного пресета. Выход из редактора не удалит файл. Esc назад.', 'Space writes the selected preset to JSON immediately. Leaving Studio will not remove it. Esc back.'],
		exit: ['↑↓ выбор · Enter подтвердить · Esc к правкам. Сохранение библиотеки не применяет черновик к профилю.', '↑↓ select · Enter confirm · Esc resume editing. Saving the library does not apply the draft to the profile.'],
	};
	if (dialogs[context]) return [dialogs[context][lang]];
	if (segment) {
		lines.push(`${segments[segment][lang]} · ${segmentHelp[segment][lang]}`);
		if (context === 'inspector') lines.push(t('↑↓ поле · ←→ значение · Enter оставить · Esc отменить настройки', '↑↓ field · ←→ value · Enter keep · Esc revert inspector edits'));
		else lines.push(t('Space вкл/выкл · ←→ сторона · +/− порядок · E настройки · T сбросы в демо', 'Space toggle · ←→ side · +/− reorder · E settings · T demo resets'));
	} else if (context === 'style') {
		lines.push(styles[position]?.[lang] ?? '', t('←→ или Space меняют значение.', '←→ or Space changes the value.'));
	} else lines.push(t('Стрелки выбирают без загрузки. Space загрузить · A/Ф сравнить · F/А или / поиск', 'Arrows select without loading. Space load · A compare · F or / search'),
		t('K/Л отметка избранного · * перейти к следующему', 'K toggle favourite · * jump to next favourite'),
		t('M меню · C копия · N имя · D удалить · I импорт · X экспорт', 'M menu · C copy · N rename · D delete · I import · X export'));
	lines.push(t('Tab вкладка · S сохранить пресет · Z/Y отмена/повтор', 'Tab section · S save preset · Z/Y undo/redo'),
		t('W/Ц узкая и широкая строки · O/Щ оптимизация', 'W narrow and wide layouts · O optimise'),
		t('J/О история применений · P предыдущая · R исходная', 'J applied history · P previous · R original'),
		t('B до/после · V демо/снимок · F5 обновить · G/П диагностика · L язык', 'B compare · V demo/snapshot · F5 refresh · G diagnostics · L language'),
		t('Enter в редакторе применяет ко всему профилю. Esc выходит.', 'Enter in the main editor applies to the whole profile. Esc exits.'));
	return lines;
}
