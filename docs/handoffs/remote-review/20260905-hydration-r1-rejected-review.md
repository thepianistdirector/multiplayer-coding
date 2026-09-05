# Independent R16 hydration review — R1 held

CHANGES REQUESTED. Do not integrate/release the six-line `Suspense fallback={null}` candidate `/tmp/tanduna-r16-hydration-fix.patch` against69bc253. Root/author identified an SSR visibility regression; independently reproduced below. Await revised frozen candidate.

**P1 — Entire ordinary public response becomes invisible without JavaScript.** Both added Suspense boundaries use null fallback. The streamed server page appears inside a hidden segment awaiting script reveal. Element counts and textContent therefore falsely suggest SSR preservation. Direct actual production builds at320px with JavaScript disabled:

| Surface | Baseline69bc253 | Six-line candidate |
| --- | --- | --- |
| Landing |200; main/h1 visible; visible body text5130 characters |200; main/h1 exist but invisible; visible body text0 |
| Patchwork Studio |200; main/h1 visible; visible body text2794 characters |200; main/h1 exist but invisible; visible body text0 |

Candidate landing screenshot visually inspected: entirely blank dark page. Evidence `/tmp/tanduna-hydration-review-evidence/visible-ssr-report.json`, `visible-ssr.cjs`, and `visible-ssr-{baseline,candidate}-{landing,campaign}.png`. This independently confirms the author's retraction; hidden SSR markup is not preserved usable server rendering.

Acceptance for revised candidate: retain the successful hydration retry behavior **and** actually visible heading, project cards/content and ordinary links without JavaScript. Check computed visibility and screenshot, not only locator count or markup text. Ordinary hydrated controls must still work, with no warning suppression or changed dependency/control behavior.

Reviewed source contains only the two imports/wrappers, no error filtering or client-only conditional. A Suspense boundary is conceptually appropriate to streaming/selective hydration, but this fallback placement fails the public SSR requirement. React documents fallback/retry and streaming behavior; the precise pinned-framework cause remains an inference, not a globally established framework fix. [React Suspense reference](https://react.dev/reference/react/Suspense).

Independent validation before hold:
- Isolated baseline `/tmp/tanduna-hydration-review-baseline` and candidate `/tmp/tanduna-hydration-review-candidate` at69bc253; both production builds PASS under Node22, file fixtures only. Build logs in evidence directory.
- Exact named `campaign discovery helpers|landing stage project links` tests:14 PASS, not evidence for the race.
- Own GET-only40ms Flight proxies3354/3355 over baseline3352/candidate3353 prepared. Long comparison stopped on root HOLD after3 baseline visits; no candidate visits completed. `/tmp/tanduna-hydration-review-evidence/report.json` records interruption, not a product failure or clean matrix. Author baseline13/11 failures and72 candidate hydration passes remain attributed evidence, insufficient for approval because visible SSR fails.
- Independent baseline-only follow-up on unchanged69bc253 now reproduced React418 on visit2, `/projects/patchwork-studio`, at320px through own3354 delayed proxy. Evidence `/tmp/tanduna-hydration-review-evidence/baseline-reproduction.json` and `baseline.cjs`. No further old-candidate matrix was run. Root separately reported the same second-visit class of failure in its current integration.

No primary edits, provider/production actions, dependencies or application controls changed. Workspace Treasury occurrence remains separately unresolved and outside this two-route candidate.
