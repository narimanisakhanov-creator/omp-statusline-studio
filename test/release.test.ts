import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRelease } from "../scripts/release.ts";
import { candidateVersion } from "../scripts/compatibility.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";
const { version, description, devDependencies } = await Bun.file(join(import.meta.dir, "../package.json")).json();
const name = "omp-statusline-studio";
const owner = "narimanisakhanov-creator";
const notes = {
	benefitRu: "Сравнение перед откатом", benefitEn: "Compare before restoring",
	ru: "Показываем отличия до применения.", en: "See exactly what will change.",
};

test("compatibility selects a mature stable release without downgrading or following a moved dist-tag", () => {
	const now = Date.parse("2026-03-05T00:00:00Z");
	const old = "2026-03-02T00:00:00Z";
	const releases = { "19.6.1": old, "19.7.0": old, "19.7.1": old, "19.7.2": "2026-03-02T00:00:01Z",
		"19.8.0-rc.1": old, "19.8.1": old, "19.9.0": old };
	const metadata = { name: "@oh-my-pi/pi-coding-agent", "dist-tags": { latest: "19.8.1" }, time: releases,
		versions: { "19.6.1": {}, "19.7.0": {}, "19.7.1": { deprecated: "replaced" }, "19.7.2": {}, "19.8.0-rc.1": {}, "19.9.0": {} } };
	expect(candidateVersion(metadata, "19.6.0", now)).toBe("19.7.0");
	expect(candidateVersion(metadata, "19.6.0", now + 1000)).toBe("19.7.2");
	expect(candidateVersion(metadata, "19.8.2", now)).toBe("19.8.2");
	expect(() => candidateVersion({ ...metadata, name: "other" }, "19.6.0", now)).toThrow();
	expect(() => candidateVersion({ ...metadata, "dist-tags": { latest: "next" } }, "19.6.0", now)).toThrow();
});

test("the catalog pins the packed plugin to the checked commit and both downloads match SHA256SUMS", async () => {
	const temp = mkdtempSync(join(tmpdir(), "studio-release-"));
	try {
		const dir = join(temp, "release");
		buildRelease(version, sha, dir);
		const catalog = readFileSync(join(dir, "marketplace.json"));
		expect(JSON.parse(catalog.toString())).toEqual({
			name, owner: { name: owner }, plugins: [{
				name, version, description,
				source: { source: "github", repo: `${owner}/${name}`, ref: `v${version}`, sha },
			}],
		});
		const filename = `${name}-${version}.tgz`;
		const archive = readFileSync(join(dir, filename));
		const files = await new Bun.Archive(archive).files();
		expect(await files.get("package/package.json")?.json()).toMatchObject({ name, version, omp: { extensions: ["./index.ts"] } });
		expect(await files.get("package/index.ts")?.text()).toBe(await Bun.file(join(import.meta.dir, "../index.ts")).text());
		expect([...files.keys()].some(path => /^package\/(?:scripts|test|node_modules|\.github)\//.test(path))).toBe(false);
		expect(readFileSync(join(dir, "SHA256SUMS"), "utf8").trimEnd().split("\n").sort()).toEqual([
			`${createHash("sha256").update(catalog).digest("hex")}  marketplace.json`,
			`${createHash("sha256").update(archive).digest("hex")}  ${filename}`,
		].sort());
		expect(() => buildRelease(version, sha, dir)).toThrow(/EEXIST/);
	} finally { rmSync(temp, { recursive: true, force: true }); }
});

test("a reviewed release has a bilingual title and actionable notes for its own version outside the plugin archive", () => {
	const temp = mkdtempSync(join(tmpdir(), "studio-notes-"));
	try {
		const dir = join(temp, "release");
		buildRelease(version, sha, dir, notes);
		const heading = readFileSync(join(dir, "title.txt"), "utf8").trim();
		for (const part of [`v${version}`, notes.benefitRu, notes.benefitEn]) expect(heading).toContain(part);
		const [ru, en] = readFileSync(join(dir, "notes.md"), "utf8").split("## English");
		expect(ru).toMatch(/19\.7\.1[^.\n]*Windows[^.\n]*только импорт и применение/);
		expect(en).toMatch(/19\.7\.1[^.\n]*Windows[^.\n]*only import and apply/);
		const sdk = devDependencies["@oh-my-pi/pi-coding-agent"];
		for (const [body, lang, summary] of [[ru, "ru", notes.ru], [en, "en", notes.en]]) {
			expect(body).toContain(summary);
			expect(body).toContain(`CI: SDK ${sdk}`);
			expect(body).toContain(`/statusline ${lang}`);
			expect(body).toContain(`omp plugin install ${name}@${name}`);
			expect(body).toContain(`omp plugin upgrade ${name}@${name} --scope user`);
			expect(body).toContain(`${name}-${version}.tgz`);
		}
	} finally { rmSync(temp, { recursive: true, force: true }); }
});

test("a partial translation or multi-line title never produces a publishable directory", () => {
	const temp = mkdtempSync(join(tmpdir(), "studio-invalid-notes-"));
	try {
		const dir = join(temp, "release");
		for (const input of [{ ...notes, ru: " " }, { ...notes, en: "" }, { ...notes, benefitRu: "" },
			{ ...notes, benefitEn: "Preview\nextra" }]) {
			expect(() => buildRelease(version, sha, dir, input)).toThrow(/bilingual/);
			expect(existsSync(dir)).toBe(false);
		}
	} finally { rmSync(temp, { recursive: true, force: true }); }
});

test("an abbreviated, non-hex or null SHA or unconfirmed package version cannot produce artifacts", () => {
	const temp = mkdtempSync(join(tmpdir(), "studio-invalid-release-"));
	try {
		const dir = join(temp, "release");
		for (const invalid of [sha.slice(0, 7), "x".repeat(40), "0".repeat(40), sha + "\n"]) {
			expect(() => buildRelease(version, invalid, dir)).toThrow(/SHA/);
		}
		for (const invalid of ["", `v${version}`, `${version}\n`, version === "0.0.0" ? "0.0.1" : "0.0.0"]) {
			expect(() => buildRelease(invalid, sha, dir)).toThrow(/version/);
		}
		expect(existsSync(dir)).toBe(false);
	} finally { rmSync(temp, { recursive: true, force: true }); }
});
