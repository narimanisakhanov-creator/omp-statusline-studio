import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedReport } from "./compatibility-report.ts";

const agent = "@oh-my-pi/pi-coding-agent";
const registry = "https://registry.npmjs.org";
const stable = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/;
const ageSeconds = 72 * 60 * 60;
// Initial support boundary. Advance manually only after every intervening release passes on all three OSes.
const checkedThrough = "19.7.1";

interface Metadata {
	name: string;
	"dist-tags": { latest: string };
	time: Record<string, string>;
	versions: Record<string, { deprecated?: string }>;
}

function exact(version: string) {
	return typeof version === "string" && stable.test(version) && version.split(".").every(n => Number.isSafeInteger(Number(n)));
}

export interface Plan {
	highestPeer: string;
	checkpoint: string;
	latest: string;
	ready: string[];
	waiting: { version: string; eligible: string }[];
	mature: Set<string>;
}

export function compatibilityPlan(metadata: Metadata, peers: string, checkpoint: string, now: number, scheduled = false): Plan {
	if (!exact(checkpoint)) throw new Error("Expected an exact OMP compatibility checkpoint");
	const declared = peers.split("||").map(item => item.trim());
	if (!declared.every(exact)) throw new Error("Expected a list of exact OMP peer versions");
	const highestPeer = declared.sort(Bun.semver.order).at(-1)!;
	const latest = metadata["dist-tags"]?.latest;
	if (metadata.name !== agent || !exact(latest) || !metadata.versions?.[latest] || !metadata.time) {
		throw new Error("Incomplete or invalid stable OMP channel");
	}
	const ready: string[] = [];
	const waiting: Plan["waiting"] = [];
	const mature = new Set<string>();
	let newest: string | undefined;
	for (const [version, release] of Object.entries(metadata.versions)) {
		if (!exact(version) || Bun.semver.order(version, latest) > 0) continue;
		if (!release || typeof release !== "object" || Array.isArray(release)) throw new Error(`Invalid OMP release ${version}`);
		if (release.deprecated) continue;
		const published = metadata.time[version];
		const eligible = Date.parse(published) + ageSeconds * 1000;
		if (typeof published !== "string" || !/^\d{4}-\d\d-\d\dT/.test(published) || !Number.isFinite(eligible)) {
			throw new Error(`Invalid publication time for OMP ${version}`);
		}
		if (eligible > now) {
			waiting.push({ version, eligible: new Date(eligible).toISOString() });
			continue;
		}
		mature.add(version);
		if (Bun.semver.order(version, checkpoint) > 0) ready.push(version);
		if (scheduled && (!newest || Bun.semver.order(version, newest) > 0)) newest = version;
	}
	if (!ready.length && newest) ready.push(newest);
	ready.sort(Bun.semver.order);
	waiting.sort((a, b) => a.eligible.localeCompare(b.eligible));
	return { highestPeer, checkpoint, latest, ready, waiting, mature };
}

export function requireMature(plan: Plan, version: string) {
	if (plan.mature.has(version)) return version;
	const pending = plan.waiting.find(item => item.version === version);
	if (pending) throw new Error(`OMP ${version} is waiting for 72h until ${pending.eligible}`);
	throw new Error("Expected a published, non-deprecated stable OMP version at or below latest");
}

export function sdkCandidate(plan: Plan, sdk: string) {
	if (!exact(sdk)) throw new Error("Expected an exact SDK pin");
	const version = plan.ready.at(-1);
	if (version && Bun.semver.order(version, sdk) > 0) return requireMature(plan, version);
}

