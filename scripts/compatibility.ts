import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const agent = "@oh-my-pi/pi-coding-agent";
const registry = "https://registry.npmjs.org";
const stable = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/;
const ageSeconds = 72 * 60 * 60;

interface Metadata {
	name: string;
	"dist-tags": { latest: string };
	time: Record<string, string>;
	versions: Record<string, { deprecated?: string }>;
}

export function candidateVersion(metadata: Metadata, pinned: string, now: number): string {
	const latest = metadata["dist-tags"]?.latest;
	if (metadata.name !== agent || typeof latest !== "string" || !stable.test(latest)) {
		throw new Error("Invalid stable OMP channel");
	}
	const cutoff = now - ageSeconds * 1000;
	let version = pinned;
	for (const [candidate, published] of Object.entries(metadata.time)) {
		if (stable.test(candidate) && typeof published === "string" && Date.parse(published) <= cutoff
			&& Bun.semver.order(candidate, latest) <= 0 && Bun.semver.order(candidate, version) > 0
			&& metadata.versions[candidate] && !metadata.versions[candidate].deprecated) version = candidate;
	}
	return version;
}

async function main() {
	const manifest = JSON.parse(readFileSync("package.json", "utf8"));
	const pinned = manifest.devDependencies[agent];
	const { GITHUB_OUTPUT, RUNNER_TEMP, OMP_VERSION } = process.env;
	if (!GITHUB_OUTPUT || !RUNNER_TEMP) throw new Error("Expected a GitHub Actions runner");
	if (process.argv[2] === "resolve") {
		const response = await fetch(`${registry}/${agent.replace("/", "%2F")}`, { redirect: "error" });
		if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`);
		const metadata = await response.json() as Metadata;
		const version = candidateVersion(metadata, pinned, Date.now());
		console.log(`Pinned: ${pinned}; latest: ${metadata["dist-tags"].latest}; testing: ${version} (72h cooldown for new releases)`);
		appendFileSync(GITHUB_OUTPUT, `version=${version}\n`);
		return;
	}
	if (!OMP_VERSION || !stable.test(OMP_VERSION)) throw new Error("Expected an exact OMP version");
	const directory = mkdtempSync(join(RUNNER_TEMP, "omp-compat-"));
	for (const path of ["index.ts", "src", "scripts", "test", "tsconfig.json", "assets", "README.md", "README.en.md", "LICENSE", "bun.lock"]) {
		cpSync(path, join(directory, path), { recursive: true });
	}
	manifest.devDependencies[agent] = manifest.peerDependencies[agent] = OMP_VERSION;
	writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
	execFileSync(process.execPath, ["install", "--ignore-scripts", "--registry", registry, "--minimum-release-age", String(ageSeconds)], {
		cwd: directory, stdio: "inherit",
	});
	const installed = JSON.parse(readFileSync(join(directory, "node_modules", agent, "package.json"), "utf8"));
	if (installed.name !== agent || installed.version !== OMP_VERSION) throw new Error("OMP version mismatch");
	console.log(`Testing ${agent}@${OMP_VERSION}`);
	appendFileSync(GITHUB_OUTPUT, `directory=${directory}\n`);
}

if (import.meta.main) await main();
