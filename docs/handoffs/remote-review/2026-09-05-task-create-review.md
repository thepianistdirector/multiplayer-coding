# NEW4 ordinary source review

Verdict: **APPROVE with the root's inspected recovery-link correction**. Frozen four-file source `/home/codex/tanduna-work/task-create` plus exactly one verified difference in primary `TaskCreateForm.tsx`: uncertain-state Check task list opens another tab and says so. The uncorrected frozen form had a blocking recovery defect: following its same-tab link discarded the controlled draft. Root's corrected anchor resolves that source finding.

Files: `apps/web/app/p/[projectSlug]/tasks/new/page.tsx`, `apps/web/components/tanduna/TaskCreateForm.tsx`, `apps/web/lib/task-create-form.ts`, `apps/web/tests/task-create-form.test.ts`.

- Required criteria are validated, split by line, trimmed and saved to TaskRevisionFields.acceptanceCriteria. Optional scope and command fields remain empty when omitted; repository/base remain unconfigured. Work-instruction Markdown is retained.
- Existing createTask behavior returns READY in both file and Postgres source. The form explicitly says Saved as Ready and that creation does not start an agent. No draft/backlog behavior is invented.
- Invalid and rejected input stays on page. Controlled values live outside the response-keyed form. The existing transport guard preserves framework redirects and reports an unknown saved outcome on ordinary failures; the corrected check-list link preserves the current tab for retry.
- Creation follows existing proposal/new conventions: actor and scoped project, validation, AppContract createTask, saveApp, list/workspace revalidation, then detail redirect. No success is displayed before persistence returns.

Reproduced **AUTOMATED PASS**: 5 focused tests in `/tmp/tanduna-new4-review`, copied test and helper inputs from frozen clone, existing dependency source read-only. Command: `node /home/codex/tanduna-work/task-create/apps/web/node_modules/vitest/vitest.mjs run --config /tmp/tanduna-new4-review/vitest.config.ts`. Run 2026-09-05 17:53 UTC. Initial runner startup could not create a Vite temp folder through a node_modules directory symlink; rerun with local node_modules directory and per-dependency symlinks confined all cache writes to /tmp and passed.

Scope limits: test uses file-backed app for criteria save/read/brief persistence. No browser proof here; root must verify controlled draft/focus after validation and response loss, another-tab recovery, successful create/detail/public/brief and mobile layouts on integrated candidate. No auth/security/RLS review, Postgres matrix, broad suites, source edits, provider activity or external writes. Root's upcoming task-list CTA is outside this four-file verdict.
