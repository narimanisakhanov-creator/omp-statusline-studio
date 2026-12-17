const lang = document.documentElement.lang;
const text = (en, ru) => lang === 'ru' ? ru : en;
const screenImage = document.querySelector('#screen');
const caption = document.querySelector('#caption');
const expand = document.querySelector('#expand');
const presets = document.querySelectorAll('[data-preset]');
const zoom = document.querySelector('#zoom');
const large = zoom.querySelector('img');

function metric(event) {
  document.dispatchEvent(new CustomEvent('jimmy:metric', { detail: { event } }));
}

function navigateChoices(event) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const item = event.target;
  let next;
  switch (event.key) {
    case 'ArrowLeft': next = item.previousElementSibling; break;
    case 'ArrowRight': next = item.nextElementSibling; break;
    case 'Home': next = item.parentElement.firstElementChild; break;
    case 'End': next = item.parentElement.lastElementChild; break;
    default: return;
  }
  event.preventDefault();
  if (next && next !== item) {
    next.focus();
    next.click();
  }
}

function showScreenState() {
  const failed = screenImage.complete && !screenImage.naturalWidth;
  expand.hidden = failed;
  caption.textContent = failed
    ? text('Screenshot unavailable. Try another preset.', 'Снимок недоступен. Выбери другой пресет.')
    : document.querySelector('[data-preset][aria-pressed="true"]').dataset.caption;
}

screenImage.addEventListener('load', showScreenState);
screenImage.addEventListener('error', showScreenState);
showScreenState();
for (const button of presets) {
  button.addEventListener('keydown', navigateChoices);
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    for (const item of presets) item.setAttribute('aria-pressed', item === button);
    document.querySelector('#ready-preset').textContent = button.textContent;
    screenImage.src = `${button.dataset.preset}-${lang}.png`;
    screenImage.alt = button.dataset.alt;
    expand.href = screenImage.src;
    showScreenState();
  });
}

document.querySelector('.presets').hidden = false;
if (zoom.showModal) {
  expand.setAttribute('aria-haspopup', 'dialog');
  expand.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    large.src = screenImage.src;
    large.alt = screenImage.alt;
    document.querySelector('#zoom-title').textContent = document.querySelector('[data-preset][aria-pressed="true"]').textContent;
    zoom.showModal();
    large.parentElement.scrollLeft = 0;
  });
  zoom.addEventListener('click', event => {
    if (event.target === zoom) zoom.close();
  });
  zoom.addEventListener('close', () => expand.focus({ preventScroll: true }));
}

const video = document.querySelector('#demo video');
const videoError = document.querySelector('.video-error');
video.addEventListener('error', () => { videoError.hidden = false; });
video.addEventListener('loadeddata', () => { videoError.hidden = true; });
video.addEventListener('playing', () => metric('demo_start'), { once: true });

for (const button of document.querySelectorAll('[data-copy]')) {
  const code = document.getElementById(button.dataset.copy);
  const feedback = button.parentElement.querySelector('[role=status]');
  let reset;
  button.hidden = false;
  button.addEventListener('click', async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(code.textContent);
      feedback.textContent = text('Copied', 'Скопировано');
      if (code.id === 'cmd0' || code.id === 'cmd1') metric('install_copy');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = text('Copy the selected text', 'Скопируй выделенный текст');
    }
    reset = setTimeout(() => { feedback.textContent = ''; }, 3500);
  });
}

