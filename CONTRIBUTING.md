# Как помочь Statusline Studio

- Задать вопрос или обсудить раскладку можно в [Discussions](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions).
- Для нового сегмента или изменения горячих клавиш [предложи функцию](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml). Опиши задачу и покажи пример для узкого терминала.
- Для исправления опечатки можно сразу открыть pull request.

## Сообщить об ошибке

[Открой форму ошибки](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml). Укажи версии OMP и Studio, ОС, терминал, размер окна и нажатые клавиши. Напиши, чего ожидал и что увидел. Если дело в пресете, уточни, где заметил расхождение: в предпросмотре, после `Enter` или при следующем запуске.

Не публикуй профиль, резервные копии, ключи и переписку. Для записи экрана используй отдельный профиль и демоданные (`V`). Проверь весь кадр: пути, ветки Git и имена сессий могут остаться видны. Об уязвимостях сообщай по [отдельной инструкции](SECURITY.md).

## Проверить правку

Создай ветку от `main` в своём форке. Для разработки нужны Git, Bun 1.4.4 и OMP. Для проверки типов закреплён SDK 19.6.1. Из корня проекта выполни:

```sh
bun install --ignore-scripts --frozen-lockfile
bun run check
```

`check` проверяет типы, тесты и настоящий OMP через PTY на закреплённом SDK. `bun scripts/pty-smoke.ts --installed --screens` запускает установленный OMP в отдельных временных профилях RU/EN и оставляет текстовые кадры. `bun run benchmark` измеряет открытие с первым кадром, смену выбора и перерисовку в деморежиме, 110×28 ячеек, 0 и 100 личных пресетов. Медиана 7 серий по 50 действий после 2 прогревочных серий, мкс на действие; без запуска OMP и чтения файлов.

`bun --no-install scripts/compatibility.ts dry-run` готовит точное обновление SDK и lockfile во временной папке. Только плановая проверка основной ветки после успешной матрицы и проверки замороженного lockfile может предложить черновик PR. Повтор, конфликт ветки или сбой блокируют предложение. Никакого автослияния и выпуска.

Для проверки в терминале запусти локальную копию в отдельном профиле:

```sh
omp --profile studio-dev --no-extensions -e ./index.ts
```

1. Открой `/statusline ru`, выбери другой пресет и выйди через `Esc`. Исходная строка должна остаться на месте.
2. Открой редактор снова. Выбери пресет, нажми `Пробел`, затем `Enter`. При повторном открытии проверь отметку **Активен**.
3. Если менял интерфейс, повтори проверку с `/statusline en` и в узком окне.

## Совместимость и выпуск

**OMP compatibility** запускается вручную и ежедневно в 04:17 UTC. Проверяем все стабильные версии npm после `checkedThrough` в `scripts/compatibility.ts` до `latest` включительно. Для новых пакетов действует выдержка 72 часа. Снятые с поддержки (`deprecated`) и предварительные версии пропускаем. По расписанию также проверяем последнюю версию, прошедшую выдержку. Не путай ожидание выдержки и ошибку установки с ошибкой Studio.

`checkedThrough` не зависит от `peerDependencies`. Повышай отметку вручную только после успешных проверок всех промежуточных версий на Windows, Linux и macOS. До этого они останутся в плане, даже если ежедневный запуск пропущен. При большом числе версий план делится максимум на 32 группы для каждой ОС.

В сводке запуска проверь изменения строки состояния и результаты по версиям и ОС. Для локальной проверки списка запусти `bun --no-install scripts/compatibility.ts resolve`. Для проверки одной доступной версии, например 19.7.1, — `bun --no-install scripts/compatibility.ts check 19.7.1`. Проверки выполняются во временной копии. Закреплённый SDK остаётся нижней базой CI, а не указателем на последнюю поддерживаемую версию.

Перед добавлением точной версии в `peerDependencies` проверь настройки и рендер в терминале. Новые поля показывай только при наличии соответствующего API в хосте. Не включай в диапазон непроверенные версии. Обновляй `bun.lock` и обе инструкции вместе с манифестом. Успешная проверка не публикует релиз.

