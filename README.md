<div align="center">
  <h1><img src="assets/logo.png" alt="Statusline Studio" width="100%"></h1>
  <p>Настрой строку состояния <a href="https://github.com/can1357/oh-my-pi">Oh My Pi</a> в терминале. Выбери один из шести пресетов или собери свой.</p>
  <p>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest"><img src="https://img.shields.io/github/v/release/narimanisakhanov-creator/omp-statusline-studio?label=release&amp;color=168574" alt="Последний релиз"></a>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml?query=branch%3Amain"><img src="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml/badge.svg?branch=main" alt="Тесты в main"></a>
    <a href="https://github.com/can1357/oh-my-pi/tree/v19.6.0"><img src="https://img.shields.io/badge/OMP-19.6.0-5162a5" alt="Проверено на OMP 19.6.0"></a>
  </p>
  <p>
    <a href="#установка">Установка</a> ·
    <a href="#свой-пресет">Свой пресет</a> ·
    <a href="#справка">Справка</a> ·
    <a href="README.en.md">English</a>
  </p>
  <img src="assets/presets-ru.gif" alt="Сравнение Forge и Flow с текущим пресетом Orbit и применение Flow">
</div>

## Установка

Нужны OMP и Git. Выполни в терминале:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

Для автоматической установки обновлений при запуске рекомендуем **`/settings` → Автообновление маркетплейса → Авто** (`auto`). Это касается **всех плагинов Marketplace** в профиле и текущем проекте.

В новой сессии OMP введи **`/statusline ru`** и нажми `Enter`.

![Ввод /statusline ru и открытие вкладки «Пресеты»](assets/open-ru.gif)

`↑` `↓` показывают пресет, `Пробел` загружает его в черновик. `Enter` применяет черновик ко всему профилю, `Esc` закрывает редактор без сохранения.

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

## Свой пресет

1. Выбери **Flow**, нажми `Пробел`, затем `Tab` для перехода в **Состав**.
2. Выдели **Всего токенов** и нажми `→`, чтобы перенести счётчик вправо.
3. Нажми `S`, введи `Dev` и подтверди имя клавишей `Enter`.
4. **Нажми `Enter` ещё раз**, чтобы сохранить и применить **Dev**.

![Перенос счётчика, ввод имени Dev и отметка «Активен» при повторном открытии](assets/dev-ru.gif)

## Справка

<details>
<summary>Клавиши, язык и демоданные</summary>

- `Tab` / `Shift+Tab` переключают вкладки. В **Составе** `Пробел` включает или скрывает сегмент, `←` `→` меняют сторону, `-` `+` меняют порядок.
- `D` / `Delete` удаляет личный пресет. Удаление и перезапись подтверди пробелом. Лимит: 100 пресетов, до 32 символов в имени без учёта регистра.
- `L` меняет язык. `/statusline` использует сохранённый язык или язык системы. `/statusline en` открывает английскую версию.
- `V` переключает снимок сессии и демоданные, как на GIF. `~` отмечает примерное значение.

</details>

<details>
<summary>Почему в OMP стоит custom и куда пропали поля?</summary>

OMP называет свою раскладку `custom`. Studio показывает её имя, например **Dev**. **Активен** отмечает применённую строку, `›` указывает на вариант для просмотра. Проверь настройки проекта, если они переопределяют профиль.

В узком окне OMP скрывает часть полей. Для полного имени модели проверь **Стиль → Ширина модели** или **Имя модели → ID**. Включи **Стиль → Нулевые счётчики**, чтобы видеть нули отдельным рядом под полем ввода.

</details>

<details>
<summary>Что сохраняется и как вернуть прежнюю строку?</summary>

Studio меняет только `statusLine.*` в настройках OMP. В папке из `omp config path` файл `statusline-studio.json` хранит пресеты, активное имя, язык, настройку нулей и строку до первого применения. Телеметрии и запросов к модели нет.

Нажми `R` и подтверди возврат. Исходная строка восстановится, дополнительный ряд исчезнет. Личные пресеты останутся, несохранённый черновик пропадёт.

</details>

<details>
<summary>Автообновление, ручное обновление и удаление</summary>

Включить `auto` для всех плагинов Marketplace из терминала:

```sh
omp config set marketplace.autoUpdate auto
```

OMP пытается обновить каталоги старше 24 часов. Чтобы обновить только Studio сразу, выполни команды и начни новую сессию:

```sh
omp plugin marketplace update omp-statusline-studio
omp plugin upgrade omp-statusline-studio@omp-statusline-studio --scope user
```

Чтобы вернуть исходную строку, нажми `R` и подтверди **до удаления**. Иначе последняя раскладка останется в OMP.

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

В отчёте об ошибке укажи версии OMP и Studio, ОС, размер терминала и нажатые клавиши. Не публикуй конфиг, ключи и переписку.

</details>

[Сообщить об ошибке](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) · [Русские настройки OMP](https://github.com/narimanisakhanov-creator/omp-settings-ru) · [MIT](LICENSE)

Встроенные пресеты основаны на раскладках [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT).
