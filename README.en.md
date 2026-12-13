<div align="center">
  <h1><img src="assets/logo.png" alt="Statusline Studio" width="100%"></h1>
  <p>Edit your <a href="https://github.com/can1357/oh-my-pi">Oh My Pi</a> status line in the terminal. Choose from six presets or build your own.</p>
  <p>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest"><img src="https://img.shields.io/github/v/release/narimanisakhanov-creator/omp-statusline-studio?label=release&amp;color=168574" alt="Latest release"></a>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml?query=branch%3Amain"><img src="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests on main"></a>
    <a href="https://github.com/can1357/oh-my-pi/tree/v19.6.0"><img src="https://img.shields.io/badge/OMP-19.6.0-5162a5" alt="Tested with OMP 19.6.0"></a>
  </p>
  <p>
    <a href="#install">Install</a> ·
    <a href="#create-a-preset">Create a preset</a> ·
    <a href="#reference">Reference</a> ·
    <a href="README.md">Русский</a>
  </p>
  <img src="assets/presets-en.gif" alt="Comparing Forge and Flow against Orbit, then applying Flow">
</div>

## Install

You need OMP and Git. Run in your terminal:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

For automatic updates at startup, we recommend **`/settings` → Marketplace Auto-Update → Auto** (`auto`). This affects **all Marketplace plugins** in your profile and the current project.

Start a new OMP session, type **`/statusline en`** and press `Enter`.

![Typing /statusline en and opening the Presets tab](assets/open-en.gif)

Use `↑` `↓` to preview a preset and `Space` to load it into the draft. `Enter` applies the draft to your entire profile. `Esc` exits without saving.

<details>
<summary>Which preset should I choose?</summary>

| Preset | What you see |
| --- | --- |
| **Orbit** | Model, folder, context and cost |
| **Focus** | Model and context percentage for narrow panes |
| **Forge** | Git branch, changes, pull request and model |
| **Flow** | Token rate, token count, elapsed time and clock |
| **Ledger** | Cost, limits and cache activity |
| **Relay** | Subagents, extensions, collaborators and streams |

</details>

## Create a preset

1. Select **Flow**, press `Space`, then `Tab` to open **Segments**.
2. Select **Total tokens** and press `→` to move the counter to the right.
3. Press `S`, type `Dev` and press `Enter` to confirm the name.
4. **Press `Enter` again** to save and apply **Dev**.

![Moving the counter, naming Dev and reopening Studio to see it marked Active](assets/dev-en.gif)

## Reference

<details>
<summary>Keys, language and demo data</summary>

- `Tab` / `Shift+Tab` switch tabs. In **Segments**, `Space` toggles a field, `←` `→` change sides and `-` `+` change the order.
- `D` / `Delete` removes a personal preset. Confirm deletion or overwriting with `Space`. Save up to 100 presets with case-insensitive names of up to 32 characters.
- `L` switches languages. `/statusline` uses your saved language or system locale. `/statusline ru` opens the Russian version.
- `V` switches between a session snapshot and the demo data shown in the GIFs. `~` marks a sample value.

</details>

<details>
<summary>Why does OMP say custom? Why are some fields missing?</summary>

OMP calls a user-defined layout `custom`. Studio shows its name, such as **Dev**. **Active** marks the applied layout, while `›` marks the preview. Check for project settings that override your profile.

OMP may hide fields in narrow windows. For longer names, check **Style → Model width** or **Model display → ID**. Enable **Style → Zero counters** to show zeros in a separate row below the prompt.

</details>

<details>
<summary>What gets saved? How do I restore my line?</summary>

Studio changes only `statusLine.*` in OMP. The directory shown by `omp config path` contains `statusline-studio.json` with your presets, active name, language, zero-counter preference and original line from before the first apply. No telemetry or model calls.

Press `R` and confirm to restore the original line and turn off the extra row. Saved presets stay in your library. Unsaved drafts are discarded.

</details>

<details>
<summary>Automatic updates, manual updates and removal</summary>

Enable `auto` for all Marketplace plugins from the terminal:

```sh
omp config set marketplace.autoUpdate auto
```

OMP tries to refresh catalogs older than 24 hours. To update just Studio now, run these commands and start a new session:

```sh
omp plugin marketplace update omp-statusline-studio
omp plugin upgrade omp-statusline-studio@omp-statusline-studio --scope user
```

To restore your original line, press `R` and confirm **before uninstalling**. Otherwise OMP keeps the last layout.

```sh
omp plugin uninstall omp-statusline-studio@omp-statusline-studio --scope user
omp plugin marketplace remove omp-statusline-studio
```

</details>

<details>
<summary>Development and testing with Bun 1.4.4</summary>

```sh
bun install --ignore-scripts --frozen-lockfile
bun run typecheck
bun test
omp --profile studio-dev --no-extensions -e ./index.ts
```

When reporting a bug, include OMP and Studio versions, OS, terminal dimensions and keystrokes. Leave out configuration files, credentials and conversations.

</details>

[Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) · [Russian settings for OMP](https://github.com/narimanisakhanov-creator/omp-settings-ru) · [MIT](LICENSE)

Built-in presets are adapted from [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT).
