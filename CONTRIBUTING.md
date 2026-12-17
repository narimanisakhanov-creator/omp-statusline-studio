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
bun run typecheck
bun test
```

Для проверки в терминале запусти локальную копию в отдельном профиле:

```sh
omp --profile studio-dev --no-extensions -e ./index.ts
```

1. Открой `/statusline ru`, выбери другой пресет и выйди через `Esc`. Исходная строка должна остаться на месте.
2. Открой редактор снова. Выбери пресет, нажми `Пробел`, затем `Enter`. При повторном открытии проверь отметку **Активен**.
3. Если менял интерфейс, повтори проверку с `/statusline en` и в узком окне.

## Совместимость и выпуск

**OMP compatibility** запускается вручную и ежедневно в 04:17 UTC. На Windows, Linux и macOS проверяется временная копия с новой стабильной версией SDK после 72 часов выдержки. Если подходящей новой версии нет, используется закреплённая. Проверка не обновляет зависимости в репозитории и не заменяет запуск плагина в настоящем OMP.

**Release** запускается вручную из `main`. Укажи `version` из `package.json` без `v`. По умолчанию после тестов на трёх ОС будет только архив Actions: `marketplace.json`, пакет `.tgz` и `SHA256SUMS`. Для предпросмотра заголовка и описания заполни все четыре поля: `benefit_ru` и `benefit_en` — польза одной строкой до 90 знаков, `notes_ru` и `notes_en` — что изменилось для пользователя. Проверь `title.txt` и `notes.md` в архиве. Они не входят в загрузки релиза.

Публикуй только после согласования: те же данные, полный проверенный SHA `main` в `expected_sha` и `publish: true`. Оставь `resume_tag: false`, кроме случая, когда предыдущий запуск создал только тег на том же коммите. Сначала проверь отсутствие релиза и черновика. Существующие релизы, вложения и теги не заменяются.

## Открыть pull request

Один PR решает одну задачу. Опиши, что изменилось для пользователя и как ты это проверил. Для исправления ошибки добавь тест, который воспроизводит её. Если изменились команды или клавиши, обнови обе инструкции: [RU](README.md) и [EN](README.en.md).

[Нормы поведения](CODE_OF_CONDUCT.md) · [Лицензия MIT](LICENSE)

<details>
<summary>English · Contributing</summary>

[Ask a question or share a layout](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions). To [request a feature](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml), describe the task and give an example for a narrow terminal.

[Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) with the OMP and Studio versions, OS, terminal size, keystrokes and expected versus actual results. Keep profiles, backups, credentials and conversations private. Check the entire screenshot for paths, Git branches and session names even in Demo mode (`V`). For vulnerabilities, use the [security policy](SECURITY.md).

Branch from `main` in your fork. Use Bun 1.4.4 and OMP with the commands above. The SDK is pinned to 19.6.1 for type checking. Check that `Esc` discards a preview and that `Space` then `Enter` applies the selected preset. Reopen Studio to verify **Active**. Test UI changes in both languages and a narrow window.

Run **Release** manually from `main` with the exact `version` from `package.json` (no `v`). By default this only builds an Actions artifact after tests on all three platforms. Supply `benefit_ru` and `benefit_en` (one line each, up to 90 characters) plus `notes_ru` and `notes_en` (what changed for users) to preview `title.txt` and `notes.md`. They are not release downloads. After approval, repeat with the reviewed full `main` SHA in `expected_sha` and `publish: true`. Only enable `resume_tag` for a previous run’s exact tag on that commit, with no release or draft. No existing release, asset or tag is replaced.

Keep the PR focused, explain how you verified it and add a regression test for a bug fix. Update both guides when commands or keys change. Follow the [code of conduct](CODE_OF_CONDUCT.md).

</details>
