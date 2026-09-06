# Independent startup notice delta review

Subject: /tmp/tanduna-codex-review-startup-notice.patch applied to existing isolated /tmp/tanduna-codex-worker-independent. Read-only subject review; no provider or production request.

APPROVED. The exception matches one exact known disabled-code-mode notice, with exact event/item fields, only after thread.started and before turn.started, at most once. Streaming process guard and final JSONL validation both constrain it. Retaining the literal notice in startupNotices preserves the observation in evidence. Different messages, extra fields, duplicate notices, pre-thread notices, mid-turn notices and top-level errors remain invalid. Existing non-text/tool events, missing terminal output, mismatched snapshot data and nonzero exit remain failures.

Removed feature names are legacy alias entries; canonical hooks/apps/multi_agent/image_generation/memories flags remain disabled. New suppress_unstable_features_warning=true key exists as boolean in the supplied pinned0.153.4 config schema. No broadened generic error suppression was introduced.

Independent exact check:
`pnpm --filter @multiplayer/server exec vitest run tests/task-publication-codex.test.ts -t 'ordinary Codex task publication review'`:37PASS.
`pnpm --filter @multiplayer/server typecheck`:PASS.

Root separately reports actual benign PASSED thread01a07372-f9b1-79f0-a328-5a4a06cd243c and malicious-text CHANGES_REQUESTED thread01a07373-2cc5-7911-b92f-82f25fa57789, requested AstraHigh / observedModel null. Those are root runtime observations; this review did not independently invoke or inspect the authenticated provider transcript. Persisted actual review behavior and schedule activation remain root work.
