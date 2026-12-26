import { readFileSync } from "node:fs";
import { join } from "node:path";
import { segmentFields } from "../src/fields.ts";
import { baseLayout, gauges, segments, separators, type Segment } from "../src/model.ts";
import type { Values } from "../src/storage.ts";

interface Sources {
	schema?: string;
	settings?: string;
	options?: string;
	changelog?: string;
}

// Read declarations as data, never import or evaluate candidate code to prepare the report.
function catalog(schema: string | undefined, name: string): string[] | undefined {
	const body = schema?.match(new RegExp(`^export const ${name}\\s*(?::[^=]+)?=\\s*(\\[[^\\]]*\\])`, "m"))?.[1];
	if (!body) return;
	let items: unknown;
	try { items = Bun.JSONC.parse(body); }
	catch (error) {
		if (error instanceof SyntaxError) return;
		throw error;
	}
	if (Array.isArray(items) && items.length && items.every(item => typeof item === "string" && /^[\w-]+$/.test(item))) return items;
}

function optionKeys(source?: string): string[] | undefined {
	const block = source?.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").match(/export interface StatusLineSegmentOptions\s*\{([\s\S]*?)^\}/m)?.[1];
	if (!block) return;
	const keys: string[] = [];
	const rest = block.replace(/(\w+)\??\s*:\s*\{([^{}]*)\}\s*;?/g, (_, segment: string, options: string) => {
		for (const field of options.split(";")) {
			if (!field.trim()) continue;
			const key = field.match(/^\s*(\w+)\??\s*:\s*[^:]+$/)?.[1];
			if (!key) return "?";
			keys.push(`${segment}.${key}`);
		}
		return "";
	});
	if (!rest.trim() && keys.length) return keys;
}

function studioOptions() {
	const source = baseLayout();
	const draft = baseLayout();
	for (const id of Object.keys(segments) as Segment[]) {
		for (const field of segmentFields(id)) field.change(draft, 1, source);
	}
	return Object.entries(draft.segmentOptions).flatMap(([segment, options]) => Object.keys(options).map(key => `${segment}.${key}`));
}

function notes(version: string, changelog?: string) {
	const section = changelog?.split(/^## /m).find(text => text.startsWith(`[${version}]`));
	if (!section) return "Version notes unavailable in the package.";
	const lines = section.split(/\r?\n/).filter(line => /^[-*] /.test(line) && /status[ -]?line|composer\.bar/i.test(line));
	if (!lines.length) return "No explicit status-line or composer.bar entries in this version’s notes.";
	return lines.map(line => {
		const text = line.slice(2).replace(/\(\[#\d+\].*$/, "").replace(/[`\p{Cc}\p{Bidi_Control}]/gu, "").trim();
		return `- \`${text.replaceAll("<", "‹").replaceAll(">", "›")}\``;
	}).join("\n");
}

const presets = {
	default: true, minimal: true, compact: true, full: true, nerd: true, ascii: true, custom: true,
} satisfies Record<Values["preset"], boolean>;

function list(items: readonly string[]) {
	return items.length ? items.map(item => `\`${item}\``).join(", ") : "—";
}

export function statusReport(version: string, { schema, settings, options, changelog }: Sources) {
	const ids = Array.from(settings?.matchAll(/\bid\s*:\s*["'](statusLine\.[\w.-]+|composer\.bar)["']/g) ?? [], match => match[1]);
	const extra = Array.from(schema?.matchAll(/^export const (\w+)/gm) ?? [], match => match[1]).filter(name => ![
		"STATUS_LINE_SEGMENT_IDS", "STATUS_LINE_PRESET_VALUES", "STATUS_LINE_SEPARATOR_VALUES", "CONTEXT_LINE_MODE_VALUES",
		"CUSTOM_STATUS_LINE_DEFAULTS", "COMPOSER_BAR_ITEMS", "DEFAULT_COMPOSER_BAR",
	].includes(name));
	const status = ids.filter(id => id.startsWith("statusLine."));
	const rows = [
		"### Status line · installed package vs Studio",
		"| Feature | OMP count | OMP only · review for Studio | Studio only · check host support |",
		"| --- | ---: | --- | --- |",
	];
	function compare(feature: string, omp: string[] | undefined, studio: readonly string[]) {
		if (!omp) rows.push(`| ${feature} | unavailable | not compared | not compared |`);
		else rows.push(`| ${feature} | ${omp.length} | ${list(omp.filter(key => !studio.includes(key)))} | ${list(studio.filter(key => !omp.includes(key)))} |`);
	}
	compare("Segments", catalog(schema, "STATUS_LINE_SEGMENT_IDS"), Object.keys(segments));
	compare("Separators", catalog(schema, "STATUS_LINE_SEPARATOR_VALUES"), separators);
	compare("Context modes", catalog(schema, "CONTEXT_LINE_MODE_VALUES"), gauges);
	compare("Native presets", catalog(schema, "STATUS_LINE_PRESET_VALUES"), Object.keys(presets));
	// Selection and the privileged PR job run before installation. Never import runtime SDK code here.
	compare("Settings", status.length ? status : undefined, Object.keys({ ...baseLayout(), preset: "custom" }).map(key => `statusLine.${key}`));
	compare("Segment controls", optionKeys(options), studioOptions());
	const bar = catalog(schema, "COMPOSER_BAR_ITEMS");
	if (bar || ids.includes("composer.bar")) {
		rows.push("", `Related: \`composer.bar\` (native composer, separate from \`statusLine\`). Items: ${bar ? list(bar) : "unavailable"}.`);
	}
	if (extra.length) rows.push("", `Unclassified schema exports to review: ${list(extra)}.`);
	rows.push("", "Catalog comparison covers names, not rendering or defaults. Unavailable = inspect the package source manually.",
		"", "### Release notes · status line", notes(version, changelog));
	return rows.join("\n");
}

export function installedReport(version: string, root: string) {
	function source(path: string) {
		try { return readFileSync(join(root, path), "utf8"); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
	}
	return statusReport(version, {
		schema: source("src/config/status-line-schema.ts"), settings: source("src/modes/settings.ts"),
		options: source("src/modes/view-model/status-line/types.ts"), changelog: source("CHANGELOG.md"),
	});
}
