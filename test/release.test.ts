import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRelease } from "../scripts/release.ts";
import { candidateVersion } from "../scripts/compatibility.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";
const { version, description } = await Bun.file(join(import.meta.dir, "../package.json")).json();
const name = "omp-statusline-studio";
const owner = "narimanisakhanov-creator";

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
