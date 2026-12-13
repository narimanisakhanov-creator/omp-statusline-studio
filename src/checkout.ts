import { basename } from "node:path";
import type { StatusFacts } from "@oh-my-pi/pi-coding-agent/ui/status/facts";
import { resolveActiveRepoContext } from "@oh-my-pi/pi-coding-agent/utils/active-repo-context";
import * as vcs from "@oh-my-pi/pi-natives/vcs";

export async function checkout(
	cwd: string,
	discoverChildren: boolean,
): Promise<Pick<StatusFacts, "git" | "worktree" | "activeRepoRoot">> {
	const active = discoverChildren ? await resolveActiveRepoContext(cwd) : null;
	const root = active?.repoRoot ?? cwd;
	const repository = vcs.repoForDisplay(root) ?? vcs.repo(root);
	if (!repository) return { git: { branch: null, status: null, pr: null } };

	const git = repository.asGit();
	let branch: string | null;
	if (git) {
		const head = git.headSync();
		branch = head.kind === "ref" ? (head.branch ?? head.refName ?? "HEAD") : "detached";
	} else {
		branch = (await repository.label()) ?? null;
	}

	const linked = git?.linkedWorktree();
	const projectName = linked && basename(linked.primaryRoot).replace(/\.git$/, "");
	let status = null;
	try {
		status = await repository.statusSummary();
	} catch {
		// An unreadable working tree does not invalidate the branch or imply a clean checkout.
	}
	return {
		git: { branch, status, pr: null },
		...(linked && projectName ? { worktree: { projectName, worktreeName: basename(linked.root) } } : {}),
		...(active ? { activeRepoRoot: active.relativeRepoRoot } : {}),
	};
}
