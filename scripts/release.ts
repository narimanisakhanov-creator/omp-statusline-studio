import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const owner = "narimanisakhanov-creator";

export function buildRelease(confirmation: string, sha: string, dir: string) {
	const { name, version, description } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	if (name !== "omp-statusline-studio" || typeof description !== "string" || !description.trim()) {
		throw new Error("Unexpected package identity or missing description");
	}
	if (confirmation !== version || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) {
		throw new Error("Confirm the exact stable package.json version (X.Y.Z)");
	}
	if (!/^[0-9a-f]{40}$/.test(sha) || sha === "0".repeat(40)) throw new Error("Expected a full commit SHA");

	// Never pack into an existing directory, even for a repeated dry run.
	mkdirSync(dir);
	execFileSync(process.execPath, ["pm", "pack", "--ignore-scripts", "--destination", resolve(dir), "--quiet"], { cwd: root });
	const source = { source: "github", repo: `${owner}/${name}`, ref: `v${version}`, sha };
	const catalog = { name, owner: { name: owner }, plugins: [{ name, description, version, source }] };
	writeFileSync(join(dir, "marketplace.json"), JSON.stringify(catalog, null, 2) + "\n", { flag: "wx" });
	const sums = ["marketplace.json", `${name}-${version}.tgz`].map(file => {
		const hash = new Bun.CryptoHasher("sha256").update(readFileSync(join(dir, file))).digest("hex");
		return `${hash}  ${file}\n`;
	});
	writeFileSync(join(dir, "SHA256SUMS"), sums.join(""), { flag: "wx" });
}

if (import.meta.main) {
	const [, , version, sha, dir] = process.argv;
	if (!dir) throw new Error("Usage: bun scripts/release.ts <version> <full-sha> <new-directory>");
	buildRelease(version, sha, dir);
}
