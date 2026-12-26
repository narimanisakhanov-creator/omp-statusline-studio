import { readFileSync } from "node:fs";
import { sdkManifest, verifiedSdkLock } from "./compatibility.ts";

const prefix = "automation/omp-sdk-";
interface Pull { state: string; head: { ref: string; repo: { full_name: string } | null } }

export function duplicateUpdate(pulls: Pull[], repo: string, branch: string) {
	return pulls.some(({ state, head }) => head.repo?.full_name === repo &&
		(head.ref === branch || (state === "open" && head.ref.startsWith(prefix))));
}

// Only the final job has write permission. Never install dependencies or run candidate code here.
async function propose() {
	const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_REF, GITHUB_EVENT_NAME,
		GITHUB_RUN_ID, SDK_BASE: base, SDK_VERSION: version } = process.env;
	if (GITHUB_EVENT_NAME !== "schedule" || !base || GITHUB_REF !== `refs/heads/${base}` ||
		!GITHUB_TOKEN || !repo || !sha || !version) throw new Error("Expected a scheduled default-branch update");
	const lock = verifiedSdkLock();
	const manifest = sdkManifest(readFileSync("package.json", "utf8"), version);
	const branch = prefix + version;
	const title = `Update OMP development SDK to ${version}`;
	async function api<T>(path: string, data?: object): Promise<T> {
		const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
			method: data ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30000),
			headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": "omp-statusline-studio" },
			body: data ? JSON.stringify(data) : undefined,
		});
		if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`);
		return await response.json() as T;
	}
	const owner = repo.split("/")[0];
	const prior = await api<Pull[]>(`pulls?state=all&head=${encodeURIComponent(`${owner}:${branch}`)}`);
	if (duplicateUpdate(prior, repo, branch)) return console.log(`Already proposed ${version}`);
	for (let page = 1; ; page++) {
		const pulls = await api<Pull[]>(`pulls?state=open&per_page=100&page=${page}`);
		if (duplicateUpdate(pulls, repo, branch)) return console.log("An SDK proposal is already open");
		if (pulls.length < 100) break;
	}
	type GitObject = { sha: string };
	type Commit = GitObject & { tree: GitObject; parents: GitObject[] };
	const head = await api<Commit>(`git/commits/${sha}`);
	const live = await api<{ object: GitObject }>(`git/ref/heads/${encodeURIComponent(base)}`);
	if (live.object.sha !== sha) return console.log("Default branch changed; skipping stale proposal");
	const tree = await api<GitObject>("git/trees", { base_tree: head.tree.sha, tree: [
		{ path: "package.json", mode: "100644", type: "blob", content: manifest },
		{ path: "bun.lock", mode: "100644", type: "blob", content: lock.toString() },
	] });
	const ref = `refs/heads/${branch}`;
	const existing = (await api<{ ref: string; object: GitObject }[]>(`git/matching-refs/heads/${branch}`)).find(item => item.ref === ref);
	if (existing) {
		// A previous run may have created the branch but failed to open the PR. Never overwrite it.
		const commit = await api<Commit>(`git/commits/${existing.object.sha}`);
		if (commit.tree.sha !== tree.sha || commit.parents.length !== 1 || commit.parents[0].sha !== sha) throw new Error(`Inspect conflicting branch ${branch}`);
	} else {
		const commit = await api<GitObject>("git/commits", { message: title, tree: tree.sha, parents: [sha] });
		await api("git/refs", { ref, sha: commit.sha });
	}
	const pr = await api<{ html_url: string }>("pulls", {
		title, head: branch, base, draft: true,
		body: `Development SDK and lockfile only. No change to peer support, compatibility checkpoint or release.\n\n[Compatibility matrix and frozen SDK checks](https://github.com/${repo}/actions/runs/${GITHUB_RUN_ID}) on ${sha}. Review the lockfile and test in a terminal before merging.`,
	});
	console.log(pr.html_url);
}

if (import.meta.main) await propose();
