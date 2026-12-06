# Full 284-task contract rehearsal

**AUTOMATED PASS — local synthetic rehearsal, independently reproduced by root.** This does not apply live task changes or approve/submit/publish a plan.

Root captured the exact existing14 public projects and356task identities,14repository bindings,5frozen publications,15proposals/drafts,30options and owner membership records. Each project was read atomically; the14queries are not one global snapshot. Captures exclude user profiles, credentials, private projects, member rosters, vote identities and execution secrets. Structural validation rejects missing/duplicate task IDs, missing historical requests/wave IDs, nonzero vote snapshots and execution history. All actual captured claims/execution counts were empty and the authority was one personal owner.

The loader uses explicit captured columns, synthetic unusable local profiles with the captured opaque IDs and synthetic presentation text. It refuses nonempty targets and database/environment overrides. Migrations, constraints, guards and RLS remain enabled. Seeded projections match the captured records. A closed synthetic HTTP map exercises the actual anonymous observer parser; it never delegates to network or attaches credentials.

The source is frozen909b4abe813f9bcbe4080e589b661657d0ef7c4c plus the six unchanged root-reviewed one-off operator files. Later history/CI/release-tool changes do not alter the application bytes. Root reviewed all four fixture/driver files before the first seed. Two fixture-only failures were corrected without changing the operator: the mock now expects the actual observer's `redirect:manual`, and the address guard uses `host(inet_server_addr())` instead of an inet text value containing `/32`. Original failures and exact two-line delta are retained.

The independent run used `127.0.0.1:55439/tanduna_full_contract_rehearsal_050344`. Root then created a separate fresh `tanduna_full_contract_root_050344`, copied the reviewed input/driver files, changed only the exact local database binding/report label, and reproduced migration, seed, nine fixture tests and the complete operator application. No successful first-run state was reused in the second database.

Both runs assert and pass:

- 356existing tasks become520:120new-ten drafts retain their IDs and receive the reviewed contracts;164original replacement drafts receive new IDs.
- All236existing original/history task rows remain unchanged, including72earlier/legacy records.
- Four new proposals, zero new publications, with every existing publication/request/review and other protected history unchanged.
- All284normal API readbacks match approved fields, primary/fallback models and effort, scope, repository/base, skill and verification requirements.
- Original42waves/329edges and new-ten60waves/249edges match; actual saved wave IDs are checked.
- A missing synthetic source observation stops application. Resume succeeds through the normal API.
- Repeating serialized completed states creates no records or changes to the compared task/proposal/option/publication/draft/entry/revision tables.

Each full application makes56synthetic requests across43exactURLs. Its284structured completeness results are preserved in the report. Synthetic availability does not accept future implementation, harnesses, runtime branches or prerequisite work. Renewal Engine W6-T1 still requires the volunteer maintainer's actual external repository/base/files; that authored constraint remains unchanged. Earlier real public-source downloads are separate evidence, and actual production writes will require fresh live observations and current revisions.

Evidence: `/tmp/tanduna-full-contract-rehearsal-050344/HANDOFF.md`, `final-proposal-delta.patch`, `source-comparison.json`, and `/tmp/tanduna-full-contract-root-050344/{root-reproduction-binding.json,proposal-tests.log,migrate.log,seed.log,rehearsal.log,rehearsal-report.json,states/}`. Both databases are now populated; neither may be reset or reused as a supposedly fresh fixture.

Exact root invocation uses Node22 with the reviewed workspace's tsx loader and an empty environment except the executable path. From the root reproduction directory, run `node --import ./workspace/node_modules/.pnpm/tsx@4.23.12/node_modules/tsx/dist/loader.mjs` with `--test ./fixture-proposal.test.mjs`, then `./load-fixture.mjs --migrate`, `./load-fixture.mjs --seed`, and `./rehearse.mjs --apply` in order on a newly bound empty local database. The complete commands and copy list remain in the independent handoff.

Production host wiring, migrations/release, fresh authorization/revision/source reads, actual operator writes, genuine scheduled reviews, polls and publication remain separate acceptance steps. No synthetic state or generated local ID can be reused for the production target.
