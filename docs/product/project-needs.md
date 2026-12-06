# Structured project needs — T012/T013

Projects can retain contributor needs with a kind, summary, skill labels, status and an existing same-project destination. The scoped Needs page provides authoring and status history, while Explore and project presentation use saved, visibility-checked needs.

Kinds are DEVELOPMENT, DESIGN, DOCUMENTATION, TESTING and OTHER. Status is OPEN, FILLED or CLOSED. Editors use the existing `project.configure` capability: project OWNER/ADMIN or organization ORG_OWNER/ORG_ADMIN, subject to existing project/content access. MAINTAINER and platform-admin status alone do not grant authoring. No voting, money, claim, runner or release operation is attached to a need.

Destinations are PROJECT, TASK, PROPOSAL or CHANNEL. IDs must belong to the same project. Canonical URLs use the current project slug and existing routes. Publishing or updating an OPEN need on a PUBLIC project requires an anonymously readable target, including actual task/proposal publication state. A later target change is rechecked on every read. Public opportunities omit hidden or deleted targets; authorized editor management can retain the record with an unavailable destination and null URL. Closing/filling remains possible when the target disappears; reopening requires a usable target.

## AppContract

- `publishProjectNeed(actorId, slug, { requestKey, content })` returns `{ need, created }`.
- `updateProjectNeed(actorId, slug, needId, { expectedRevision, content })` replaces content.
- `setProjectNeedStatus(actorId, slug, needId, { expectedRevision, status })` changes status.
- `getProjectNeed(slug, needId, viewerId)` reads one currently visible record.
- `findCreatedProjectNeed(actorId, slug, requestKey)` returns the current same-creator need or null under current editor authorization; it performs no write.
- `listProjectNeeds(slug, viewerId, query?)` defaults to OPEN; status ALL supports retained editor records.
- `listPublicProjectNeeds(query?)` has no privileged viewer context and returns only OPEN, anonymously visible needs on PUBLIC projects. PRIVATE and UNLISTED projects are omitted.
- `getPublicProjectNeedSummaries({ projectIds, kind?, skill? })` returns a complete matching open-need count and at most three safe samples for each currently PUBLIC candidate project, including zero matches. Nonpublic and missing projects are omitted. Kind and skill must match the same need. Counts and samples apply destination visibility before aggregation.

List pages default to 25 records and allow 1–100. Results are newest creation first, then ID descending; `nextCursor` supports complete traversal. Candidate project ID filters and summaries accept at most 100 IDs. A partial list page does not prove a project has no needs: use the summary query for a bounded discovery candidate set, or follow all cursors for a complete list.

## Text and recovery rules

Summary accepts 1–500 Unicode codepoints and rejects all-whitespace text. Up to 12 skill labels accept 1–60 codepoints each; display text/order is preserved and duplicate normalized keys retain the first label. Skill keys trim ASCII whitespace at the edges and fold ASCII A–Z only. Unicode case and accents otherwise remain exact. NUL, unpaired surrogates, unknown fields and unsupported destinations are rejected. Request keys contain 8–200 ASCII identifier characters, starting with a letter or digit; dots, underscores, colons and hyphens are allowed afterward.

Creation identity is project + creator actor + request key. A matching original normalized payload returns the same ID and its current authoritative record even after edits. A changed initial payload conflicts. Creation-recovery fields are private persistence data, never public DTO fields.

Content and status edits use revision comparison. An actual change advances the revision once; a no-op at the expected revision preserves timestamps. An immediate lost-response retry may return success when the current revision is exactly expected + 1 and the requested portion matches. An intervening revision conflicts and requires readback. Closed/filled records retain their ID, original creation time, current state, last-update time and destination identity. There is no delete API or full revision ledger.

## Persistence boundary

The standard file-backed app stages a snapshot, writes a temporary file, then validates current editor authority, target, revision and the entire observed database state immediately before synchronous final rename and memory commit. Failed validation or rename leaves the prior durable record and removes the temporary file. An unrelated observed change during I/O causes a conflict instead of overwriting it; queued ordinary persistence can then save that newer state. Existing callers that omit the optional precommit callback retain their previous persistence behavior.

This file mode is a single-process fixture. It does not provide cross-process locking or detect another independently loaded app overwriting the file; Postgres is the intended product authority. Custom persistence hooks must honor the optional validation callback before durable replacement when used with needs.

Postgres uses migration 0058, FORCE RLS, restricted column reads and guarded writes. Project and actor membership locks precede need mutation; direct function calls independently validate input and target scope. Anonymous aggregation uses one bounded candidate query, not an editor's read context or per-result AppContract calls. This feature creates no notification, provider or realtime side effect.


## Web consumer

`/p/[projectSlug]/needs` is readable through the existing project access boundary. Anonymous readers see OPEN needs. Editors can publish, edit, fill, close, reopen and browse retained status history. Lists contain 25 records per page; `?edit=<needId>` reads the exact record independently of that page. Selecting Edit refreshes that exact saved record. A pristine editor loads it; dirty entries remain available beside an explicit saved comparison.

Kind, summary, one-skill-per-line entries and a same-project destination link use native labeled controls. Empty destination means the project. Absolute links must match the configured application origin; accepted task/proposal/channel paths become typed IDs and are checked again by the backend. Unpublished public targets are rejected without clearing entries. A scoped private task can be selected by its exact link even when absent from the first task page.

The editor binds its original actor and project. A creation freezes a request key and the submitted fields; edits and status changes freeze the expected revision. Check is read-only, and Retry resends that frozen attempt. Later typing remains unchanged. A definitively invalid retry releases the unsaved attempt; an uncertain creation retains its identity. Saved comparison offers explicit revision adoption or replacement of entries. No local success is shown until the authoritative saved record is read back. A newer list revision takes precedence over an older row response.

Inputs remain editable before hydration, but native submission stays disabled until its client handler is ready, preventing draft fields from entering a GET URL. Drafts remain in the mounted editor across list refresh and pagination. This does not promise persistence across a full reload or leaving the page.

Explore accepts `needs=1`, `needKind` and free-text `skill`, preserving compatible search, project-kind and category filters. Kind and skill must match the same need. All candidate IDs are queried in batches of at most 100 before featured project selection. Counts refer to unique matching projects; each need count comes from the complete backend aggregate, separately from its bounded sample. Private/unlisted needs do not enter public need filtering. A failed summary read is displayed as unavailable with retry, not as zero matches. Public campaign sections use the anonymous projection even for a signed-in editor; private presentations use the viewer-scoped projection.
