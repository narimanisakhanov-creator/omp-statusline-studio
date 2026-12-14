[![HOL Guard](https://img.shields.io/endpoint?url=https%3A%2F%2Fhol.org%2Fapi%2Fregistry%2Fbadges%2Fplugin%3Fslug%3Dnarimanisakhanov-creator%252Fomp-statusline-studio%26metric%3Drelease)](https://hol.org/registry/plugins/narimanisakhanov-creator%2Fomp-statusline-studio?utm_source=hol_marketplace&utm_medium=plugins_badge&utm_campaign=plugins&utm_content=narimanisakhanov-creator%2Fomp-statusline-studio&ref=plugin-author-6fdb66d7)

<div align="center">
  <h1><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/logo.png">
    <img src="assets/logo.gif" alt="Statusline Studio" width="100%">
  </picture></h1>
  <p>Настрой строку состояния <a href="https://github.com/can1357/oh-my-pi">Oh My Pi</a> в терминале. Выбери один из шести пресетов или создай свой.</p>
  <p>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest"><img src="https://img.shields.io/github/v/release/narimanisakhanov-creator/omp-statusline-studio?label=release&amp;color=168574" alt="Последний релиз"></a>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml?query=branch%3Amain"><img src="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml/badge.svg?branch=main" alt="Тесты в main"></a>
    <a href="https://github.com/can1357/oh-my-pi/tree/v19.6.1"><img src="https://img.shields.io/badge/OMP-19.6.0%20%7C%2019.6.1-5162a5" alt="Проверено на OMP 19.6.0 и 19.6.1"></a>
  </p>
  <p>
    <a href="https://narimanisakhanov-creator.github.io/omp-statusline-studio/ru.html">Сайт</a> &ensp;
    <strong><a href="https://narimanisakhanov-creator.github.io/omp-statusline-studio/ru.html#demo">Демо без установки</a></strong> &ensp;
    <a href="#установка">Установка</a> &ensp;
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions">Обсуждения</a> &ensp;
    <a href="README.en.md">English</a>
  </p>
  <img src="assets/presets-ru.gif" alt="Сравнение Forge и Flow с текущим пресетом Orbit и применение Flow">
</div>

[Снимок редактора с пресетом Forge (PNG)](https://narimanisakhanov-creator.github.io/omp-statusline-studio/forge-ru.png)

## Установка

Понадобятся Oh My Pi (OMP) и Git. **В терминале** добавь каталог плагина и установи Studio:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

**В новой сессии OMP** введи `/statusline ru` и нажми `Enter`.

1. Стрелками `↑` `↓` посмотри, как выглядят пресеты.
2. Нажми `Пробел`, чтобы загрузить выбранный пресет в черновик.
3. В основном окне `Enter` применит черновик **ко всему профилю**. Если просто смотришь, нажми `Esc` для выхода без сохранения.

![Ввод /statusline ru и открытие вкладки «Пресеты»](assets/open-ru.gif)

<details>
<summary>Какую строку выбрать?</summary>

| Пресет | Что в строке |
| --- | --- |
| **Orbit** | Модель, папка, контекст и стоимость |
| **Focus** | Модель и процент контекста для узкого окна |
| **Forge** | Ветка Git, изменения, PR и модель |
| **Flow** | Скорость, токены, время работы и часы |
| **Ledger** | Расходы, лимиты и кеш |
| **Relay** | Субагенты, расширения, участники и трансляция |

</details>

[Свой пресет](#свой-пресет) · [Сравнение](#сравнить-с-текущей-строкой) · [Сегменты](#настроить-сегмент) · [Управление пресетами](#управление-пресетами) · [Справка](#справка)

## Свой пресет

1. Выбери **Flow** и нажми `Пробел`. Клавишей `Tab` открой **Состав**.
2. Выдели **Всего токенов** и нажми `→`, чтобы перенести счётчик вправо.
3. Нажми `S`, введи `Dev` и подтверди имя клавишей `Enter`.
4. Нажми **`Enter` ещё раз**, чтобы сохранить и применить **Dev**.

![Перенос счётчика, ввод имени Dev и отметка «Активен» при повторном открытии](assets/dev-ru.gif)

## Сравнить с текущей строкой

Нажми `B` (`И`). Сверху увидишь строку профиля на момент открытия Studio, снизу черновик. Обе строки используют один снимок. Если сравниваешь пресет, сначала загрузи его пробелом.

- `←` `→` меняют ширину предпросмотра: ширина окна или меньше (50, 80, 120 колонок).
- `↑` `↓` прокручивают изменения. `V` меняет режим, `F5` обновляет снимок.
- Нажми `Esc` или `B`, чтобы вернуться. Здесь `Enter` ничего не применяет.

## Настроить сегмент

В **Составе** видны даже скрытые сегменты. На схеме под строкой выбранный сегмент выделен скобками.

1. Стрелками `↑` `↓` выбери **Модель** и нажми `E` (`У`). В широком окне настройки откроются справа, в узком заменят список.
2. Меняй **Ширину модели** стрелками `←` `→` или пробелом. Сравни образец с моделью в полной строке.
3. `Enter` оставит правки в черновике, `Esc` отменит правки этой панели.

Так же можно настроить папку, Git, часы, логотип и лимиты аккаунта. Отключённый сегмент не включится сам. Копии перемещаются отдельно, но формат у них общий.

Разделитель, шкалу, фон и цвет сессии выбирай в **Стиле**.

## Управление пресетами

В **Пресетах** нажми `M` (`Ь`), чтобы открыть меню **Действия**, или используй клавиши:

| Клавиша | Действие |
| --- | --- |
| `C` (`С`) | Скопировать выбранный пресет, даже встроенный, не меняя черновик. |
| `N` (`Т`) | Переименовать личный пресет. Подтверди имя клавишей `Enter`. |
| `D` (`В`) или `Delete` | Удалить личный пресет. Подтверди пробелом. |
| `X` (`Ч`) | Экспортировать выбранный пресет. Пробел сразу записывает файл. |
| `I` (`Ш`) | Импортировать пресет. Выбери файл клавишей `Enter`, затем подтверди имя или введи новое. |

`S` (`Ы`) создаёт пресет из **черновика**, а не из выбранной строки. Чтобы заменить личный пресет, введи его имя и подтверди пробелом.

Копию или импортированный пресет загрузи пробелом. В основном окне `Enter` сохраняет библиотеку и применяет черновик. `Esc` отменяет правки, но не удаляет экспортированные файлы.

`Z` (`Я`) отменяет правку, `Y` (`Н`) повторяет её. До выхода доступны последние 64 действия. Правки одной панели считаются одним действием.

### Перенос в другой профиль

Путь к профилю покажет `omp config path`. Скопируй `.json` из `statusline-presets/` в такую же подпапку другого профиля. Создай её, если нужно. Там открой **Пресеты** и нажми `I`.

- Нужен файл, не ссылка. В имени допустимы буквы, цифры, пробелы, дефис и подчёркивание.
- Если имя занято, экспорт создаст отдельный файл, а импорт попросит другое имя.
- В файле только версия формата, имя и раскладка пресета. Лимиты: 16 КиБ и 64 сегмента на сторону. Библиотеки 1.1 совместимы без преобразования.

## Справка

<details>
<summary>Клавиши, язык и демоданные</summary>

- `Tab` и `Shift+Tab` переключают вкладки.
- В **Составе** `Пробел` скрывает сегмент или возвращает его на прежнее место. `←` `→` меняют сторону, `-` `+` меняют порядок.
- `L` (`Д`) меняет язык. `/statusline` использует сохранённый язык или язык системы. `/statusline en` открывает английскую версию.
- `V` (`М`) переключает **Снимок** и **Демо**. В снимке только данные сессии. `F5` обновляет их без потери правок.

Если в OMP включена интеграция с Git, Studio читает локальный статус Git или jj. Данные о PR и лимитах аккаунта из сети не запрашивает.

В **Демо** есть примеры PR, лимитов, времени работы, статусов расширений, участников и трансляции.

</details>

<details>
<summary>Почему в OMP стоит custom и куда пропали сегменты?</summary>

OMP называет пользовательскую раскладку `custom`. В Studio **Активен** отмечает применённый пресет, а `›` указывает на выбранный для просмотра.

Если проект переопределяет `statusLine.*`, Studio не откроется. Запусти OMP из каталога без этих переопределений, чтобы изменить строку профиля.

Выбери скрытый сегмент в **Составе**. Подсказка объяснит причину: нехватка места или данных, настройки Git или перенос значения на шкалу.

Если имя модели обрезано, открой **Состав → Модель**, нажми `E` и проверь **Ширину модели** и **Имя модели**.

Включи **Стиль → Нулевые счётчики**, чтобы видеть нули под полем ввода. **Цвет нулей** из темы OMP действует на весь профиль и не экспортируется с пресетом.

OMP 19.6.x не поддерживает произвольные цвета отдельных сегментов. Смена папки и размера окна не меняет профиль.

</details>

<details>
<summary>Что сохраняется и как вернуть прежнюю строку?</summary>

Studio меняет только `statusLine.*` в OMP. Телеметрии и запросов к модели нет.

`statusline-studio.json` в папке из `omp config path` хранит пресеты, имя активного пресета, язык, настройки нулей и исходную строку. Лимит: 100 пресетов, до 32 символов в имени. Регистр не учитывается.

**Вернуть строку.** Нажми `R` (`К`) и подтверди пробелом. Studio вернёт строку до первого применения и уберёт ряд нулей. Сохранённые пресеты останутся, черновик пропадёт. `Esc` отменит возврат без потери правок и истории.

**Вернуть библиотеку.** Выполни `/statusline recover` и подтверди. Studio восстановит библиотеку и настройки нулей из копии, не меняя `statusLine.*`. Основной файл для этого не нужен.

- При первом сохранении Studio создаёт `statusline-studio.json.bak`, затем хранит в нём предыдущую версию. Без правок копия не меняется.
- При восстановлении исправная библиотека станет новой `.bak`. Повреждённую Studio сохранит в `.corrupt-…`. Более новый формат Studio не перезапишет.

</details>

<details>
<summary>Обновление и удаление</summary>

Чтобы включить автообновление при запуске, выбери **`/settings` → Автообновление маркетплейса → Авто** (`auto`) или выполни команду ниже. Это затронет **все плагины Marketplace** в профиле и текущем проекте.

```sh
omp config set marketplace.autoUpdate auto
```

OMP проверяет каталоги старше 24 часов. Чтобы обновить только Studio, выполни команды и начни новую сессию:

```sh
omp plugin marketplace update omp-statusline-studio
omp plugin upgrade omp-statusline-studio@omp-statusline-studio --scope user
```

Чтобы вернуть исходную строку, нажми `R` и подтверди пробелом **до удаления**. Иначе последняя раскладка останется в OMP.

```sh
omp plugin uninstall omp-statusline-studio@omp-statusline-studio --scope user
omp plugin marketplace remove omp-statusline-studio
```

</details>

<details>
<summary>Разработка и проверка с Bun 1.4.4</summary>

```sh
bun install --ignore-scripts --frozen-lockfile
bun run typecheck
bun test
omp --profile studio-dev --no-extensions -e ./index.ts
```

[Как проверить правку в отдельном профиле и открыть pull request](https://github.com/narimanisakhanov-creator/omp-statusline-studio/blob/main/CONTRIBUTING.md)

</details>

## Обратная связь

[Задать вопрос или поделиться раскладкой](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions) · [Сообщить об ошибке](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) · [Предложить функцию](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml)

Обсуждения и обращения публичны. Не публикуй профиль, ключи и переписку. На снимках скрой пути, ветки Git и имена сессий. Об уязвимостях сообщай по [отдельной инструкции](https://github.com/narimanisakhanov-creator/omp-statusline-studio/blob/main/SECURITY.md).

Если Studio пригодилась, можно поставить звезду репозиторию на GitHub.

[Русские настройки OMP](https://github.com/narimanisakhanov-creator/omp-settings-ru) &ensp; [MIT](LICENSE)

Встроенные пресеты основаны на раскладках [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT).
