# Git workflow and parallel development

Use the existing owner-controlled repository, [thepianistdirector/multiplayer-coding](https://github.com/thepianistdirector/multiplayer-coding), over your own authorized GitHub access:

```text
git@github.com:thepianistdirector/multiplayer-coding.git
```

Keep this source repository private. GitHub holds code, branch history and PR review. [.planning/STATE.md](../../.planning/STATE.md) remains the current integration/deployment status; this guide defines the working method rather than a second roadmap.

## Dated bootstrap note — 2026-09-06

The intended normal base is an **updated `main`**, followed by feature branches and reviewed PRs back to `main`. At this documentation handoff, the remote default still names `codex/tanduna-remote-20260905`, and remote `main` still points to R23 `9a9e491`. The preserved reviewed feature branch is `codex/tanduna-r25-repository-first`; the owner reports its later preservation checkpoint as `bac629c45af806fc744db6f743778ea10b51230a` (including the cover follow-up after `9517bc2`). The PR/main/default transition is pending; this text does not assert a merge or settings change.

Before starting new work, read the latest state and inspect remote refs. Do not treat an old default branch or R23 `main` as the latest integrated product merely because Git checked it out. Until the transition is confirmed, coordinate the exact preserved feature baseline with the current integrator and branch from that confirmed commit in your own fresh clone. Once updated `main` is confirmed, use the normal steps below. This is a temporary migration note, not a permanent policy to develop on the old branch.

## Start a task in your own clone

After the updated `main` baseline is confirmed:

```sh
git clone --branch main git@github.com:thepianistdirector/multiplayer-coding.git tanduna-my-task
cd tanduna-my-task
git status --short
git ls-remote --symref origin HEAD
git fetch origin
git log -1 --oneline origin/main
git switch -c codex/describe-change origin/main
```

Choose a descriptive branch such as `codex/fix-project-image-recovery` or `codex/improve-task-brief`. Give every active person/agent task a separate clone, branch, local fixture directory, port and disposable test database. A Git worktree is possible when deliberately managed, but no two writers should share one moving checkout. Review a frozen commit or snapshot.

Use [local development](local-development.md) to install the pinned dependencies and start the fixture. Tell a new agent the exact checkout/branch, bounded objective, owned/protected paths, relevant tests and current authorization. Do not let a new task infer that another task's unfinished files are disposable.

## Make small, reviewable commits

Inspect your work before staging:

```sh
git status --short
git diff --stat
git diff --check
git diff
```

Stage only the files or hunks you reviewed. For example, `git add -p` lets you review each tracked-file hunk; add intended new files explicitly by path. Inspect the staged diff, then commit and push your feature branch:

```sh
git diff --cached
git commit -m "Explain the concrete behavior change"
git push -u origin codex/describe-change
```

Replace the example branch/message with your actual task. A small commit should preserve a coherent change and its evidence; do not split coupled schema/runtime changes merely to reduce line count. Keep secrets, local `.env` files, `.data`, build output and provider link metadata out of commits.

Normal work does not push directly to `main`. A push preserves source; it is not PR approval, task acceptance or a deployment.

## Open and review a PR to main

Use GitHub's **Compare & pull request** flow and explicitly choose `main` as the base and your feature branch as the head. The default branch may still differ during bootstrap. GitHub explains [branches](https://docs.github.com/en/pull-requests/reference/branches) and [creating a PR](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/creating-a-pull-request).

If your own GitHub CLI is already installed and authenticated, write the exact PR description to a local Markdown file and use:

```sh
gh pr create --base main --head codex/describe-change \
  --title "Explain the concrete behavior change" --body-file /tmp/tanduna-pr.md
```

The description should cover the problem, resulting behavior, meaningful checks with results, remaining limitations, and any migration/deployment implications. Show failed and unrun checks honestly. Include UI/runtime evidence where behavior is user-visible. Use the existing review process and the authorized maintainer’s merge decision, including an agent acting within explicit maintainer authority; neither a green local test nor an agent's report is automatic approval.

Do not change branch protection, repository visibility, GitHub settings or CI as an incidental fix for a blocked PR. Report the actual missing access or check. Ordinary Git access and PR API access may differ; do not put a token in source or a handoff to bridge that gap.

## Bring main into a feature branch

Do this only in your own checkout, with a clean working tree and no other writer. First preserve your intended work in a reviewed local commit, or leave the task untouched and coordinate if the edits belong to someone else.

```sh
git status --short
git fetch origin
git switch codex/describe-change
git merge origin/main
```

Resolve conflicts by reading both changes and preserving their intended behavior. Inspect `git status`, edit the conflicted files, stage only the resolved paths, then complete the merge with `git commit`. Rerun the affected tests and push the feature branch normally. If you must abandon a merge that you started from a clean owned checkout, `git merge --abort` returns to its pre-merge state; do not use it against somebody else's active operation.

Do not reset, clean, restore, stash, rebase or force-push another task's work. Do not use “take ours/theirs everywhere” to make conflicts disappear. If the ownership or intended behavior is unclear, retain the conflict evidence and ask the relevant owner before changing it.

## After merge and between tasks

Confirm the merged commit on GitHub and fetch it. Start the next task in a fresh clone/branch from updated `origin/main`. A retained old checkout may contain another task's uncommitted work; it does not become safe to overwrite because the PR merged.

Hand off the branch, exact commit and PR URL; remaining local edits; tests and runtime results; unresolved concerns; schema/deployment needs; and the next bounded action. Link the current state rather than copying an old checklist into a new roadmap.

Git integration is currently disconnected from the Vercel project. **A `main` merge does not deploy `tanduna.com`.** Use the separately authorized [exact-commit deployment and rollback workflow](deployment.md). Keep code preservation, review/merge and release evidence distinct.
