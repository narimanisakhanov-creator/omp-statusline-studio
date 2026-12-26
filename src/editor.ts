import type { Lang, Layout, Preset } from "./model.ts";
import type { LineState } from "./comparison.ts";
import { EditorModel, type Preferences } from "./editor-model.ts";
import { input } from "./editor-input.ts";
import { EditorView } from "./editor-view.ts";

export type Action =
	| { type: "cancel" }
	| ({ type: "apply"; presets: Preset[]; favorites?: string[]; lang: Lang; activePreset?: string; detached?: true; libraryOnly?: true } & LineState)
	| { type: "restore"; lang: Lang }
	| { type: "previous"; lang: Lang };

export class Editor {
	private readonly model: EditorModel;
	private readonly view = new EditorView();

	constructor(current: Layout, saved: Preset[], language: Lang, canRestore: boolean,
		options: Preferences = {}, previous?: LineState) {
		this.model = new EditorModel(current, saved, language, canRestore, options, previous);
	}

	saveFailed(message: string): void {
		this.model.saveFailed(message);
	}

	input(raw: string): Action | undefined {
		return input(this.model, raw);
	}

	render(columns: number, rows: number): string[] {
		return this.view.render(this.model, columns, rows);
	}
}