function initBuilder() {
  // Portable v1 segment IDs and labels from Studio's src/model.ts.
  const segments = {
    model: text('Model', 'Модель'),
    mode: text('Mode', 'Режим'),
    path: text('Directory', 'Папка'),
    git: text('Git branch', 'Ветка Git'),
    pr: text('Pull request', 'Пул-реквест'),
    context_pct: text('Context %', 'Контекст, %'),
    context_total: text('Context window', 'Размер окна'),
    token_in: text('Input tokens', 'Входящие токены'),
    token_out: text('Output tokens', 'Исходящие токены'),
    token_total: text('Total tokens', 'Всего токенов'),
    token_rate: text('Tokens per second', 'Токенов в секунду'),
    cost: text('Cost', 'Стоимость'),
    usage: text('Account limits', 'Лимиты аккаунта'),
    cache: text('Cache state', 'Состояние кеша'),
    cache_read: text('Cache reads', 'Чтение кеша'),
    cache_write: text('Cache writes', 'Запись кеша'),
    cache_hit: text('Cache hit rate', 'Попадания в кеш'),
    subagents: text('Subagents', 'Субагенты'),
    status: text('Extension status', 'Статусы расширений'),
    session_name: text('Session title', 'Название сессии'),
    session: text('Session ID', 'ID сессии'),
    time_spent: text('Active time', 'Время работы'),
    time: text('Clock', 'Часы'),
    pi: text('Logo and timer', 'Логотип и таймер'),
    hostname: text('Hostname', 'Компьютер'),
    tree: text('Conversation tree', 'Дерево диалога'),
    collab: text('Collaboration', 'Участники'),
    stream: text('Stream', 'Трансляция'),
    vim: text('Vim mode', 'Режим Vim'),
  };
  const form = document.querySelector('#layout-builder');
  const left = form.querySelector('#left');
  const right = form.querySelector('#right');
  const selection = form.querySelector('#selection');
  const choice = form.querySelector('#segment');
  const earlier = form.querySelector('#earlier');
  const later = form.querySelector('#later');
  const switchSide = form.querySelector('#switch-side');
  const remove = form.querySelector('#remove');
  const addLeft = form.querySelector('#add-left');
  const addRight = form.querySelector('#add-right');
  const name = form.querySelector('#preset-name');
  const download = form.querySelector('#download');
  const status = form.querySelector('#download-status');
  const help = form.querySelector('#import-help');
  const file = help.querySelector('[data-import-file]');
  const fileHint = file.textContent;
  let edited = false;

  function openImportHelp() {
    if (location.hash === '#import-help') help.open = true;
  }
  window.addEventListener('hashchange', openImportHelp);

  function clearDownload() {
    status.textContent = '';
    file.textContent = fileHint;
  }

  function changed() {
    if (!edited) {
      edited = true;
      metric('builder_change');
    }
    if (status.textContent) clearDownload();
  }

  const maxPerSide = 64;
  let selected;

  for (const [id, label] of Object.entries(segments)) {
    choice.add(new Option(label, id, id === 'git', id === 'git'));
  }

  // Use the buttons themselves as ordered slots. Copies of a segment move independently.
  function slot(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.segment = id;
    button.textContent = segments[id];
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('keydown', navigateChoices);
    button.addEventListener('click', () => select(button));
    return button;
  }

  function select(button) {
    selected?.setAttribute('aria-pressed', 'false');
    selected = button;
    const onLeft = selected?.parentElement === left;
    const active = document.activeElement;
    addLeft.disabled = left.childElementCount >= maxPerSide;
    addRight.disabled = right.childElementCount >= maxPerSide;
    earlier.disabled = !selected?.previousElementSibling;
    later.disabled = !selected?.nextElementSibling;
    switchSide.disabled = !selected || (onLeft ? addRight.disabled : addLeft.disabled);
    switchSide.textContent = onLeft ? text('Move right', 'Вправо') : text('Move left', 'Влево');
    remove.disabled = download.disabled = !selected;
    if (selected) {
      selected.setAttribute('aria-pressed', 'true');
      const side = selected.parentElement;
      const position = Array.prototype.indexOf.call(side.children, selected) + 1;
      const label = onLeft ? text('left', 'слева') : text('right', 'справа');
      selection.textContent = `${selected.textContent}: ${label}, ${position} ${text('of', 'из')} ${side.childElementCount}`;
      if (side.scrollHeight > side.clientHeight) {
        const bottom = selected.offsetTop + selected.offsetHeight;
        if (selected.offsetTop < side.scrollTop) side.scrollTop = selected.offsetTop;
        else if (bottom > side.scrollTop + side.clientHeight) side.scrollTop = bottom - side.clientHeight;
      }
    } else {
      selection.textContent = text('Add a segment to download a preset.', 'Добавь сегмент, чтобы скачать пресет.');
    }
    if (active.disabled && form.contains(active)) (selected || choice).focus();
  }

  function restoreFlow() {
    left.replaceChildren(slot('model'), slot('token_rate'), slot('token_total'));
    right.replaceChildren(slot('time_spent'), slot('time'));
    name.setCustomValidity('');
    clearDownload();
    help.open = false;
    select(left.lastElementChild);
  }

  earlier.addEventListener('click', () => {
    selected.previousElementSibling.before(selected);
    changed();
    select(selected);
  });
  later.addEventListener('click', () => {
    selected.nextElementSibling.after(selected);
    changed();
    select(selected);
  });
  switchSide.addEventListener('click', () => {
    (selected.parentElement === left ? right : left).append(selected);
    changed();
    select(selected);
  });
  remove.addEventListener('click', () => {
    const neighbor = selected.nextElementSibling || selected.previousElementSibling;
    selected.remove();
    changed();
    select(neighbor || left.firstElementChild || right.firstElementChild);
  });
  for (const [button, side] of [[addLeft, left], [addRight, right]]) {
    button.addEventListener('click', () => {
      const item = slot(choice.value);
      side.append(item);
      changed();
      select(item);
    });
  }
  form.addEventListener('reset', restoreFlow);
  form.addEventListener('input', event => {
    if (event.target !== choice) changed();
  });
  name.addEventListener('input', () => name.setCustomValidity(''));

  function ids(side) {
    return Array.from(side.children, button => button.dataset.segment);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = name.value.trim();
    if (!value || Array.from(value).length > 32 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value)) {
      name.setCustomValidity(text(
        'Use 1 to 32 characters without control characters.',
        'Введи от 1 до 32 знаков без управляющих символов.'
      ));
      name.reportValidity();
      return;
    }
    const layout = {
      leftSegments: ids(left), rightSegments: ids(right),
      separator: form.querySelector('#separator').value,
      contextLine: form.querySelector('#gauge').value,
      compactThinkingLevel: true, transparent: false, sessionAccent: true, showHookStatus: true,
      segmentOptions: { time: { format: '24h', showSeconds: true } },
    };
    const preset = { version: 1, name: value, layout };
    const link = document.createElement('a');
    // Prefix keeps device names safe on Windows; the preset name itself is unchanged.
    link.download = `studio-${preset.name.replace(/[^\p{L}\p{M}\p{N}_ -]+/gu, '_')}.json`;
    const blob = new Blob([JSON.stringify(preset, null, 2), '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    file.textContent = link.download;
    status.textContent = `${text('Check Downloads', 'Проверь «Загрузки»')}: ${link.download}`;
    help.open = true;
    status.scrollIntoView({ block: 'start' });
    metric('preset_download');
  });

  restoreFlow();
  document.querySelector('#builder-fallback').hidden = true;
  form.hidden = false;
  document.querySelector('#import-shortcut').hidden = false;
  openImportHelp();
}

initBuilder();
