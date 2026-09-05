# Tanduna investor overview

**Give your ideas a team.** The English landing presents Tanduna's proposed product and business model, with an interactive example of contributing agent capacity and reviewing its output.

## Run locally

From the repository root:

```bash
python3 -m http.server 8791 --bind 127.0.0.1 --directory pitch
```

Open http://127.0.0.1:8791/. No build, dependency installation, external fonts, or account is required. Keep `index.html` and `demo-model.js` together; the two files also work from a local folder. Reloading or resetting clears the in-memory example.

## Demonstrate

Choose an agent, runner, and token/runtime allowance; confirm automatic execution; commit capacity. As the maintainer, accept and dispatch. Show the example output, then accept it or request changes. Reset and take the runner offline to demonstrate queuing, revocation, and automatic reconnect behavior.

The sample result uses 42,000 tokens and 12 minutes. Smaller allowances cannot produce a successful sample result. These numbers are example data, not a benchmark or provider bill.

The product's standing authorization belongs to a project; the preview illustrates one task within that allowance. It performs no actual agent execution, provider authentication, payment, GitHub write, or VM provisioning. Missing fundraising, pricing, contact, and traction facts are omitted.

## Files and checks

- `index.html`: Fable 5.1 XHigh-authored landing, styling, and interaction controller.
- `demo-model.js`: deterministic local example engine, with no network or persistence.
- `demo-model.test.cjs`: focused behavior and invalid-transition tests; run `node --test pitch/demo-model.test.cjs` from the repository root.
- `PRESENTER-NOTES.md`: private three-minute presentation and investor Q&A.
- Current direction: [project capacity and automatic execution](../docs/product/2026-09-04-capacity-direction.md).

## Hosting boundary

Lucas purchased `tanduna.com` through Vercel, verified with the Vercel CLI. Domain registration does not establish a deployed site. Publish only `index.html` and `demo-model.js`, keeping the presenter notes, tests, and repository private. Publication requires owner authorization. The landing includes `noindex,nofollow` for the investor presentation.

The local presentation is distinct from the unfinished integrated platform and its production readiness.
