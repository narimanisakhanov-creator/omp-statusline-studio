# Безопасность Statusline Studio

**Не публикуй подробности уязвимости в Issues, pull requests или комментариях.** Все они видны другим пользователям.

## Как связаться с автором

1. В [Issues](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues) открой пустое обращение. Достаточно одной фразы: «Как связаться с автором конфиденциально по вопросу безопасности?»
2. Дождись ответа владельца репозитория. Не добавляй в публичное обращение описание проблемы, свой адрес, файлы или снимки экрана.
3. Только по согласованному приватному каналу передай версии Studio и OMP, ОС, возможные последствия и минимальные шаги для воспроизведения на тестовых данных. Не отправляй ключи, переписку или полный профиль.

Если приватный канал пока не согласован, не раскрывай детали. Для обычных ошибок интерфейса используй [форму ошибки](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml).

## Какие данные стоит защитить

При применении пресета Studio меняет настройки `statusLine.*` в текущем профиле OMP. Файл `statusline-studio.json` хранит личные пресеты и исходную раскладку. Не прикладывай его и копии `.bak`, `.corrupt-…`, `.recovery-…` к публичному отчёту.

На снимке терминала могут быть видны путь к проекту, ветка Git и имя сессии. Проверь весь кадр, даже если включил демоданные клавишей `V`.

<details>
<summary>English · Security policy</summary>

**Do not disclose vulnerability details in public issues, pull requests or comments.** Open a blank [issue](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues) asking only: “How can I reach the maintainer privately about a security concern?”

Wait for the repository owner to confirm a private channel. Only then share the affected Studio and OMP versions, OS, impact and minimal steps using test data. Never send credentials, conversations or a full profile. Check screenshots for private paths, branch names and session titles, even in demo mode.

Keep your `statusline-studio.json` library and its `.bak`, `.corrupt-…` and `.recovery-…` copies private.

For ordinary UI bugs, use the [bug report form](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml).

</details>