// Change only the SDK pin. Peer support and the compatibility checkpoint are manual decisions.
export function sdkManifest(source: string, version: string) {
	const manifest: Manifest = JSON.parse(source);
	const sdk = manifest.devDependencies[agent];
	if (!exact(version) || !exact(sdk) || Bun.semver.order(version, sdk) <= 0) throw new Error("Expected a stable SDK upgrade");
	const next = source.replace(/("devDependencies"\s*:\s*\{[^{}]*?"@oh-my-pi\/pi-coding-agent"\s*:\s*")[^"]+"/, `$1${version}"`);
	const expected = { ...manifest, devDependencies: { ...manifest.devDependencies, [agent]: version } };
	if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(expected)) throw new Error("Unexpected package.json structure");
	return next;
}

export function verifiedSdkLock(directory = process.env.RUNNER_TEMP, digest = process.env.SDK_DIGEST) {
	if (!directory || !digest) throw new Error("Missing SDK artifact or digest");
	const lock = readFileSync(join(directory, "sdk-lock", "bun.lock"));
	if (Bun.SHA256.hash(lock, "hex") !== digest) throw new Error("SDK lock digest mismatch");
	return lock;
}

function prepareSdk(source: string, version: string) {
	const directory = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), "omp-sdk-"));
	try {
		writeFileSync(join(directory, "package.json"), sdkManifest(source, version));
		const path = join(directory, "bun.lock");
		cpSync("bun.lock", path);
		if (run(directory, "install", "--lockfile-only", "--ignore-scripts", "--registry", registry, "--minimum-release-age", String(ageSeconds)) !== "passed") {
			throw new Error("SDK lock generation failed");
		}
		const lock = readFileSync(path);
		const data = Bun.JSONC.parse(lock.toString()) as { workspaces: Record<string, Manifest>; packages: Record<string, string[]> };
		if (data.workspaces[""].devDependencies[agent] !== version || data.packages[agent][0] !== `${agent}@${version}`) {
			throw new Error("Generated lock does not pin the requested SDK");
		}
		return lock;
	} finally {
		rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
	}
}

function releaseLink(version: string) {
	return `[${version}](https://github.com/can1357/oh-my-pi/releases/tag/v${version})`;
}

export function planSummary({ highestPeer, checkpoint, latest, ready, waiting }: Plan, sdk: string) {
	const lines = ["## OMP compatibility · selection",
		`SDK: ${sdk} · highest declared peer: ${highestPeer} · checkpoint: ${checkpoint} · npm latest: ${releaseLink(latest)}`];
	if (ready.length && Bun.semver.order(ready[0], checkpoint) > 0) {
		lines.push(`Ready above checkpoint: ${ready.map(releaseLink).join(", ")}`);
	} else {
		lines.push("No new mature releases above the checkpoint.");
		if (ready.length) lines.push(`Scheduled recheck: ${releaseLink(ready[0])}`);
	}
	if (waiting.length) lines.push("Waiting for 72h · not checked:\n" + waiting.map(({ version, eligible }) => `- ${releaseLink(version)} until ${eligible}`).join("\n"));
	return lines.join("\n\n");
}

type Outcome = "passed" | "failed" | "skipped";
interface Checks { install: Outcome; typecheck: Outcome; tests: Outcome; report?: Outcome }

export function resultSummary(version: string, os: string, { install, typecheck, tests, report }: Checks) {
	const status = install !== "passed" ? "inconclusive · registry or setup failed; compatibility not tested"
		: report === "failed" ? "inconclusive · package report failed; inspect logs"
		: typecheck === "skipped" || tests === "skipped" ? "inconclusive · incomplete checks"
		: typecheck === "passed" && tests === "passed" ? "checks passed" : "checks failed · inspect logs";
	return `## OMP ${releaseLink(version)} · ${os} · ${status}\n\n| Install | Typecheck | Tests |\n| --- | --- | --- |\n| ${install} | ${typecheck} | ${tests} |`;
}

function summary(text: string) {
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
	else console.log(text);
}

async function resolve(manifest: Manifest) {
	const response = await fetch(`${registry}/${agent.replace("/", "%2F")}`, { redirect: "error", signal: AbortSignal.timeout(60000) });
	if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`);
	return compatibilityPlan(await response.json() as Metadata, manifest.peerDependencies[agent], checkedThrough, Date.now(), process.env.GITHUB_EVENT_NAME === "schedule");
}

interface Manifest {
	readonly devDependencies: Readonly<Record<string, string>>;
	readonly peerDependencies: Readonly<Record<string, string>>;
}

function run(cwd: string, ...args: string[]): Outcome {
	const child = Bun.spawnSync([process.execPath, ...args], { cwd, stdout: "inherit", stderr: "inherit" });
	return child.success ? "passed" : "failed";
}

function install(directory: string, manifest: Manifest, version: string) {
	for (const path of ["index.ts", "src", "scripts", "test", "tsconfig.json", "assets", "README.md", "README.en.md", "LICENSE", "bun.lock"]) {
		cpSync(path, join(directory, path), { recursive: true });
	}
	const temporary = join(directory, "package.json");
	writeFileSync(temporary, JSON.stringify({
		...manifest,
		devDependencies: { ...manifest.devDependencies, [agent]: version },
		peerDependencies: { ...manifest.peerDependencies, [agent]: version },
	}));
	if (run(directory, "install", "--ignore-scripts", "--registry", registry, "--minimum-release-age", String(ageSeconds)) !== "passed") {
		throw new Error("Candidate installation failed");
	}
	// Release tests must see the real peer support and pinned SDK, not a fictional release.
	cpSync("package.json", temporary);
	return assertInstalled(directory, version);
}

function assertInstalled(directory: string, version: string) {
	const root = join(directory, "node_modules", agent);
	const installed = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	if (installed.name !== agent || installed.version !== version) throw new Error("OMP version mismatch");
	return root;
}

async function check(manifest: Manifest, version: string, selection: Promise<Plan>) {
	const results: Checks = { install: "failed", typecheck: "skipped", tests: "skipped" };
	let directory: string | undefined;
	let report = "Package comparison unavailable.";
	try {
		requireMature(await selection, version);
		directory = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), "omp-compat-"));
		const root = install(directory, manifest, version);
		results.install = "passed";
		results.report = "failed";
		try {
			report = installedReport(version, root);
			results.report = "passed";
		} finally {
			results.typecheck = run(directory, "run", "typecheck");
			results.tests = run(directory, "test");
		}
		if (results.typecheck !== "passed" || results.tests !== "passed") throw new Error(`Checks failed for OMP ${version}`);
	} finally {
		try {
			summary(`${resultSummary(version, process.env.RUNNER_OS ?? process.platform, results)}\n\n${report}`);
		} finally {
			if (directory) rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
		}
	}
}

export function groupVersions(versions: string[]) {
	const groups = Array.from({ length: Math.min(32, versions.length) }, (): string[] => []);
	versions.forEach((version, index) => groups[index % groups.length].push(version));
	return groups;
}

export async function checkGroup(versions: unknown, runCheck: (version: string) => Promise<void>) {
	if (!Array.isArray(versions) || !versions.length || !versions.every(exact)) throw new Error("Expected exact OMP versions");
	const failures: Error[] = [];
	for (const version of versions) {
		try { await runCheck(version); }
		catch (cause) { failures.push(new Error(`OMP ${version}`, { cause })); }
	}
	if (failures.length) throw new AggregateError(failures, `Incomplete or failed checks: ${failures.map(error => error.message).join(", ")}`);
}

async function main() {
	const source = readFileSync("package.json", "utf8");
	const manifest: Manifest = JSON.parse(source);
	const [command, version] = process.argv.slice(2);
	if (command === "dry-run" || command === "prepare") {
		const sdk = manifest.devDependencies[agent];
		const candidate = sdkCandidate(await resolve(manifest), sdk);
		if (command === "prepare" && (!candidate || candidate !== version || !process.env.GITHUB_OUTPUT)) throw new Error("SDK selection changed or missing job output");
		if (!candidate) return console.log("No eligible SDK upgrade");
		const lock = prepareSdk(source, candidate);
		console.log(`SDK ${sdk} → ${candidate}: package.json + bun.lock (${lock.length} bytes), lock pin verified; peer support unchanged. Frozen install and tests run in CI.`);
		if (command === "prepare") {
			if (!process.env.RUNNER_TEMP) throw new Error("Expected a CI temporary directory");
			writeFileSync(join(process.env.RUNNER_TEMP, "bun.lock"), lock, { flag: "wx" });
			appendFileSync(process.env.GITHUB_OUTPUT!, `digest=${Bun.SHA256.hash(lock, "hex")}\n`);
		}
		return;
	}
	if (command === "verify-sdk") {
		if (process.env.GITHUB_ACTIONS !== "true") throw new Error("Expected a disposable CI checkout");
		const lock = verifiedSdkLock();
		writeFileSync("package.json", sdkManifest(source, version));
		writeFileSync("bun.lock", lock);
		if (run(process.cwd(), "install", "--frozen-lockfile", "--ignore-scripts", "--registry", registry) !== "passed") throw new Error("Frozen install failed");
		assertInstalled(process.cwd(), version);
		return;
	}
	if (command === "check" || command === "group") {
		const versions = command === "check" ? [version] : JSON.parse(process.env.OMP_VERSIONS ?? "[]");
		let selection: Promise<Plan> | undefined;
		return checkGroup(versions, candidate => {
			console.log(`Checking OMP ${candidate}`);
			return check(manifest, candidate, selection ??= resolve(manifest));
		});
	}
	if (command !== "resolve") throw new Error("Usage: compatibility.ts resolve | check <version> | dry-run");
	try {
		const plan = await resolve(manifest);
		summary(planSummary(plan, manifest.devDependencies[agent]));
		if (process.env.GITHUB_OUTPUT) {
			const groups = groupVersions(plan.ready).map(versions => ({ first: versions[0], versions: JSON.stringify(versions) }));
			const candidate = sdkCandidate(plan, manifest.devDependencies[agent]);
			appendFileSync(process.env.GITHUB_OUTPUT, `groups=${JSON.stringify(groups)}\ncandidate=${candidate ?? ""}\n`);
		}
	} catch (error) {
		summary("## OMP selection failed · registry, metadata or configuration error. No compatibility verdict.");
		throw error;
	}
}

if (import.meta.main) await main();
