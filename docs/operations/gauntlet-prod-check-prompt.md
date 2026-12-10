# Production Gauntlet check

**Proven on 2026-12-09**, on a test project connected to `thepianistdirector/tanduna-gauntlet-prod-check`:

- [PR #1](https://github.com/thepianistdirector/tanduna-gauntlet-prod-check/pull/1) changes only `src/parser.js`: the "Tanduna Gauntlet" check **passed** (quest link, claim, fence, size 5 of 300 lines, CI).
- [PR #2](https://github.com/thepianistdirector/tanduna-gauntlet-prod-check/pull/2) changes `docs/notes.md`: **bounced** on Fence only; closed without merging.

The test project was deleted from tanduna.com afterwards at the owner's request.

## Repeat it

1. Give the Tanduna GitHub App access to the test repository only, and create a public project connected to it.
2. Publish a quest of size S whose allowed path is `src/parser.js`. Claim it with the GitHub account that will open the pull requests.
3. Open a pull request that changes only that file, from the branch the quest page names. The check passes.
4. Open a second one that changes `docs/notes.md`, with a `Quest: <quest link>` line in its description. It bounces on Fence. Close it.
