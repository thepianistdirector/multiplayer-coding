# R16 client-approval documentation addendum

APPROVED: `/tmp/tanduna-r16-client-approval-docs.patch`, two narrow documentation edits against primary752f594/release59f84eb.

The guide now includes the implemented task-plan and claim/release operations while retaining the passing-review/exact-option approval prerequisites. It distinguishes a client-blocked confirmation from a successful server write and gives a clear session-expiry recovery step.

The agent setup brief asks the agent to explain a prompt for an already agreed concrete operation and have the user confirm it in their client, preserving existing permission preferences. It does not recommend blanket approval, alter configuration, imply a prompt itself grants Tanduna permissions, or claim the client/server write succeeded. No per-tool bypass/configuration recipe is introduced.

This wording is consistent with the reported save_draft client-side stop before HTTP and the later narrow local-fixture confirmation. It does not claim the still-running complete MCP workflow passed. No settings, source payload, provider route or execution behavior changes are in the patch.

Read-only source review only; no tests/provider calls/settings changes. Root will freeze and repackage the exact new commit using the same225-path manifest/five configuration transforms/materializer, then verify build and outstanding runtime results. Existing R16 artifact approval applies to its previously reviewed source; this addendum approves only the stated two-file wording delta.
