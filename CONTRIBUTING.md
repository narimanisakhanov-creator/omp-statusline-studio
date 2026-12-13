# Как помочь Statusline Studio

- Задать вопрос или обсудить раскладку можно в [Discussions](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions).
- Для нового сегмента или изменения горячих клавиш [предложи функцию](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml). Опиши задачу и покажи пример для узкого терминала.
- Для исправления опечатки можно сразу открыть pull request.

## Сообщить об ошибке

[Открой форму ошибки](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml). Укажи версии OMP и Studio, ОС, терминал, размер окна и нажатые клавиши. Напиши, чего ожидал и что увидел. Если дело в пресете, уточни, где заметил расхождение: в предпросмотре, после `Enter` или при следующем запуске.

Не публикуй профиль, резервные копии, ключи и переписку. Для записи экрана используй отдельный профиль и демоданные (`V`). Проверь весь кадр: пути, ветки Git и имена сессий могут остаться видны. Об уязвимостях сообщай по [отдельной инструкции](SECURITY.md).

## Проверить правку

Создай ветку от `main` в своём форке. Для разработки нужны Git, Bun 1.4.4 и OMP 19.6.0. Из корня проекта выполни:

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

**Release** запускается вручную из `main`. Укажи точную версию из `package.json` без `v`. По умолчанию после тестов на трёх ОС будет только архив Actions: `marketplace.json`, пакет `.tgz` и `SHA256SUMS`. Для публикации после согласования нужны `publish`, `notes_ru` и `notes_en`. Если предыдущий запуск оставил только тег на том же коммите, проверь отсутствие релиза и черновика и включи `resume_tag`. Существующие релизы, вложения и теги не заменяются.

## Открыть pull request

Один PR решает одну задачу. Опиши, что изменилось для пользователя и как ты это проверил. Для исправления ошибки добавь тест, который воспроизводит её. Если изменились команды или клавиши, обнови обе инструкции: [RU](README.md) и [EN](README.en.md).

[Нормы поведения](CODE_OF_CONDUCT.md) · [Лицензия MIT](LICENSE)

<details>
<summary>English · Contributing</summary>

[Ask a question or share a layout](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions). To [request a feature](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml), describe the task and give an example for a narrow terminal.

[Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) with the OMP and Studio versions, OS, terminal size, keystrokes and expected versus actual results. Keep profiles, backups, credentials and conversations private. Check the entire screenshot for paths, Git branches and session names even in Demo mode (`V`). For vulnerabilities, use the [security policy](SECURITY.md).

Branch from `main` in your fork. Use Bun 1.4.4 and OMP 19.6.0 with the commands above. Check that `Esc` discards a preview and that `Space` then `Enter` applies the selected preset. Reopen Studio to verify **Active**. Test UI changes in both languages and a narrow window.

Keep the PR focused, explain how you verified it and add a regression test for a bug fix. Update both guides when commands or keys change. Follow the [code of conduct](CODE_OF_CONDUCT.md).

</details>
