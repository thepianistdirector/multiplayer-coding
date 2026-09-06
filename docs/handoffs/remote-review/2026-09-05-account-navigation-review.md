# Independent ordinary account-navigation UI review

Verdict: APPROVE bounded three-path UI candidate. No blocking source findings. Root endpoint integration and actual logout/browser proof remain required before release.

Subject `/tmp/tanduna-account-nav.patch`, reviewed in isolated `/tmp/tanduna-account-nav-review` at6d62b58. Frame baseline was compared with healthy10b8e9f and matches exactly, so this patch does not depend on the held followed-Home change. Original subject/primary untouched; no delegation, endpoint/session implementation review, security/Auth/RLS suites, provider calls or socket work.

Source assessment:
- Public and workspace chrome expose an actual Sign in link or Sign out control outside collapsed navigation. Desktop sidebar also identifies the viewer. Hidden/visible frame variants use the same component.
- The signed-in form retains action=/api/v1/auth/sign-out and method=post for native no-JavaScript submission. Hydrated submission explicitly requests JSON; only successful HTTP plus the exact signed_out/redirectTo contract triggers full navigation. Response loss, non-success, malformed or unconfirmed results stay out of that path.
- An inFlight ref prevents duplicate local submissions before pending state renders. The button disables and reports Signing out while waiting. Failure preserves the current page and exposes a focused portal alert with retry/dismiss; dismiss restores button focus. A response-loss error does not claim the session is still active.
- Portal placement avoids clipping/stacking inside sidebar chrome. The final header gap reduction is limited to mobile spacing; desktop retains its prior gap.

Evidence:
- `PATH=/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin:$PATH pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts -t 'ordinary account navigation'`:7 PASS.
- Frozen review-copy diff check:PASS.
- Visually inspected builder-provided error-app-390.png and signedout-site-320.png: visible account action, focused error with retry/dismiss, and header fit are apparent. These are supplied screenshot evidence, not reviewer-driven runtime interaction.
- No reviewer build/typecheck or real logout proof. Review dependencies used locked offline --ignore-scripts setup only.

Required root proof: exact endpoint contract with native POST redirect and JSON confirmation; real session logout followed by signed-out navigation; failed response and retry/dismiss focus; final320px Signing out state after gap correction, plus desktop390 account actions. The old builder320pending overflow was corrected in source, but the final320pending render was still pending in its handoff. This source approval does not turn mocked transport into actual session evidence.
