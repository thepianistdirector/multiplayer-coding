# Tanduna poll analytics

Tanduna can report successful poll usage through the server's optional analytics adapter. Analytics is disabled by default. The web runtime enables PostHog only when `ANALYTICS_MODE=posthog` is explicit and the complete provider configuration is present; it does not infer enablement from a token or host.

```dotenv
ANALYTICS_MODE=posthog
POSTHOG_HOST=https://eu.i.posthog.com
POSTHOG_PROJECT_TOKEN=phc_replace_with_project_token
ANALYTICS_TIMEOUT_MS=2000
```

`POSTHOG_HOST` must be an absolute HTTP(S) URL. `POSTHOG_PROJECT_TOKEN` must be non-empty. `ANALYTICS_TIMEOUT_MS` defaults to 2,000 ms and must be an integer from 1 through 10,000 ms. `ANALYTICS_MODE=disabled`, or an omitted mode, performs no analytics request even if PostHog values happen to be present. An explicit PostHog mode with incomplete or invalid configuration stops runtime construction with an environment-key error.

`apps/web/lib/app-instance.ts` constructs the adapter once and attaches it to either the file-backed app or the PostgreSQL app selected for that web process. Both persistence paths therefore use the same analytics configuration. Provider delivery still uses the server adapter's injected HTTP boundary; focused tests replace that transport with a local fixture and do not call PostHog.

The web host validates the current explicit analytics configuration before returning its cached application runtime. A configuration error is not cached, and a runtime-construction failure removes only its own pending cache entry so a corrected retry can construct normally.

Server tests and other embedded runtimes may also construct the adapter directly:

```ts
const analytics = createAnalyticsAdapter({
  mode: 'posthog',
  host: 'https://eu.i.posthog.com',
  projectToken: 'phc_synthetic_fixture_token',
  timeoutMs: 2_000,
});

const app = new MultiplayerApp(database, {
  ...defaultAdapters(),
  analytics,
});
```

The adapter posts to the configured host's `/i/v0/e/` endpoint. The server awaits each bounded delivery attempt after the product mutation succeeds. A disabled adapter returns `disabled`; a 2xx response returns `accepted`; configuration, timeout, network, or non-2xx failures return `failed`. Analytics failure does not undo or change the successful proposal or vote mutation. `accepted` describes the HTTP transport response only and does not prove that an event is queryable in PostHog. No live PostHog project, token, delivery, or query visibility is established by this local runtime wiring.

## Events

| Event | Emitted after | Properties |
| --- | --- | --- |
| `proposal created` | Proposal and poll options are saved | `project_id`, `proposal_id`, `poll_mode`, `option_count` |
| `poll opened` | The poll enters voting and its voter snapshot is saved | `project_id`, `proposal_id`, `poll_mode` |
| `poll vote cast` | A ballot is inserted or replaced | `project_id`, `proposal_id`, `poll_mode` |
| `proposal decided` | The final proposal state is saved | `project_id`, `proposal_id`, `poll_mode`, `decision_state` |

Opening an already-open poll is idempotent and does not emit another `poll opened` event. Every successful vote call emits `poll vote cast`, including a repeated selection or a replacement ballot, because the event measures voting engagement rather than unique voters.

The event identity is the acting product user ID. Payloads exclude proposal text, option keys and labels, ballot choices, estimate prose, repository content, and profile fields. Browser autocapture, session replay, feature flags, and identity changes are outside this adapter.
