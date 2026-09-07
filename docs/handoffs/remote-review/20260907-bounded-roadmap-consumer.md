# Bounded published-roadmap reader

IMPLEMENTED and locally RUNTIME VERIFIED. Not deployed; full T008 acceptance remains incomplete. This slice makes the existing published-plan reader bounded while preserving immutable task and review content. It does not establish an initiative lifecycle, task implementation completion, hosted authentication or agent execution.

## Source and behavior

Backend5c100c86a9072cafe24740603fdaa9107ef9a595 adds closed frozen review/display/reference fields to the existing published task-page contract. PostgreSQL fetches the selected page and its required frozen references; it does not reconstruct a full publication or read current task titles. Default50/max100 and scoped authorization/cursors remain authoritative; no migration or grant change.

Actual first-party Claude Fable5.1 Medium session1b667738-f676-4044-909d-051a2ce7822f authored the web consumer. Source4f6bcdae6313b92ea2786073db811c179801a402 plus dedfd7c uses ten publication headers and independent fifty-task pages. Small plans preserve their complete view. Large plans retain every task, absolute ordinal, review finding/limitation and off-page frozen reference through independent Next/First links. Unknown cursor keys are ignored; malformed/duplicated task cursors reset; no full-getter fallback exists. The native fragment keeps focus and scroll on the selected plan, below the64px sticky header. Five rem computes to70px at the current root font. No client cache, extra status sentence or schema was introduced.

The branch subsequently integrates PR17's separately reviewed performance sourceb8c6a19. The combined source passes742web tests,18workspace typecheck/lint tasks and production build; no remote or production acceptance follows from those local results.

## Evidence and retained failures

- Root backend focused9file/10PG18 tests pass, including200/1000-task plans. Independent backend review agrees on the exact four paths.
- Native synthetic PG18 fixture has12public/private publications,1227tasks and34paged responses. Root reproduced frozen-versus-current fields and native application-role reads. Fixture actors and their tokens stay local; no hosted identity is inferred.
- Web candidate before PR17 integration:728tests, workspace types/lint and production build pass. Independent source review compares original V1/V2/V3 content and no-slug handling. Initial mock argument/default failures and a concurrent localMCP port collision remain in logs; corrected fixtures and isolated reruns preserve assertions.
- Full traversal covers all four200-task pages and all twenty1000-task pages, independent sibling cursors,10+1headers, private404 and JavaScript-disabled navigation. Original browser review found a real navigation-context bug, then root found sticky-header heading occlusion. Both were corrected through the same author; original failing artifacts remain.
- Final independent review and root reproduction each pass nine1440/390/320 keyboard/mouse/no-JS contexts, eighteen Next/First actions. Focus is the selected ARTICLE, sibling cursor remains unchanged and heading clears the header. Root visually inspected320px.
- Final independent and root held-native-Flight checks pass all three widths. The initial driver timed summary availability; independent review caught that qualification. Root retained it and reran with a timestamp after awaited Enter:193/202/206ms, explicitly below the1200ms withheld native plan chunk, while fifty task rows/full criteria stay intact; no page/console/overflow error.
- Actual consumed abort/503 cases recover through successful native reads. The first503 retry driver mistook a same-URL fragment navigation for a document retry; that failure is retained. The corrected driver proves explicit reload returnsHTTP200 and exact task51–100. No inline recovery UI or fragment-only network retry is claimed.

Durable artifact root: `/home/codex/tanduna-unified-20260906/t008-bounded-consumer-0049/`. Post-Enter correction proof: `/tmp/tanduna-t008-root-held-r2-0238/`. Final integration review: `/tmp/tanduna-t008-integration-review-0235/REPORT.md`; both cursor wording and timing qualifications are closed by the root evidence. Raw final root correction reproduction: `/tmp/tanduna-t008-root-final-0220/`; independent full traversal: `/tmp/tanduna-t008-browser-review-0130/`; final correction: `/tmp/tanduna-t008-final-review-0150/`. Native fixture is local-only `/tmp/tanduna-t008-browser-fixture-0047/` and must not be copied wholesale.

## Remaining gates

Final integration source review, current-head GitHub checks and release target verification remain required. PR17 is currently blocked by jobs failing before runner allocation; no check override is authorized by local passes. T008's broader accepted-work/scenario boundary and linked-decision acceptance remain unfinished. Production remains R31/0049 until an exact later deployment is verified.
