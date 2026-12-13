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

## Compare with your current line

Press `B` for **Before / After**. The first line is your profile when you opened Studio; the second is your draft. Both use the same snapshot. To compare a preset from the list, load it with `Space` first. Use `←` `→` to cycle through the actual width and narrower sizes (50, 80, 120 columns when available). Scroll changes with `↑` `↓`. `V` and `F5` work as in the editor. `Esc` or `B` returns to your edit. `Enter` never applies the draft from this screen.

## Edit a segment

In **Segments**, select a field with `↑` `↓`. The map under the preview shows the left and right groups in order. Brackets mark the selection on the map without changing the actual preview. The list includes fields even when OMP hides them.

1. Select **Model** and press `E`. Settings appear on the right in wide terminals and replace the list in narrow ones.
2. Use `↑` `↓` to select **Model width**, for example. Press `←` `→` or `Space` to change it. The sample shows the field in isolation; the full preview shows how it fits with the other fields.
3. `Enter` keeps the edits in your draft. `Esc` discards just this edit. Back in the list, press `Enter` to apply the draft to your profile or `Esc` to exit without saving.

Model, directory, Git, clock, logo and account limits have their own settings. Editing a disabled field does not enable it. If a field appears more than once, moving it affects only the selected copy, but all copies share the same format. **Style** controls the separator, gauge, background and session accent.

## Manage presets

Select a row in **Presets** and press `M` for **Actions**. The shortcuts also work directly in the list.

| Key | Action |
| --- | --- |
| `C` | Copy the **selected** preset under a new name without changing the draft. Built-ins can be copied too. |
| `N` | Rename a personal preset. Type a new name and press `Enter`. |
| `D` | Delete a personal preset after confirming with `Space`. |
| `X` | Export the selected preset. Confirm with `Space` to write the file immediately. |
| `I` | Choose a file to import. Press `Enter`, then press `Enter` again to keep its name or type a new one. |

`S` saves the **draft**, not the selected row. Only `S` can overwrite an existing name, and it requires separate confirmation. Press `Z` to undo or `Y` to redo. The last 64 changes are available until you exit. Edits accepted together in one field panel count as one change.

Copies and imports are added to the list. Press `Space` to load one. `Enter` in the main editor saves the library and applies the current draft to the profile. `Esc` discards pending changes but does not remove exported files.

### Transfer to another profile

Open `statusline-presets/` in the directory shown by `omp config path`. Copy the exported `.json` into the same subfolder of the target profile (create it if needed) and press `I` in **Presets**. Use regular files, not links. Letters, numbers, spaces, hyphens and underscores work in file names.

Each file contains the format version, name and layout of one preset, with no session data, other presets or profile backup. Exchange limits: 16 KiB, up to 64 segments per side. Export creates a separate file on conflict; import asks for a different name. Existing 1.1 libraries need no conversion.

## Reference

<details>
<summary>Keys, language and demo data</summary>

- `Tab` / `Shift+Tab` switch tabs. In **Segments**, `Space` toggles a field, `←` `→` change sides and `-` `+` change the order. Press `Space` again to restore the hidden field to its previous position in the draft.
- `D` / `Delete` removes a personal preset. Confirm deletion or overwriting with `Space`. Save up to 100 presets with case-insensitive names of up to 32 characters.
- `L` switches languages. `/statusline` uses your saved language or system locale. `/statusline ru` opens the Russian version.
- `V` switches between **Snapshot** and **Demo**. `F5` refreshes the snapshot without resetting your draft. Snapshot never substitutes sample values. If a field has no data or does not fit, press `V` to try it with demo data.
- Studio reads local Git or jj status when OMP has Git integration enabled. It makes no network requests for pull requests or account limits. Preview those fields, active time, extension statuses, collaborators and streams in Demo.

</details>

<details>
<summary>Why does OMP say custom? Why are some fields missing?</summary>

OMP calls a user-defined layout `custom`. Studio shows its name, such as **Dev**. **Active** marks the applied layout, while `›` marks the preview. Check for project settings that override your profile.

Select a hidden field in **Segments**. The hint distinguishes limited space from missing data, Git settings and values moved into the gauge. For longer names, open **Segments → Model → E** and check **Model width** and **Model display**.

**Style → Zero counters** adds a separate row below the prompt. **Zero colour** selects a theme colour for this row. It is a profile preference, not part of exported presets. OMP 19.6.0 does not expose arbitrary colours for individual native fields. Resizing the terminal or changing directories never rewrites your profile.

</details>

<details>
<summary>What gets saved? How do I restore my line?</summary>

Studio changes only `statusLine.*` in OMP. The directory shown by `omp config path` contains `statusline-studio.json` with your presets, active name, language, zero-counter preference and original line from before the first apply. No telemetry or model calls.

**Restore your line:** press `R`, then `Space` to restore the line from before your first Apply and turn off the extra row. Saved presets stay in your library. Unsaved drafts are discarded. `Esc` at the confirmation returns to your draft with undo history intact.

**Recover your library:** the first save creates `statusline-studio.json.bak`. Later saves retain one previous library version; applying without changes keeps that backup. Run `/statusline recover` and confirm. This recovers the library and extra row preferences, not OMP's `statusLine.*`. A valid current library becomes the new `.bak`. Damaged bytes are kept separately in `.corrupt-…`. You can also recover a missing file. Studio will not overwrite a newer library format.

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

To restore your original line, press `R` and confirm with `Space` **before uninstalling**. Otherwise OMP keeps the last layout.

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
