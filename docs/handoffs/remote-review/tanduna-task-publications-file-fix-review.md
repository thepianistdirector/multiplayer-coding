# Independent task-publication file fix review

Frozen full subjects: refreshed `/tmp/tanduna-task-publications.patch`, `/tmp/tanduna-task-publications-shared-wiring.patch`, required `/tmp/tanduna-task-publication-file-composition.patch`, approved adapter plus prompt correction. Incremental change inspected in `/tmp/tanduna-task-publications-file-fix.patch`. Isolated assembled checkout `/tmp/tanduna-publication-file-fixed-review`, baselinee223883. Compared the core modules, app wrapper, composition, PG module/tests and file tests byte-for-byte with stable `/tmp/tanduna-task-publications-file-check`; all matched. No subject edits, provider/production/database actions, broad suites or delegation.

**APPROVED. Prior backend review findings resolved.** Root's final integrated PG/browser/build and actual provider evidence remain separate gates.

The terminal review is now written as a detached database snapshot while the live publication stays RUNNING/SUBMITTED. Publication gates therefore continue to reject voting/approval until the writer succeeds. After successful persistence, a synchronous commit promotes the reviewed record. A failed terminal write leaves live state unchanged instead of trying to roll back a state already exposed to other requests.

Publication persistence phases serialize per app; the external provider request runs outside that queue. File writes share a queue keyed by the resolved file path. The file writer commits the live phase while still inside that file queue, so an ordinary queued save captures state after that promotion. The new internal registration in createFileBackedApp attaches the writer for both loaded and newly seeded files; ordinary AppContract.reviewTaskPublication no longer silently skips durable phase writes. Existing persistence field transformations remain semantically unchanged.

The positive lifecycle test now calls app.submit/review/decide with the exact option key and exercises repeat approval through the wrapper. PG summary projections conditionally include publication metadata, resolving exactOptionalPropertyTypes failures without widening the public summary type.

Independent Node22.23.2 results:

- `pnpm --filter @multiplayer/server exec vitest run tests/task-publications.test.ts -t 'ordinary task publication lifecycle|ordinary review reproduction'` — **16 PASS**.
- Included exact former race regression: terminal staged PASSED write is forced to fail; live review remains RUNNING, ordinary wrapper openVote/decide reject, member task and linked-poll lists remain empty both during and after failure.
- Included real file factory round trip through ordinary wrapper, persisted review/attempt/request equality, and exact option approval.
- `pnpm --filter @multiplayer/server exec tsc --noEmit` — **PASS**.
- `git diff --check` — **PASS**.

The11 PG cases were not rerun by this leaf because its inherited sandbox denies local sockets; no permission request or provider call was made. Their frozen module/test source matches the supplied integrated subject and the fix has no PG lifecycle logic change beyond the corrected summary projections. Author reports11 PG passes; root should reproduce them on its disposable PG before release. No live provider review or collaborator-ready publication service is established by these fixtures.
