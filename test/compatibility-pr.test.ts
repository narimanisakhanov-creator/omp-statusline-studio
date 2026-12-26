import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compatibilityPlan, resultSummary, sdkCandidate, sdkManifest, verifiedSdkLock } from "../scripts/compatibility.ts";
import { duplicateUpdate } from "../scripts/compatibility-pr.ts";

const name = "@oh-my-pi/pi-coding-agent";
const versions = ["19.8.9", "19.8.10", "19.8.11", "19.8.12"];
const plan = compatibilityPlan({
	name, "dist-tags": { latest: "19.8.12" },
	versions: { "19.8.9": {}, "19.8.10": {}, "19.8.11": { deprecated: "unsupported" }, "19.8.12": {} },
	time: Object.fromEntries(versions.map(version => [version, version === "19.8.12" ? "2026-03-04T00:00:00Z" : "2026-03-01T00:00:00Z"])),
}, "19.8.9", "19.8.8", Date.parse("2026-03-05T00:00:00Z"));

test("a failed package report cannot yield a green summary even when both checks passed", () => {
	const checks = { install: "passed", typecheck: "passed", tests: "passed", report: "failed" } as const;
	const summary = resultSummary("19.8.10", "Linux", checks);
	expect(summary).not.toContain("checks passed");
	expect(summary).toContain("report failed");
});

test("large SDK locks survive artifact transport and altered bytes fail verification", () => {
	const directory = mkdtempSync(join(tmpdir(), "studio-sdk-lock-"));
	try {
		mkdirSync(join(directory, "sdk-lock"));
		const path = join(directory, "sdk-lock", "bun.lock");
		const data = Buffer.alloc(65536, 65);
		const digest = Bun.SHA256.hash(data, "hex");
		writeFileSync(path, data);
		expect(verifiedSdkLock(directory, digest).equals(data)).toBe(true);
		data[64000] = 66;
		writeFileSync(path, data);
		expect(() => verifiedSdkLock(directory, digest)).toThrow(/digest mismatch/);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
test("SDK proposal picks the newest checked mature version and never downgrades or repeats a pin", () => {
	expect(sdkCandidate(plan, "19.8.9")).toBe("19.8.10");
	for (const sdk of ["19.8.10", "19.8.12", "20.0.0"]) expect(sdkCandidate(plan, sdk)).toBeUndefined();
	expect(sdkCandidate({ ...plan, ready: [] }, "19.8.9")).toBeUndefined();
	expect(() => sdkCandidate(plan, "^19.8.9")).toThrow();
});

test("SDK proposal preserves peer support, release identity, formatting and unrelated pins", () => {
	const source = `{"version":"19.8.9","peerDependencies":{"${name}":"19.8.9"},"devDependencies": { "other": "19.8.9", "${name}": "19.8.9" }}\n`;
	expect(sdkManifest(source, "19.8.10")).toBe(source.replace('"19.8.9" }}', '"19.8.10" }}'));
	for (const value of ["19.8.9", "19.8.1", "19.8.11-rc.1", "19.8.10\nnext=1"]) expect(() => sdkManifest(source, value)).toThrow();
});

test("duplicate prevention includes declined proposals and other open SDK updates but not unrelated work", () => {
	const branch = "automation/omp-sdk-19.8.10";
	const repo = "owner/studio";
	const pr = (ref: string, state: string, full_name = repo) => ({ state, head: { ref, repo: { full_name } } });
	expect(duplicateUpdate([pr(branch, "closed")], repo, branch)).toBe(true);
	expect(duplicateUpdate([pr("automation/omp-sdk-19.8.9", "open")], repo, branch)).toBe(true);
	expect(duplicateUpdate([pr(branch, "open", "fork/studio"), pr("feature", "open"), pr("automation/omp-sdk-19.8.9", "closed")], repo, branch)).toBe(false);
});
