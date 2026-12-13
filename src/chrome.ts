import { clip, width } from "./model.ts";

const color = (rgb: string) => (text: string) => `\x1b[38;2;${rgb}m${text}\x1b[0m`;
export const mint = color("89;223;188");
export const lavender = color("182;161;255");
export const warm = color("255;189;116");
export const muted = color("134;149;173");
export const white = color("224;232;244");

export function pad(text: string, cells: number): string {
	const line = clip(text, cells);
	return line + " ".repeat(Math.max(0, cells - width(line)));
}

export function hint(key: string, label: string): string {
	return `${warm(key)} ${white(label)}`;
}