**Release** запускается вручную из `main`. Укажи `version` из `package.json` без `v`. По умолчанию после тестов на трёх ОС будет только архив Actions: `marketplace.json`, пакет `.tgz` и `SHA256SUMS`. Для предпросмотра заголовка и описания заполни все четыре поля: `benefit_ru` и `benefit_en` — польза одной строкой до 90 знаков, `notes_ru` и `notes_en` — что изменилось для пользователя. Проверь `title.txt` и `notes.md` в архиве. Они не входят в загрузки релиза.

Публикуй только после согласования: те же данные, полный проверенный SHA `main` в `expected_sha` и `publish: true`. Оставь `resume_tag: false`, кроме случая, когда предыдущий запуск создал только тег на том же коммите. Сначала проверь отсутствие релиза и черновика. Существующие релизы, вложения и теги не заменяются.

## Открыть pull request

Один PR решает одну задачу. Опиши, что изменилось для пользователя и как ты это проверил. Для исправления ошибки добавь тест, который воспроизводит её. Если изменились команды или клавиши, обнови обе инструкции: [RU](README.md) и [EN](README.en.md).

[Нормы поведения](CODE_OF_CONDUCT.md) · [Лицензия MIT](LICENSE)

<details>
<summary>English · Contributing</summary>

`bun run check` runs type checking, tests and a real isolated RU/EN OMP PTY smoke with the pinned SDK. `bun scripts/pty-smoke.ts --installed --screens` uses the installed CLI and saves text frames. `bun run benchmark` measures first render, selection and redraw in demo mode at 110×28 with 0 and 100 personal presets (median of seven 50-operation batches after two warm-ups, µs/op, no CLI startup or disk I/O).

`bun --no-install scripts/compatibility.ts dry-run` prepares the exact SDK pin and lockfile in a temporary directory. Only a scheduled default-branch run passing compatibility and frozen-lock checks can open a draft PR. Duplicate proposals, branch conflicts and failures block creation. No automatic merge or release.

[Ask a question or share a layout](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions). To [request a feature](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml), describe the task and give an example for a narrow terminal.

[Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) with the OMP and Studio versions, OS, terminal size, keystrokes and expected versus actual results. Keep profiles, backups, credentials and conversations private. Check the entire screenshot for paths, Git branches and session names even in Demo mode (`V`). For vulnerabilities, use the [security policy](SECURITY.md).

Branch from `main` in your fork. Use Bun 1.4.4 and OMP with the commands above. The SDK is pinned to 19.6.1 for type checking. Check that `Esc` discards a preview and that `Space` then `Enter` applies the selected preset. Reopen Studio to verify **Active**. Test UI changes in both languages and a narrow window.

**OMP compatibility** runs daily at 04:17 UTC and on demand. It checks every stable, non-deprecated npm release above `checkedThrough` in `scripts/compatibility.ts` through `latest` after a 72-hour cooldown. Scheduled runs also check the newest eligible SDK. Up to 32 groups run per OS. Advance `checkedThrough` manually, independently of the declared peers, only after every intervening version passes on Windows, Linux and macOS. Missed runs do not drop candidates.

Review status-line changes and per-version OS results in the run summary. A pending release or install error is not a failed Studio test. Use `bun --no-install scripts/compatibility.ts resolve` to list candidates and `bun --no-install scripts/compatibility.ts check 19.7.1` to check a single eligible SDK in a disposable copy. Check the terminal before updating exact peers, the lockfile and both guides. Gate new features on host capabilities. No automatic release is published.

Run **Release** manually from `main` with the exact `version` from `package.json` (no `v`). By default this only builds an Actions artifact after tests on all three platforms. Supply `benefit_ru` and `benefit_en` (one line each, up to 90 characters) plus `notes_ru` and `notes_en` (what changed for users) to preview `title.txt` and `notes.md`. They are not release downloads. After approval, repeat with the reviewed full `main` SHA in `expected_sha` and `publish: true`. Only enable `resume_tag` for a previous run’s exact tag on that commit, with no release or draft. No existing release, asset or tag is replaced.

Keep the PR focused, explain how you verified it and add a regression test for a bug fix. Update both guides when commands or keys change. Follow the [code of conduct](CODE_OF_CONDUCT.md).

</details>
