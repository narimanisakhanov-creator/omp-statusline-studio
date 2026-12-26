import { expect, test } from "bun:test";
import { checkGroup, compatibilityPlan, groupVersions, planSummary, requireMature, resultSummary } from "../scripts/compatibility.ts";
import { statusReport } from "../scripts/compatibility-report.ts";

const now = Date.parse("2026-03-05T00:00:00Z");
const old = "2026-02-20T00:00:00Z";
const cutoff = "2026-03-02T00:00:00Z";
const peers = "19.6.1 || 19.7.10 || 19.7.2";
const metadata = {
	name: "@oh-my-pi/pi-coding-agent", "dist-tags": { latest: "19.8.2" },
	versions: {
		"19.6.1": {}, "19.7.2": {}, "19.7.10": {}, "19.8.1": {}, "19.7.11": {}, "19.8.0": { deprecated: "replaced" },
		"19.8.2": {}, "19.8.2-rc.1": {}, "19.9.0": {},
	},
	time: {
		"19.6.1": old, "19.7.2": old, "19.7.10": old, "19.7.11": old, "19.7.12": old, "19.8.0": old,
		"19.8.1": cutoff, "19.8.2": "2026-03-02T00:00:01Z", "19.8.2-rc.1": old, "19.9.0": old,
	},
};

test("enumerates mature intermediate releases numerically, not the SDK, prereleases, unpublished, deprecated or above latest", () => {
	const plan = compatibilityPlan(metadata, peers, "19.7.10", now);
	expect(plan.highestPeer).toBe("19.7.10");
	expect(plan.ready).toEqual(["19.7.11", "19.8.1"]);
	expect(plan.waiting).toEqual([{ version: "19.8.2", eligible: "2026-03-05T00:00:01.000Z" }]);
	expect(compatibilityPlan(metadata, peers, "19.7.10", now + 1000).ready).toEqual(["19.7.11", "19.8.1", "19.8.2"]);
});

test("promoting a peer or missing scheduled runs never advances the independent checkpoint", () => {
	const promoted = "19.6.1 || 19.8.2";
	const early = compatibilityPlan(metadata, promoted, "19.7.10", now, true);
	expect(early.ready).toEqual(["19.7.11", "19.8.1"]);
	expect(planSummary(early, "19.6.1")).toContain("2026-03-05T00:00:01.000Z");
	const later = now + 10 * 86400000;
	for (const scheduled of [false, true]) {
		expect(compatibilityPlan(metadata, promoted, "19.7.10", later, scheduled).ready).toEqual(["19.7.11", "19.8.1", "19.8.2"]);
	}
	const none = compatibilityPlan(metadata, promoted, "19.8.2", later);
	expect(none.ready).toEqual([]);
	expect(none.waiting).toEqual([]);
	expect(planSummary(none, "19.6.1")).toContain("No new");
	expect(compatibilityPlan(metadata, promoted, "19.8.2", later, true).ready).toEqual(["19.8.2"]);
	expect(compatibilityPlan(metadata, promoted, "19.8.1", now, true).ready).toEqual(["19.8.1"]);
	expect(() => compatibilityPlan(metadata, promoted, "^19.8.1", later)).toThrow();
});

test("more than 256 releases are balanced into at most 32 groups, with no gaps or duplicate checks", () => {
	const releases = Array.from({ length: 301 }, (_, i) => `20.0.${i}`);
	const groups = groupVersions(releases);
	expect(groups.length).toBeLessThanOrEqual(32);
	expect(groups.flat().sort(Bun.semver.order)).toEqual(releases);
	const sizes = groups.map(group => group.length);
	expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
	expect(groupVersions([])).toEqual([]);
});

test("a failed install fails the group but cannot suppress later releases", async () => {
	const attempts: string[] = [];
	await expect(checkGroup(["19.7.11", "19.8.1", "19.8.2"], async version => {
		attempts.push(version);
		if (version === "19.8.1") throw new Error("install failed");
	})).rejects.toThrow(/19\.8\.1/);
	expect(attempts).toEqual(["19.7.11", "19.8.1", "19.8.2"]);
});

