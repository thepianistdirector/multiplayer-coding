# Independent setup/docs and ordinary QA review

Subject: frozen commit 4865bff40efe34dfbd4719c5183b2ce6ff0ab61b, isolated read-only clone `/tmp/tanduna-setup-qa-review`. Reviewed root-owned AgentSetupButton, setup brief, DocsBrowser, docs-reference, GuideMcpSetup and MCP GuideContent, landing button, the seven-path `/tmp/tanduna-qa-polish.patch`, and adjacent mobile focus/target styling. Excluded my authored publication UI from this review.

Disposition: FIX one ordinary display issue before approval.

## P2: Manual-copy recovery text is effectively unreadable

`apps/web/components/tanduna/AgentSetupButton.tsx:29` adds a bare textarea with border/padding but no theme background/color. When clipboard write rejects, the fallback inherits `rgb(247, 248, 248)` text and the browser gives it `rgb(255, 255, 255)` background. This is reproducible at local `/docs`, and the shared component also appears on landing and MCP guide. The user can mechanically select/copy, but cannot read the recovery payload normally. Use the existing `td-input` theme styling or explicit themed background/foreground, preserving select-on-focus and read-only behavior.

Evidence: `/tmp/tanduna-setup-qa-review-evidence/fallback-field-unselected.png`, `fallback-contrast.json`, reproduction `fallback-contrast.cjs`.

## Other bounded results

- `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts tests/qa-ordinary-polish.test.ts`: 12/12 PASS (4 docs, 8 QA).
- Local 3215 browser tested exact copied payload, clipboard-denied manual recovery, keyboard textarea selection, landing/docs/guide at 1440/390/320, guide horizontal focus visibility, Explore placeholder and signed-out destination. Nine copy/layout scenarios passed; page/console errors empty and no document overflow. These structural checks did not catch the visual contrast defect; screenshots did.
- Setup commands match shipped helper flags for Codex/Claude and optional GitHub. Text asks the user to verify the connected server and make a read-only tool call, rather than claiming completed production login. It keeps direct Codex MCP OAuth distinct from helper identity sign-in, and preserves same-computer/expiry/configuration limits.
- QA source retains current repository choice only while present/unexpired, filters archived inbox entries before counts/preview limits, uses accurate Explore search/estimate labels, preserves sign-up email for the explained retry, and makes the public brand return to landing.

No source edits, provider calls, production requests, logins, account writes, migrations, deployments or credentials in this review. Browser clipboard behavior was locally mocked for deterministic success/denial; this is not provider or deployed-login proof.

## Narrow correction review: bd52f0e0c4d8696b83eb82689aa7a6122054a209

APPROVE the correction; the P2 copy-fallback finding is closed. The added td-input class gives explicit theme colors. Actual packed local runtime 3216 at 1440/390/320 renders text rgb(247,248,248) on rgb(22,23,25); small screens use 16px text. Manual selection remains keyboard reachable, select-on-focus works, and there is no document overflow. Final 320px textarea screenshot visually inspected. Evidence: `fallback-fixed-report.json`, `fallback-fixed-320.png` and reproduction `fallback-fixed.cjs` under `/tmp/tanduna-setup-qa-review-evidence`.

Reviewed only the new delivery-default and create-form copy delta in addition to the copy fix. TaskCreateForm correctly says draft pending review and poll approval. The server-only presentation helper chooses remote_codex for an unset override on VERCEL_ENV=production, allows explicit disabled, and leaves preview disabled with the default adapter. It does not change the saved review/pass predicate. Exact new production-default test PASS (1 matched, 12 out-of-scope tests skipped). No other docs/setup blocker found. This approves source/UI corrections, not actual provider/production helper login or scheduled-review activation.
