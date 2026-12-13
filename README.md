# Statusline Studio for Oh My Pi

[Русский](README.ru.md) · [Install](#install) · [Keyboard](#keyboard) · [Releases](https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases) · [Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new)

Arrange the bottom line of [Oh My Pi](https://github.com/can1357/oh-my-pi) without editing YAML. Compare two layouts, move a counter to the other side and keep the result as a named preset. OMP still draws the actual status line.

[![Release](https://img.shields.io/github/v/release/narimanisakhanov-creator/omp-statusline-studio?color=59dfbc)](https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest) [![OMP 19.6.0](https://img.shields.io/badge/OMP-19.6.0-b6a1ff)](https://github.com/can1357/oh-my-pi/releases/tag/v19.6.0) [![MIT](https://img.shields.io/badge/license-MIT-ffbd74)](LICENSE)

![Statusline Studio comparing a draft with a preset in the English editor](assets/studio-en.png)

## Install

Use the OMP Marketplace from a terminal with Git. These commands add a separate catalog and install the plugin in the current user profile:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

Start a new interactive `omp` session and type **`/statusline`**. Use `/statusline en` or `/statusline ru` to open a specific language. No separate Node, Bun, API key or font installation is required for the editor. Target: OMP 19.6.0. Other versions may differ in their settings API and native presets.

**Try it:** highlight **Focus** with the arrows. Press **Space** to load it into the draft. Press **Tab** to edit the segments, or **Enter** to apply the draft across the active profile. **Esc** exits without writing. Highlighting a row alone never loads it.

## Six starting points

![Examples of the six presets rendered with the same sample data](assets/presets.png)

| Preset | When to use it |
| --- | --- |
| **Orbit** | Model, directory, context occupancy, window size and cost in one line. |
| **Focus** | A split terminal: a short model label and context percentage. |
| **Forge** | Code review: branch, changes, pull request and model. |
| **Flow** | Generating a long answer: throughput, totals, elapsed time and clock. |
| **Ledger** | Checking spend, account limits and cache activity. |
| **Relay** | Following subagents, extension status, collaboration and streams. |

Previews update on every edit using fictional data. The images here are renders of the editor and its samples, not a live account. OMP may hide inactive counters, abbreviate long fields or move badges. The center gauge is specific to the box composer. Powerline separators on the final bar depend on the terminal font and composer shape.

## Keyboard

| Key | Action |
| --- | --- |
| `Tab` / `Shift+Tab` | Cycle between presets, segments and style. |
| `↑` `↓` | Move the cursor. |
| `Space` | Load a preset, toggle a segment or cycle an option. |
| `←` `→` | Assign a segment to the left or right, or change a style value. |
| `-` `+` | Move the selected segment earlier or later on its side. |
| `S` | Name the current draft. Press `Enter` to finish the name. |
| `D` / `Delete` | Remove a personal preset. Deletion and overwriting require `Space` to confirm. |
| `L` | Switch English / Russian. |
| `Enter` | Apply the **draft**, personal library and language to this profile. |
| `Esc` | Close a prompt or discard the draft and exit. |
| `R` | Request the original layout back, then confirm in OMP. |

Choose from 29 native segments, seven separators and four gauge styles. The editor supports up to 100 personal presets per profile. Names are case-insensitive, up to 32 characters. To keep a new preset, press `Enter` once more after finishing the name to apply the draft.

## What changes on disk?

- Opening Studio and browsing are read-only. Apply writes only `statusLine.*` through OMP’s settings registry and selects `custom`. It does not replace your composer, theme or model. If a project, overlay or runtime setting controls the status line, open Studio without that override.
- `statusline-studio.json` in the directory printed by `omp config path` holds personal presets, language and the status line from **before the first Apply**. `R` restores that baseline, including which keys were unset. It keeps saved presets, not unsaved drafts. This is not a rolling undo history.
- Studio does not send telemetry, read conversation history or call a model. Each release includes a `marketplace.json` pinned to a Git tag and full commit SHA, a `.tgz` and `SHA256SUMS`.

## Update or remove

```sh
omp plugin marketplace update omp-statusline-studio
omp plugin upgrade omp-statusline-studio@omp-statusline-studio --scope user
```

To switch back to your original line, restore with `R` **before** uninstalling. Otherwise OMP keeps the last applied layout. Removing the plugin does not erase the personal library.

```sh
omp plugin uninstall omp-statusline-studio@omp-statusline-studio --scope user
omp plugin marketplace remove omp-statusline-studio
```

## Development

Use Bun 1.4.4. The SDK and type declarations are development dependencies only. Do not load a second copy alongside an installed plugin.

```sh
bun install --ignore-scripts --frozen-lockfile
bun run typecheck
bun test
omp --profile studio-dev --no-extensions -e ./index.ts
```

For bug reports, include `omp --version`, OS, terminal dimensions and the key sequence. Do not post your configuration, credentials or conversations.

[MIT](LICENSE) · Independent community extension. Native preset definitions adapted from [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT). Also by this author: [omp-settings-ru](https://github.com/narimanisakhanov-creator/omp-settings-ru).
