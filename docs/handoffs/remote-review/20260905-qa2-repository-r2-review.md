# Independent repository picker R2 review

APPROVE for this bounded ordinary recovery patch. The R1 late-read finding is corrected; no further actionable findings identified.

Stable clean subject `/tmp/tanduna-qa2-repository-r2-review`, base17c6f5565c2df44345fba7f41830d0351f7283a6 + exact `/tmp/tanduna-qa2-repository-r2.patch`. Review only: no edits to subject after applying the supplied patch, no root-primary/provider/production changes.

The initialConnection/project effect advances requestVersion before adopting the fresh value and releases obsolete pending state. Load, discovery and selection each capture a new generation. Their success/error paths check active + generation, and old finally paths cannot clear busy/pending for a newer request. Existing expiry checks and timer cleanup remain unchanged. Recovery still uses readback without another POST; explicit authoritative null stays distinguishable from failed/missing status.

Independent validation:
- Frozen offline install PASS.
- `corepack pnpm --filter @multiplayer/web exec vitest run tests/github-repository-connection.test.ts -t 'ordinary GitHub repository picker'`:7PASS.
- Scoped ESLint on the two changed files PASS; git diff --check PASS.
- Actual component browser reproduction against exact isolated R2 source: held initial project GET/null, rendered fresh server repository, released old response, waited for that response plus two animation frames, verified fresh repository remains and absence text does not appear. PASS/errors[]/failure:null.

Script `/tmp/tanduna-qa2-repository-r2-browser.cjs`; evidence `/tmp/tanduna-qa2-repository-r2-evidence/report.json` and late-read.png. It derives from the root race harness with source/output paths switched to the independent frozen clone. The initial R1 reproduction remains `/tmp/tanduna-qa2-repository-review-evidence/report.json`. Root additional baseline+recovery1440/390/320/onePOST evidence reviewed separately; not presented as independently rerun here.

Limits: deterministic browser fetch/router fixtures, no actual GitHub/provider integration. No new full build or broad suites run. Root owns integrated build/runtime/deployment. Browser harness server stopped when the check completed.
