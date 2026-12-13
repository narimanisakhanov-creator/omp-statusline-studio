# Statusline Studio for Oh My Pi

[Русский](README.md) · [Install](#install) · [Create a preset](#create-a-preset)

Edit the OMP status line in your terminal. Keep just the model and context percentage, or add your Git branch, token rate and cost. Compare layouts before changing your profile.

![Orbit stays in the draft while the preview switches between Forge and Flow. Space loads Flow and Enter applies it. On reopening Studio, Flow is marked Active.](assets/presets-en.gif)

## Install

You need [Oh My Pi](https://github.com/can1357/oh-my-pi) and Git. Tested with OMP 19.6.0. Run in your terminal:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

Start a new interactive `omp` session. Type **`/statusline en`** in the prompt and press `Enter`.

![Typing /statusline en in OMP, seeing the command suggestion and opening the Presets tab.](assets/open-en.gif)

Without an argument, `/statusline` uses your saved language or system locale. Use `/statusline ru` for Russian.

Use the arrows to preview a preset. **Space** loads it into the draft. **Enter** applies the draft to the current profile. **Esc** closes the editor without saving.

## Choose a layout

| Preset | What stays visible |
| --- | --- |
| **Orbit** | Model, directory, context usage, window size and cost |
| **Focus** | Short model name and context percentage for a narrow pane |
| **Forge** | Git branch, changes, pull request and model |
| **Flow** | Token rate, token count, elapsed time and clock |
| **Ledger** | Cost, account limits and cache activity |
| **Relay** | Subagents, extension status, collaborators and streams |

## Create a preset

Start with **Flow** and build **Dev**. Keep the token rate next to the model and move the total token count to the right.

1. Highlight **Flow** and press `Space`. Press `Tab` to open **Segments**.
2. Select **Total tokens** and press `→`. The counter moves to the right in the draft.
3. Press `S`, type `Dev` and press `Enter` to confirm the name.
4. **Press `Enter` again in the editor** to save and apply the preset. Reopen `/statusline en` and look for **Active** next to **Dev**.

![An OMP session showing the token counter moving to the right, the name Dev being entered, and the saved preset becoming active.](assets/dev-en.gif)

Studio opens with a snapshot of the session. A `~` marks a sample value. The preset comparison and **Dev** recordings use demo data, which you can toggle with `V`.

## Reference

<details>
<summary><strong>Keyboard and settings</strong></summary>

| Keys | Action |
| --- | --- |
| `Tab` / `Shift+Tab` | Switch between Presets, Segments and Style |
| `↑` `↓` | Highlight an item without changing the draft |
| `Space` | Load a preset, toggle a segment or cycle an option |
| `←` `→` | Choose a side for a segment or change a style setting |
| `-` `+` | Reorder a segment on its side |
| `S` | Name the draft |
| `D` / `Delete` | Remove a personal preset. Deleting and overwriting require confirmation with Space |
| `L` | Switch the editor language |
| `V` | Switch between the session snapshot and demo data |
| `Enter` | Confirm a name in the prompt. In the editor, apply the draft and save presets and language |
| `Esc` | Dismiss a prompt or exit without saving |
| `R` | Request the original layout, then confirm in OMP |

Choose from 29 segments, seven separators and four context gauge styles. Each profile holds up to 100 personal presets. Names are case-insensitive and up to 32 characters long.

</details>

<details>
<summary><strong>Why does OMP say custom when Studio says Dev?</strong></summary>

OMP calls a user-defined layout `custom`. Studio matches the layout against your presets. **Active** marks the applied layout. The `›` cursor marks the one you are previewing. If you change the segments or style without naming the result, Studio calls it a custom layout.

Studio recognizes presets from version 1.0 by their settings. If two presets match, select the name you want and press `Space`, then `Enter`. Studio does not reapply a remembered preset over changes made elsewhere. Check whether a project configuration, overlay or temporary setting overrides your status line.

</details>

<details>
<summary><strong>Why are some values missing?</strong></summary>

OMP draws the actual status line. It may hide fields or add markers in narrow terminals. In `band` and `box` modes, the embedded gauge places the percentage at the fill boundary and the window size on the right.

- **Model name cut short?** Adjust **Style → Model width** or choose **Model display → ID**. The provider toggle controls the `provider/` prefix, not words in the display name. Compact thinking puts a glyph before the model name.
- **Want zeros instead of empty fields?** In **Style**, press `End`, select **Zero counters**, then press `Space` and `Enter`. An extra row below the composer shows zeros for enabled token counts, cache reads and writes, idle throughput and background tasks. Nonzero values stay on the native bar. Missing throughput during a reply is not treated as zero. The extra row is off by default.

</details>

<details>
<summary><strong>What gets saved? How do I restore my line?</strong></summary>

Browsing does not write settings. Applying a draft changes only `statusLine.*` in OMP. Your model, theme and composer shape stay the same.

The directory printed by `omp config path` contains `statusline-studio.json`. It stores your presets, active name, language, zero-counter preference and the status line from **before the first apply**. Press `R` to restore that baseline, including which keys were unset, and turn off the extra row. Saved presets stay in the library. Unsaved drafts are discarded.

Studio sends no telemetry and makes no model calls. Throughput uses the last reply’s output token count and duration, not message content. The editor needs no separate Bun, Node.js or font installation.

</details>

<details>
<summary><strong>Update or uninstall</strong></summary>

Update the catalog and plugin:

```sh
omp plugin marketplace update omp-statusline-studio
omp plugin upgrade omp-statusline-studio@omp-statusline-studio --scope user
```

To restore the original line, press `R` and confirm **before uninstalling**. Otherwise OMP keeps the last layout. Removing the plugin does not erase your personal library.

```sh
omp plugin uninstall omp-statusline-studio@omp-statusline-studio --scope user
omp plugin marketplace remove omp-statusline-studio
```

Each [release](https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases) includes a `marketplace.json` pinned to a Git tag and full commit SHA, a `.tgz` archive and `SHA256SUMS`.

</details>

## Development

Use Bun 1.4.4. The SDK and types are development dependencies only. Start a separate profile without loading a second copy of the plugin:

```sh
bun install --ignore-scripts --frozen-lockfile
bun run typecheck
bun test
omp --profile studio-dev --no-extensions -e ./index.ts
```

[Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) with the OMP and Studio versions, OS, terminal dimensions and key sequence. Do not post configuration files, credentials or conversations.

[MIT license](LICENSE). Native preset definitions adapted from [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT). Russian settings panel: [omp-settings-ru](https://github.com/narimanisakhanov-creator/omp-settings-ru).
