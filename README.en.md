<div align="center">
  <h1><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/logo.png">
    <img src="assets/logo.gif" alt="Statusline Studio" width="100%">
  </picture></h1>
  <p>Edit your <a href="https://github.com/can1357/oh-my-pi">Oh My Pi</a> status line in the terminal. Choose from six presets or build your own.</p>
  <p>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest"><img src="https://img.shields.io/github/v/release/narimanisakhanov-creator/omp-statusline-studio?label=release&amp;color=168574" alt="Latest release"></a>
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml?query=branch%3Amain"><img src="https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests on main"></a>
    <a href="https://github.com/can1357/oh-my-pi/tree/v19.8.14"><img src="https://img.shields.io/badge/OMP-19.8.14-5162a5" alt="OMP 19.8.14"></a>
  </p>
  <p>
    <a href="https://narimanisakhanov-creator.github.io/omp-statusline-studio/">Website</a> &ensp;
    <strong><a href="https://narimanisakhanov-creator.github.io/omp-statusline-studio/#demo">Try the demo without installing</a></strong> &ensp;
    <a href="#install">Install</a> &ensp;
    <a href="https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions">Discussions</a> &ensp;
    <a href="README.md">Русский</a>
  </p>
  <img src="assets/presets-en.gif" alt="Comparing Forge and Flow against Orbit, then applying Flow">
</div>

