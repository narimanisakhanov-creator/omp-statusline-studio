const lang = document.documentElement.lang;
const text = (en, ru) => lang === 'ru' ? ru : en;
const screenImage = document.querySelector('#screen');
const caption = document.querySelector('#caption');
const expand = document.querySelector('#expand');
const presets = document.querySelectorAll('[data-preset]');
const readyPreset = document.querySelector('#ready-preset');
const genericPreset = readyPreset.textContent;
let studio;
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
  const example = document.querySelector('[data-preset][aria-pressed="true"]');
  readyPreset.textContent = studio?.presets.some(preset => preset.name === example.textContent)
    ? example.textContent : genericPreset;
  const failed = screenImage.complete && !screenImage.naturalWidth;
  expand.hidden = failed;
  caption.textContent = failed
    ? text('Screenshot unavailable. Try another preset.', 'Снимок недоступен. Выбери другой пресет.')
    : example.dataset.caption;
}

screenImage.addEventListener('load', showScreenState);
screenImage.addEventListener('error', showScreenState);
showScreenState();
for (const button of presets) {
  button.addEventListener('keydown', navigateChoices);
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    for (const item of presets) item.setAttribute('aria-pressed', item === button);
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
  // Local example for offline use, in the same format as the release catalog.
  const localSegments = {
    model: ['Модель', 'Model'],
    mode: ['Режим', 'Mode'],
    path: ['Папка', 'Directory'],
    git: ['Ветка Git', 'Git branch'],
    pr: ['Пул-реквест', 'Pull request'],
    context_pct: ['Контекст, %', 'Context %'],
    context_total: ['Размер окна', 'Context window'],
    token_in: ['Входящие токены', 'Input tokens'],
    token_out: ['Исходящие токены', 'Output tokens'],
    token_total: ['Всего токенов', 'Total tokens'],
    token_rate: ['Токенов в секунду', 'Tokens per second'],
    cost: ['Стоимость', 'Cost'],
    usage: ['Лимиты аккаунта', 'Account limits'],
    cache: ['Состояние кеша', 'Cache state'],
    cache_read: ['Чтение кеша', 'Cache reads'],
    cache_write: ['Запись кеша', 'Cache writes'],
    cache_hit: ['Попадания в кеш', 'Cache hit rate'],
    subagents: ['Субагенты', 'Subagents'],
    status: ['Статусы расширений', 'Extension status'],
    session_name: ['Название сессии', 'Session title'],
    session: ['ID сессии', 'Session ID'],
    time_spent: ['Время работы', 'Active time'],
    time: ['Часы', 'Clock'],
    pi: ['Логотип и таймер', 'Logo and timer'],
    hostname: ['Компьютер', 'Hostname'],
    tree: ['Дерево диалога', 'Conversation tree'],
    collab: ['Участники', 'Collaboration'],
    stream: ['Трансляция', 'Stream'],
    vim: ['Режим Vim', 'Vim mode'],
  };
  const localFlow = {
    name: 'Flow', ru: 'Скорость, длительность и часы', en: 'Throughput, elapsed time and clock',
    layout: {
      leftSegments: ['model', 'token_rate', 'token_total'], rightSegments: ['time_spent', 'time'],
      separator: 'slash', contextLine: 'percentage', compactThinkingLevel: true,
      transparent: false, sessionAccent: true, showHookStatus: true,
      segmentOptions: { time: { format: '24h', showSeconds: true } },
    },
  };
  const locale = lang === 'ru' ? 0 : 1;
  const form = document.querySelector('#layout-builder');
  const base = form.querySelector('#base-preset');
  const description = form.querySelector('#preset-description');
  const separator = form.querySelector('#separator');
  const gauge = form.querySelector('#gauge');
  const reset = form.querySelector('#reset-flow');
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
  let segments;
  let baseLayout;
  let initial = localFlow;
  let started = false;
  for (const type of ['focusin', 'input', 'click', 'submit']) {
    form.addEventListener(type, () => { started = true; }, { once: true });
  }

  // Use the buttons themselves as ordered slots. Copies of a segment move independently.
  function slot(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.segment = id;
    button.textContent = segments[id][locale];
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

  function loadPreset(preset) {
    const labels = studio?.segments ?? localSegments;
    if (segments !== labels) {
      segments = labels;
      if (studio) base.options[0].remove();
      choice.replaceChildren();
      for (const [id, pair] of Object.entries(segments)) {
        choice.add(new Option(pair[locale], id));
      }
    }
    baseLayout = preset.layout;
    base.value = studio ? preset.name : '';
    description.textContent = preset[lang];
    left.replaceChildren(...baseLayout.leftSegments.map(slot));
    right.replaceChildren(...baseLayout.rightSegments.map(slot));
    choice.value = segments.git ? 'git' : choice.options[0].value;
    separator.value = baseLayout.separator;
    gauge.value = baseLayout.contextLine;
    name.value = Array.from(text('My ', 'Мой ') + preset.name).slice(0, 32).join('').trimEnd();
    name.setCustomValidity('');
    clearDownload();
    select(left.lastElementChild || right.firstElementChild);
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
  form.addEventListener('reset', event => {
    event.preventDefault();
    loadPreset(initial);
    help.open = false;
  });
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
      ...baseLayout,
      leftSegments: ids(left), rightSegments: ids(right),
      separator: separator.value, contextLine: gauge.value,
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

  async function loadCatalog() {
    const data = await window.JimmyReleases?.ready;
    if (!data?.studio?.presets?.length || !data.studio.segments) return;
    studio = data.studio;
    showScreenState();
    initial = studio.presets.find(preset => preset.name === 'Flow') ?? studio.presets[0];
    reset.textContent = text(`Reset to ${initial.name}`, `Вернуть ${initial.name}`);
    for (const preset of studio.presets) base.add(new Option(preset.name, preset.name));
    base.disabled = false;
    base.addEventListener('change', () => {
      loadPreset(studio.presets.find(preset => preset.name === base.value));
    });
    // Keep an active local draft until the user chooses a preset or resets it.
    if (!started) loadPreset(initial);
  }

  loadPreset(localFlow);
  if (window.JimmyReleases) loadCatalog();
  else window.addEventListener('jimmy-releases', loadCatalog, { once: true });
  document.querySelector('#builder-fallback').hidden = true;
  form.hidden = false;
  document.querySelector('#import-shortcut').hidden = false;
  openImportHelp();
}

initBuilder();
