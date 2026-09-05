# Independent QA round2 docs correction review

APPROVE the frozen nine-path `/tmp/tanduna-qa2-docs.patch` against primary `17c6f5565c2df44345fba7f41830d0351f7283a6`. No actionable blocking finding in this bounded correction. Review used isolated `/tmp/tanduna-qa2-docs-review-source`; subject source was not amended. Primary's subsequent changes were not reviewed as this subject.

## Source assessment

- GuideMcpSetup derives all groups/names and count from canonical TANDUNA_MCP_TOOLS. Exactly21 rendered tools, including claim/release and all four task_plans operations. Descriptions remain actual titles; no invented provider success or whole-platform exposure.
- Future creator table removes Free/One/$0 and shares the two remaining future quotes with Markdown and search. Explicit beta grandfathering and inactive billing remain visible. No billing or entitlement behavior changed.
- Docs search includes prepared-project names/repositories/license, creator quote fields and glossary definitions. Glossary hits are rendered and included in result counts. Existing MCP/schema indexing remains.
- Onboarding now identifies Codex and Claude Code plus email/password and local GitHub helper paths, with explicit client verification. It does not claim an actual successful production login.
- Guide, Markdown and copied setup brief describe the helper's Claude-only MCP session and recovery by normal client restart, without claiming permanent configuration changes. Existing direct-OAuth limitation and loopback troubleshooting remain.
- Work-with-your-agent guide adds the existing setup-copy component. Its existing confirmed-copy and fallback behavior is preserved; no helper/auth transport or provider configuration changed.

## Independently reproduced checks

- Offline locked dependency installation: PASS; no downloads/new versions. Install used existing approved lockfile.
- `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'`: **8 PASS**, at23:20:21 UTC. Tests verify canonical inventory parity, supplementary/glossary search, beta quote/Markdown consistency, onboarding names, and Claude session disclosure alongside existing docs cases.
- `PERSISTENCE_MODE=file DATA_DIR=/tmp/tanduna-qa2-docs-review-data TANDUNA_TASK_REVIEW_MODE=disabled pnpm --filter @multiplayer/web build`: PASS, including Next compilation/type validation. Log: `/tmp/tanduna-qa2-docs-review-build.log`.
- `git diff --check`: PASS. Applied diff:9 files,106 insertions,51 deletions.
- Actual local production build at `http://127.0.0.1:3350`, isolated file data, anonymous browser: `/docs`, `/guide/connect-through-mcp`, `/guide/start-a-project`, `/guide/work-with-your-agent` at1440/390/320: **12 HTTP200 visits, no document overflow, errors[]**.
- At each width, keyboard native-GET docs searches for Commonwild, `$25`, and `paired program` returned the expected guide or Runner definition. The setup guide rendered21 exact names.
- At each width, Enter activated Copy setup; injected browser clipboard rejection exposed the manual brief, focused/select-all content remained correct, and subsequent injected successful clipboard write showed confirmed success and removed fallback. This verifies the actual rendered recovery branch; OS clipboard permission behavior was simulated explicitly.
- Visually inspected mobile MCP inventory, long task-plan names, creator quote, glossary result and copy fallback, plus desktop guide layout. Content remained readable inside viewport.

Evidence: `/tmp/tanduna-qa2-docs-review-evidence/browser-report.json`, reproducible `browser.cjs`, `detail.cjs`, and screenshots in that directory. Representative images: `320-creator-quote.png`, `320-task-plan-inventory.png`, `320-fallback.png`, `390-glossary.png`.

## Limits

No production mutation, authentication/login, external consent, actual client/helper execution, provider call, backend/security suite or primary source edit. Onboarding correction has focused static-render evidence, not a newly completed authenticated browser journey. The local clean docs checks do **not** resolve root's separate intermittent live R16 React418 failure; preserve its failed zero-error gate until cause and matching fix evidence exist. This approval is for this frozen docs patch, not platform completion or production delivery.