[Editor screenshot with the Forge preset (PNG)](https://narimanisakhanov-creator.github.io/omp-statusline-studio/forge-en.png)

## Studio 3.0.0: try it locally

From the project directory run `omp --no-extensions -e ./index.ts`, then `/statusline en`. The installation commands below target the latest **published** release, not this working copy.

- `?` or `H` opens help for the current screen and selection. Scroll with `↑↓`, return with `Esc`. Search and name fields still accept `?` as text. `G` shows the OMP version and capabilities. If the editor cannot open, run `/statusline doctor`. The report excludes paths, session content and setting values.
- In Presets, `K` toggles a star; `*` jumps to the next favourite without loading. Save with `Enter`. Favourites follow renames, not copies or identical layouts. Deleting a preset removes its star.
- `J` shows up to ten successful applications, newest first. Select with `↑↓`, scroll the comparison with `PgUp/PgDn`. `Space` stages the layout and zero counters; `Enter` in the main editor applies. Browsing does not write files. This is separate from session undo/redo (`Z/Y`) and immediate previous-line restore (`P` then `Space`).
- Example: load Forge with `Space`, press `W`. Focus is the default narrow layout. `↑↓` select a built-in or personal preset, `←→` adjust the breakpoint from 40 to 240 cells. At the default 90, 89 cells shows Focus and 90 or more shows Forge. `Space` stages the pair, `S` lets you name it, `Enter` applies. `W → D` stages removal of the breakpoint. Regular segment edits affect the wide layout. To customise the narrow layout, save it separately and select it with `W`. Nested breakpoints are not copied.
- `O` checks the visible variant at the current width. Compare dropped and clipped counts at 50, 80 and 120 cells too. Missing readings do not count as losses. `Space` stages the suggestion, `Z` undoes it in one step. Results can differ at other widths. `Esc` closes the preview without edits.

### Upgrading from 2.x

If legacy names collide with each other or a built-in, Studio adds suffixes such as `(2)` and `(3)` without dropping layouts. References to identical names follow the first exact match. These changes reach disk only on save.

Existing v1 libraries need no conversion. Keep separate copies of `statusline-studio.json`, its `.bak` and your profile configuration before upgrading. New fields are optional. If damaged, use `/statusline recover` to confirm restoring the library from `.bak` without rewriting OMP settings. Do not edit new data with an older Studio. `X` and `I` transfer both variants in JSON v1: the wide `layout` contains `layout.adaptive` with `threshold` and a complete `narrow` layout. Stars and history stay local. For older editors, disable adaptation and export a regular copy.

The profile stores the wide layout. Studio switches in-memory OMP overrides on resize, without rewriting the profile. Without Studio the wide layout remains. After an external settings change reopen the editor and check `G`.

## Install

Choose a built-in preset below or [build your own JSON preset](https://narimanisakhanov-creator.github.io/omp-statusline-studio/#builder). Building a preset in your browser does not change your profile.

Supported OMP versions: 19.6.0, 19.6.1, 19.7.1, 19.8.0–19.8.4 and 19.8.6–19.8.14. Version 19.8.5 is absent from npm. See [compatibility reports](https://github.com/narimanisakhanov-creator/omp-statusline-studio/actions/workflows/compatibility.yml) for newer releases. SDK checks do not replace a terminal run.

You'll need Oh My Pi (OMP) and Git. **In your terminal**, add the plugin marketplace and install Studio:

```sh
omp plugin marketplace add https://github.com/narimanisakhanov-creator/omp-statusline-studio/releases/latest/download/marketplace.json
omp plugin install omp-statusline-studio@omp-statusline-studio
```

**In a new OMP session**, type `/statusline en` and press `Enter`.

1. Use `↑` `↓` to preview the presets.
2. Press `Space` to load the selected preset into your draft.
3. In the main editor, `Enter` applies the **draft**, not the highlighted preset. Layout changes affect your entire profile. Library-only edits leave the status line alone and never turn a native OMP preset into `custom`.

For example, open Studio with **Dev** active. Highlight **Forge** to preview it. Press `Space` to load **Forge** into the draft. Check the name and action next to `Enter` before applying. An asterisk marks unsaved changes.

![Typing /statusline en and opening the Presets tab](assets/open-en.gif)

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

[Create a preset](#create-a-preset) · [Compare](#compare-with-your-current-line) · [Edit a segment](#edit-a-segment) · [Manage presets](#manage-presets) · [Reference](#reference)

## Create a preset

1. Select **Flow**, press `Space`, then `Tab` to open **Segments**.
2. Select **Total tokens** and press `→` to move the counter to the right.
3. Press `S`, type `Dev` and press `Enter` to confirm the name.
4. **Press `Enter` again** to save and apply **Dev**.

![Moving the counter, naming Dev and reopening Studio to see it marked Active](assets/dev-en.gif)

## Compare with your current line

- **Profile → draft:** press `B`. The top line shows your profile when Studio opened. The bottom line shows your draft.
- **Draft → preset:** in **Presets**, highlight a row and press `A`. Your draft stays on top, with the selected preset below. Both use the same snapshot and zero counter settings. Press `A` or `Esc` to return to the list, then `Space` if you want to load that preset.

Comparing a preset leaves your edit history intact. Jumping to a fix with `E` and undoing it with `Z` are available only when comparing the profile and draft.

- `←` `→` switch between the current width and 30, 50, 80, 120 or 160 cells. Wider sizes are estimates; the preview never extends beyond your terminal. Resizing does not change your profile.
- Press `Tab` for **Widths**. Each row shows how many segments no longer fit and how many get clipped in each layout. Copies count separately. Missing data and transfers to the gauge don't count. The current width comes first; `~` marks estimates for wider windows. If space allows, the last column names one affected segment in the second layout.
- In **Widths**, select a row with `↑` `↓` and press `Enter` to inspect that width, not to apply the draft. `Tab` switches between the overview and details.
- If a draft segment is missing for lack of space or clipped, use `-` and `+` in the detail view to select it. Press `E` to jump to that exact copy in **Segments**. You can move it or turn it off there. Press `B` to return to the same width without applying the draft.
- After one edit, press `Z` in the reopened comparison to undo it without leaving that width. The profile stays unchanged.
- If the segment has settings, press `E` again to open them. **Only while the settings panel is open** does `Enter` keep the edit in the draft and `Esc` cancel it. In the segment list, `Enter` can apply the entire draft.
- If part of Dev is missing, check the reasons in the comparison: too little space, a zero value, missing data, a disabled setting, a value already shown in the bar, a duplicate or a badge.
- `↑` `↓` scroll changes. `V` switches modes. `F5` refreshes the snapshot.
- `Esc` or `B` returns to the editor without applying anything. From the detail view, `Enter` does the same.

## Edit a segment

**Segments** lists even hidden segments. Brackets mark your selection on the map below the preview.

1. Use `↑` `↓` to select **Model** and press `E`. Settings open on the right or replace the list in narrow terminals.
2. Adjust **Model width** with `←` `→` or `Space`. Compare the sample with the model in the full line.
3. `Enter` keeps the edits in your draft. `Esc` discards only this panel's edits.

You can also configure the folder, Git, clock, logo and account limits. Disabled segments stay disabled. Copies share a format but move independently.

Choose the separator, gauge, background and session accent in **Style**.

## Manage presets

**Search.** In **Presets**, press `F` or `/` and type part of a name. Search covers built-in and personal presets and ignores case. The counter shows your position and the number of matches. Use `↑` `↓` to move, `Enter` to highlight the result in the list or `Esc` to return to your original selection. Neither changes your draft. `Ctrl+W` removes the last word and `Ctrl+U` clears the query.

Press `M` in **Presets** to open **Actions**. These shortcuts also work in the list:

| Key | Action |
| --- | --- |
| `C` | Copy any preset, including built-ins, without changing your draft. |
| `N` | Rename a personal preset. Press `Enter` to confirm. |
| `D` or `Delete` | Delete a personal preset. Confirm with `Space`. |
| `X` | Export the selected preset. `Space` writes the file immediately. |
| `I` | Import a file. Press `Enter` to select it, then confirm its name or type a new one. |

`S` creates a preset from your **draft**, not the selected row. To replace a personal preset, enter its name and confirm with `Space`.

If your terminal sends several code points in one keystroke using the Kitty keyboard protocol, Studio inserts the full sequence into the name. Press `Backspace` once to delete the entire last character, including a letter with a combining accent or a multi-part emoji.

While entering a preset name, press `Ctrl+W` to delete the last word and any trailing spaces, keeping the spaces before the word. `Ctrl+U` clears the entire field. Both shortcuts dismiss any validation error and leave the dialog open. Press `Esc` to cancel.

Load a copied or imported preset with `Space`. `Esc` exits immediately when nothing has changed. Otherwise use `↑` `↓` and `Enter` to keep editing (the default), save the draft as a preset without applying it, or explicitly discard changes. If only the library changed, you can save it and exit. `Esc` in this dialog resumes editing with your undo history intact. Exported files stay on disk.

`Z` undoes a change. `Y` redoes it. Studio keeps the last 64 changes until you exit. Edits in one panel count as one change.

### Transfer to another profile

Locate each profile with `omp config path`. Copy the `.json` from `statusline-presets/` to the same subfolder in the new profile. Create it if needed. Open **Presets** there and press `I`.

- Use a regular file, not a link. File names allow letters, digits, spaces, hyphens, underscores, parentheses and single dots within the name. Avoid reserved names. On export, Studio replaces other characters with an underscore: `Dev: v1.2` → `Dev_ v1.2.json`. Studio also replaces leading dots, trailing dots and runs of consecutive dots with an underscore: `Dev..v1.2` → `Dev_v1.2.json`. Each non-breaking space between words becomes a regular space in the file name, while the JSON retains the original preset name with all its non-breaking spaces.
- Studio replaces a heart after `Dev` with an underscore whether the heart is marked as text or emoji. The same rule applies to the `#` and `*` keycap symbols. Exporting both heart variants to an empty folder produces `Dev_.json` and `Dev_ (2).json`. Each file keeps the original preset name inside.
- On export, Studio normalizes the file name to Unicode NFC: `e` followed by a combining acute accent and `é` produce the same file stem. Studio shortens long stems at grapheme boundaries so accents stay with their letters. The copy number (2–99), `.json` extension and preset name inside the file stay intact.
- Studio removes one `.json` extension at the end of the name or before a copy number from 2 to 99. If a space separates the final copy number from the stem, Studio keeps one space before the parentheses and removes spaces inside them: `Dev .JSON` → `Dev.json`, `Dev.json   ( 2 )` → `Dev (2).json`. It also replaces a trailing dot in the stem of a numbered copy with an underscore: `Dev. (2)` → `Dev_ (2).json`.
- If `Dev.json` already exists, Studio saves a copy as `Dev (2).json`. If the name already ends in a copy number from 2 to 99 and the file exists, Studio continues the sequence: `Dev (2).json` → `Dev (3).json`. It skips numbers in use and replaces the number with a random code after 99. On import, Studio asks for a new name if the preset name is taken.
- The import list sorts files by name without the final `.json` extension, with the original first and copies in numerical order: `Dev.json`, `Dev (2).json`, `Dev (10).json`.
- If import fails, Studio tells you what to check: file access, UTF-8 and JSON syntax, format version, preset name or layout. Fix the file and press `Enter` again. If the list is empty, check the folder, filename and size, then press `Enter` to refresh it.
- Files contain only the format version, preset name and layout. Empty files and files larger than 16 KiB do not appear in the import list. Each side supports up to 64 segments. Version 1.1 libraries need no conversion.

## Reference

<details>
<summary>Keys, language and demo data</summary>

- `Tab` and `Shift+Tab` switch tabs.
- In **Segments**, `Space` hides a segment or restores it to its previous position. `←` `→` change sides. `-` `+` change the order.
- `L` switches languages. `/statusline` uses your saved language or system language. `/statusline ru` opens Studio in Russian.
- `V` switches between **Snapshot** and **Demo**. Snapshots use only session data. `F5` refreshes the snapshot without losing edits.
- In **Demo → Segments**, press `T` to show or hide **Free limit resets**. The preview groups counts and expiry dates by type and shows the nearest expiry separately. This example is not saved in your profile and does not change account limits.

With OMP's Git integration enabled, Studio reads local Git or jj status. It doesn't fetch pull requests or account limits.

**Demo** shows sample pull requests, account limits, active time, extension statuses, collaborators and streams.

</details>

<details>
<summary>Why does OMP say custom? Why are segments missing?</summary>

OMP calls a user-defined layout `custom`. Studio shows the profile as it was when you opened the editor. `›` marks the preset you're previewing. Matching layouts do not imply that every segment is visible. If several names match, Studio won't guess between them.

Studio won't open if the project overrides `statusLine.*`. To edit the profile's status line, start OMP in a directory without those overrides.

Select a hidden segment in **Segments** to see why: limited space, missing data, Git settings or a value already in the gauge.

For truncated names, open **Segments → Model**, press `E` and check **Model width** and **Model display**.

With **Provider** enabled, **Name** uses the display name from OMP’s catalog when available. OMP 19.6.x and the **ID** and **Full** modes keep the provider ID. Studio reads the conversation tree position the first time that segment appears in a snapshot. Press `F5` to refresh it.

The snapshot shows `/loop` status, but not its countdown or the command input mode: OMP doesn’t expose those details to extensions. OMP itself renders the live status line after you apply the layout.

**Style → Zero counters** adds a row below the prompt. **Zero colour** sets its theme colour for the entire profile. Preset exports omit it.

Supported OMP versions don’t offer custom colours per segment. Resizing the terminal or changing folders leaves your profile intact.

</details>

<details>
<summary>What gets saved? How do I restore my line?</summary>

Studio changes only `statusLine.*` in OMP. No telemetry or model calls.

`statusline-studio.json` stores presets, the active preset name, language, zero-counter settings, original line and previous profile application. Find it with `omp config path`. Limits: 100 presets, 32 characters per name. Names are case-insensitive.

**Restore the previous application.** When a previous version is available, press `P` to compare it with the profile as it was when you opened Studio, not your draft. Scroll differences with `↑↓`. `Esc` returns to your edits without saving. `Space` restores the previous version and its zero-counter settings, discarding unsaved edits.

If another window changed the library, Studio won't overwrite it. Dismiss the error, name your draft with `S` and export it with `X` before reopening the editor.

**Restore your line.** Press `R` to restore the line you had when Studio first saved your library.

- `Space` confirms, hides the extra row and discards unsaved edits. Saved presets stay.
- `Esc` cancels and keeps your draft and undo history.

**Recover your library.** Run `/statusline recover` and confirm. Studio restores the library and zero-counter settings without changing `statusLine.*`, even if the main file is missing.

- The first save creates `statusline-studio.json.bak`. Later saves keep the previous version. Applying without changes leaves the backup intact.
- On recovery, a valid library becomes the new `.bak`. Studio keeps damaged files in `.corrupt-…` and won't overwrite a newer format.

</details>

<details>
<summary>Updates and removal</summary>

For automatic updates at startup, choose **`/settings` → Marketplace Auto-Update → Auto** (`auto`) or run the command below. This affects **all Marketplace plugins** in your profile and current project.

```sh
omp config set marketplace.autoUpdate auto
```

OMP checks catalogs older than 24 hours. To update only Studio, run these commands and start a new session:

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

[How to test in a separate profile and open a pull request](https://github.com/narimanisakhanov-creator/omp-statusline-studio/blob/main/CONTRIBUTING.md)

</details>

## Feedback

[Ask a question or share a layout](https://github.com/narimanisakhanov-creator/omp-statusline-studio/discussions) · [Report a bug](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=bug.yml) · [Request a feature](https://github.com/narimanisakhanov-creator/omp-statusline-studio/issues/new?template=feature.yml)

Discussions and issues are public. Keep profiles, credentials and conversations private. Hide paths, Git branches and session names in screenshots. For vulnerabilities, follow the [security policy](https://github.com/narimanisakhanov-creator/omp-statusline-studio/blob/main/SECURITY.md).

If Studio helped you, consider starring the repository on GitHub.

[Russian settings for OMP](https://github.com/narimanisakhanov-creator/omp-settings-ru) &ensp; [MIT](LICENSE)

Built-in presets are adapted from [Oh My Pi](https://github.com/can1357/oh-my-pi/tree/v19.6.0) (MIT).