test("the entire group is validated before starting a candidate", async () => {
	const attempts: string[] = [];
	await expect(checkGroup(["19.8.1", "19.8.2;echo bad"], async version => { attempts.push(version); })).rejects.toThrow();
	expect(attempts).toEqual([]);
});

test("rejects malformed peer ranges and incomplete registry data rather than reporting no releases", () => {
	for (const range of ["^19.6.1", "19.7.1 || latest", "19.7.1 || ", "19.7.1\nversion=next"]) {
		expect(() => compatibilityPlan(metadata, range, "19.7.10", now)).toThrow();
	}
	for (const bad of [
		{ name: "other" }, { "dist-tags": { latest: "next" } }, { versions: {} },
		{ time: { ...metadata.time, "19.7.11": "unknown" } }, { time: {} },
	]) expect(() => compatibilityPlan({ ...metadata, ...bad }, peers, "19.7.10", now)).toThrow();
});

test("an explicit local check cannot bypass release eligibility or inject an argument", () => {
	const plan = compatibilityPlan(metadata, peers, "19.7.10", now);
	for (const version of ["19.8.2", "19.8.0", "19.7.12", "19.9.0", "19.8.2-rc.1", "19.7.11; echo bad", "--help"]) {
		expect(() => requireMature(plan, version)).toThrow();
	}
	expect(() => requireMature(plan, "19.8.2")).toThrow(/2026-03-05T00:00:01/);
	expect(requireMature(plan, "19.7.10")).toBe("19.7.10");
});

const files = {
	schema: `export const STATUS_LINE_SEGMENT_IDS = ["model", "extra",];
export const STATUS_LINE_PRESET_VALUES = ["custom", "minimal"] as const;
export const STATUS_LINE_SEPARATOR_VALUES = ["pipe", "waves"];
export const CONTEXT_LINE_MODE_VALUES = ["off"];
export const COMPOSER_BAR_ITEMS = ["model", "path"];
export const STATUS_LINE_TINTS = ["warm", "cold"];`,
	settings: `register({ id: "statusLine.preset" });\nregister({ id: "statusLine.glow" });\nregister({ id: "composer.bar" });`,
	options: `export interface StatusLineSegmentOptions {
	model?: { showProvider?: boolean; showBadge?: boolean };
}`,
	changelog: "## [19.8.2]\n- Status line unrelated.\n## [19.8.1] - date\n- Status-line clock <img src=x> changed.\n## [19.8.0]\n- Status line older.",
};

test("reports actual SDK/Studio differences and only the candidate's status notes, not active markup", () => {
	const report = statusReport("19.8.1", files);
	for (const item of ["extra", "waves", "statusLine.glow", "model.showBadge", "composer.bar", "clock", "statusLine.transparent", "STATUS_LINE_TINTS"]) {
		expect(report).toContain(item);
	}
	for (const item of ["unrelated", "older", "<img", "model.showProvider"]) expect(report).not.toContain(item);
});

test("partial data never masquerades as an empty catalog or a complete comparison", () => {
	const report = statusReport("19.8.1", { ...files, schema: 'export const STATUS_LINE_SEGMENT_IDS = ["known", compute()];', options: undefined });
	expect(report).toContain("unavailable");
	expect(report).toContain("statusLine.glow");
	expect(report).not.toContain("known");
});

test("setup failures are inconclusive; typecheck failures preserve the separate test result and platform", () => {
	const setup = resultSummary("19.8.1", "Linux", { install: "failed", typecheck: "skipped", tests: "skipped" });
	expect(setup).toContain("inconclusive");
	expect(setup).toContain("19.8.1");
	expect(setup).toContain("Linux");
	const failed = resultSummary("19.8.1", "Windows", { install: "passed", typecheck: "failed", tests: "passed" });
	expect(failed).toContain("Windows");
	expect(failed).toContain("| passed | failed | passed |");
});
