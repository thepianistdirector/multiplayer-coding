# Security Review: tanduna

## Scope

Standard repository audit at 23cee784 plus protected working-tree UI snapshot; 172 distinct source/test files reviewed across main trust boundaries.

- Scan mode: repository
- Target kind: git_worktree
- Target ID: target_sha256_9cabb33b4919fa01036e2d9e871745ba6efc4a74d29885a1cc17ccac4fb95a0b
- Revision: 23cee784fcc69a0debbf17b33288f02f334423e8
- Snapshot digest: codex-security-snapshot/v1:sha256:2113898b989794bc5d17751eebed23e93a61c71f91794adb6aea8737150ce39e
- Inventory strategy: repository
- Included paths: .
- Excluded paths: none
- Runtime or test status: not recorded

Limitations and exclusions:
- Source coverage is partial, not exhaustive.
- Runtime validation uses disposable local fixtures; no production exploit or deployment verification.

### Scan Summary

| Field | Value |
| --- | --- |
| Scan outcome | completed |
| Reportable findings | 14 |
| Severity mix | high: 1, medium: 4, low: 9 |
| Confidence mix | high: 14 |
| Coverage | partial |
| Validation mode | static source trace with local remediation regressions |

Canonical artifacts: `scan-manifest.json`, `findings.json`, and `coverage.json`. This report is a deterministic projection of those files.

## Threat Model

Tanduna/MULTIPLAYER is a project network for public, unlisted and private collaboration, governance, capacity pledges and local coding runners. The Next.js web app exposes browser routes, server actions, provider webhook routes and an authenticated MCP endpoint. AppContract is implemented by a seeded JSON fixture or PostgreSQL application/service pools. A separate Cloudflare Durable Object gateway owns runner pairing and leases. Rust CLI/desktop components own local identities, policy and simulated execution; a separate Codex adapter contains a subprocess execution path. A conditional Node publication-review worker invokes Codex for bounded textual screening. These components must not be assumed to form a deployed or integrated real-agent execution path: README.md:17-19 explicitly identifies that integration gap. Principal entry and selection evidence: apps/web/lib/app-instance.ts:50-70, apps/web/app/api/mcp/route.ts:7-13, apps/edge/src/index.ts:13-34, crates/runner-cli/src/main.rs:60-115, scripts/review-task-publications.mjs:5-66.

### Assets

- Private project existence, membership, conversations, proposals and task-publication content; project and organization mutation authority. File fixture data resides at resolve(web-process cwd, DATA_DIR or ../../.data, app.json); under the package's ordinary apps/web working directory this is repository-root .data/app.json. Both file and memory selections use this persistent fixture. Evidence: apps/web/lib/app-instance.ts:46-65, packages/server/src/persist.ts:162-170.
- PostgreSQL tenant data and separate database authority: migrations consume DATABASE_URL unless DATABASE_MIGRATIONS_MODE=external; ordinary queries consume APP_DATABASE_URL or DATABASE_URL rewritten to the app_user development role; trusted writes consume SERVICE_DATABASE_URL or DATABASE_URL rewritten to the app_service development role. Explicit overrides may name different hosts/databases; these pools are not intrinsically constrained to one target. Evidence: packages/server/src/pg/runtime.ts:4-22, packages/db/src/pool.ts:41-61.
- User identity and session credentials. Browser authentication resolves the mp_session cookie through AppContract; cookie flags are HttpOnly, SameSite=Lax and Secure when NODE_ENV=production. Supabase identity verification sends the presented token to the configured provider's /auth/v1/user endpoint before resolving the application actor. Evidence: apps/web/lib/session.ts:3-23, apps/web/lib/actor.ts:6-8, packages/server/src/auth/supabase-provider.ts:122-152.
- GitHub App private key/client secret and separate user OAuth authority. GITHUB_CONNECTION_MODE=live initializes an App client and user client from explicit GITHUB_APP_\* configuration; it is separate from the default mock GitHub webhook/PR adapter. Evidence: packages/server/src/source-control.ts:53-107, packages/server/src/app.ts:135-155.
- Billing entitlements and webhook authenticity. The web runtime's default billing and GitHub adapters consume built-in development webhook-secret fallbacks, because defaultAdapters supplies mode=mock without webhookSecret. Billing webhook handling can write entitlement_grants through the service pool after that adapter verifies the signature. Evidence: packages/server/src/app.ts:135-144, packages/billing/src/index.ts:80-88, packages/github/src/index.ts:48-64, packages/server/src/pg/economy.ts:57-108.
- Runner identity, signed manifests, lease replay state and local filesystem authority. CLI --home/MULTIPLAYER_RUNNER_HOME overrides the default HOME-or-USERPROFILE/.multiplayer-runner directory; desktop uses that default. Derived files include runner.ed25519, identity.json, state.json, events/events.jsonl, runs/\<runId\>/metadata/manifest.json and runs/\<runId\>/worktree. Evidence: crates/runner-cli/src/main.rs:14-16, crates/runner-cli/src/main.rs:121-126, apps/runner-desktop/src-tauri/src/lib.rs:38-43, crates/runner-core/src/identity.rs:85-121, crates/runner-core/src/persist.rs:35-58, crates/runner-core/src/engine.rs:660-676.
- Gateway platform bearer, signing seed and runner bearer hashes. PAIRING_HUB named global durably stores pairings, runners and leases; raw delivery tokens and runs are memory-owned resources rather than the persisted control-plane arrays. Evidence: apps/edge/src/index.ts:32-33, apps/edge/src/index.ts:64-66, apps/edge/src/index.ts:159-177, apps/edge/src/api.ts:151-162, apps/edge/src/api.ts:216.
- Publication-review authority and host Codex login. Explicit TANDUNA_TASK_REVIEW_DATABASE_URL supplies the application pool; platform_public additionally uses TANDUNA_TASK_REVIEW_QUEUE_DATABASE_URL; public_entries uses an absolute configured cursor file. The subprocess receives filtered HOME/CODEX_HOME and invokes an explicitly configured absolute Codex binary from a temporary directory. Evidence: scripts/review-task-publications.mjs:14-65, packages/server/src/task-publication-codex.ts:113-127, packages/server/src/task-publication-codex.ts:447-499.
- Optional analytics disclosure: POSTHOG_HOST is normalized and concatenated with /i/v0/e/; POSTHOG_PROJECT_TOKEN, distinctId, event and filtered properties are sent there. This is a separate operator-configured external recipient, disabled by default. Evidence: packages/config/src/index.ts:94-104, packages/server/src/analytics.ts:94-104, packages/server/src/analytics.ts:162-168.

### Trust Boundaries

- Browser callers cross cookie authentication, origin checks and AppContract authorization into tenant operations. Plain Supabase mutation handlers require same-origin requests; the server-action origin helper documents reliance on Next's independent native origin control. TRUSTED_PROXY=true explicitly changes forwarded-host trust. Capability enforcement is server-side and scoped tasks are bound to their project. Evidence: apps/web/lib/origin.ts:1-7, apps/web/lib/origin.ts:23-38, apps/web/lib/origin.ts:77-85, apps/web/lib/supabase-auth-handlers.ts:30-38, packages/server/src/app.ts:259-271, packages/server/src/app.ts:348-352.
- MCP clients use Supabase bearer identity, not the browser session cookie. The handler rejects mismatched supplied Origin values, accepts absent Origin for non-browser clients, verifies an actor before parsing RPC input, and passes that actor to tool dispatch. Client confirmation instructions are not a separate server-side authorization mechanism. Evidence: apps/web/app/api/mcp/route.ts:7-10, apps/web/lib/supabase-bearer-actor.ts:9-17, apps/web/lib/mcp-handler.ts:48-50, apps/web/lib/mcp-handler.ts:67-79, apps/web/lib/mcp-handler.ts:114, apps/web/lib/mcp-handler.ts:130-138.
- Application-to-database isolation uses separate ordinary/service pools and transaction-local app.user_id. The application controls that setting; possession of an application database credential must not be modeled as an independently authenticated end-user identity. Privileged functions and column grants provide additional SQL boundaries. Evidence: packages/server/src/pg/client.ts:55-85, packages/db/migrations/0008_rls_hardening.sql:253-259, packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql:208-243.
- GitHub repository connection separates user authorization-code exchange and accessible-installation discovery from App signing credentials. Personally owned public repositories are checked using stable provider owner IDs, not display names. Evidence: packages/server/src/source-control.ts:20-25, packages/server/src/source-control.ts:53-68, packages/server/src/source-control.ts:123-142.
- Unauthenticated webhook transport transfers authority through raw-body HMAC verification, followed by provider-event interpretation and idempotent service-pool writes. The actual default verifier secrets are development fallbacks; configured GitHub connection credentials do not change them. Evidence: apps/web/app/api/v1/billing/webhook/route.ts:5-12, apps/web/app/api/v1/github/webhook/route.ts:5-13, packages/server/src/pg/economy.ts:62-75, packages/server/src/pg/economy.ts:119-135, packages/server/src/app.ts:141-143.
- Gateway platform callers possess PLATFORM_API_TOKEN and may assert x-owner-id only after platform authentication. They can issue leases; runner bearers cannot exercise platform endpoints, and platform bearers cannot exercise runner-only endpoints. Runner access is bound to runner/run identity and paused/revoked state. Evidence: apps/edge/src/auth.ts:83-92, apps/edge/src/auth.ts:99-140, apps/edge/src/auth.ts:157-184, apps/edge/src/api.ts:198-215.
- Runner lease acceptance checks local replay state, runner identity, token hash, signed-manifest integrity and local policy before marking work active. Gateway issuance separately forbids deploy/autoMerge and binds the manifest digest to a lease. Full proof of trusted signing-key authority, transport integration and expiry enforcement remains for focused investigation. Evidence: crates/runner-core/src/engine.rs:252-305, apps/edge/src/leases.ts:39-69.
- Local Codex subprocess capability is distinct from Rust SandboxPolicy data validation. The adapter executes codex exec --json in request.workspace, inherits the environment except three removed credential variables, and does not pass the policy object as an OS sandbox configuration. CLI and desktop supported commands currently expose simulated runs. Evidence: crates/codex-adapter/src/lib.rs:203-221, crates/sandbox/src/lib.rs:73-106, crates/runner-cli/src/main.rs:110-115, apps/runner-desktop/src-tauri/src/lib.rs:79-96.
- Publication-review worker authority differs by scope: projects uses an explicit maintainer actor/project list; platform_public reads public queue metadata using a separate trusted pool and executes review as a recorded creator after a public-visibility recheck; public_entries discovers using ordinary actor contexts and maintains an operator-selected cursor. Evidence: packages/server/src/pg/task-publication-worker.ts:17-60, packages/server/src/pg/task-publication-worker.ts:64-133, packages/server/src/pg/task-publication-worker.ts:138-159.
- Publication text crosses into a real Codex subprocess with a filtered environment, disabled tools/features, no shell expansion, read-only sandbox arguments, strict configuration and output/event checks. Temporary schema is stored at os.tmpdir()/tanduna-text-review-\<random\>/review-output.schema.json with mode 0600. Timeout is 120 seconds by default, at most 300 seconds; input/output bound is 512 KiB. These are wrapper controls, while enforcement of the CLI flags and login storage belongs to the pinned external Codex implementation. Evidence: packages/server/src/task-publication-codex.ts:65-67, packages/server/src/task-publication-codex.ts:83-180, packages/server/src/task-publication-codex.ts:447-503.
- Operator/CI workflows have independent authority: db:reset uses DATABASE_URL directly to drop/recreate public and apply repository SQL; seed mutates the selected backend and creates development identities. CI runs contributor source on push/pull_request and uses a disposable PostgreSQL service. No deployment authority is established by these paths. Evidence: scripts/db-reset.mjs:6-35, scripts/seed.mjs:17-44, .github/workflows/ci.yml:3-5, .github/workflows/ci.yml:64-104.

### Attacker Capabilities

- Anonymous remote callers may submit browser/API requests, webhook bodies and guessed project/resource identifiers; they do not initially hold another user's session, Supabase bearer, database credential, platform bearer or runner credential.
- Authenticated members and MCP clients may submit content and exercise their existing role capabilities. A failure matters when it reveals private projects, crosses a project/organization boundary, or grants another actor's mutation authority.
- A publication creator controls text later supplied to the optional Codex review process. They do not initially control its binary, environment, database URLs, host login or tools. Textual model persuasion alone must not be treated as evidence of executable host authority.
- A paired runner holds its own bearer and signing key and can submit telemetry for its bound work. It does not initially possess the platform bearer or another runner's token.
- A local unprivileged user may have filesystem access permitted by host ACLs; ability to read another user's runner key requires a concrete permission/co-residency prerequisite. The operator choosing --home, a binary or database URL already owns that configuration authority.
- A contributor can modify source executed by ordinary CI pull-request jobs; privileged deployment secrets or permission elevation must be established separately.

### Security Objectives

- Preserve private-project non-enumeration and capability authorization across transport, queries, mutations and RLS; billing capacity must not gate free membership/community actions. Policy source: SECURITY.md:26-31 and SECURITY.md:41.
- Keep provider-local credentials and unrestricted host filesystem authority outside the hosted product; distinguish approved local provider login use from credential extraction. Policy source: SECURITY.md:4 and SECURITY.md:35.
- Bind execution to the accepted immutable task/pledge/manifest, runner identity and expiring replay-resistant lease; forbid automatic protected-branch merge and production deployment. Policy source: SECURITY.md:27-30.
- Authenticate provider events before interpreting business data and prevent duplicate durable effects; protect entitlement-grant authority independently from checkout presentation. Policy source: SECURITY.md:45-47; implementation boundary: packages/server/src/pg/economy.ts:57-108.
- Keep application database, service database, gateway platform, runner bearer, GitHub App, GitHub user OAuth, MCP user and publication-review capabilities distinct; do not infer authority from tool visibility or UI controls.
- Prevent private content, credentials and absolute local paths from leaking through logs, review evidence, events or analytics. Policy source: SECURITY.md:48.

### Assumptions

- This is source-backed architecture mapping, not completed vulnerability coverage or runtime verification. No application code was executed and no external service was contacted.
- No supplied deployment model or live environment was available. NEXT_PUBLIC_APP_URL, database hosts, credential values, actual filesystem ACLs, reverse-proxy behavior and cloud secrets remain deployment-specific.
- Production checks depend on APP_ENV=production, whereas the cookie Secure flag depends on NODE_ENV=production. Node instrumentation calls assertProductionConfig; edge-runtime instrumentation returns early. Evidence: packages/config/src/index.ts:159-212, apps/web/instrumentation.ts:1-7, apps/web/lib/session.ts:16.
- Configuration terminology differs from consumers: PERSISTENCE_MODE=memory still uses createFileBackedApp in the web runtime. loadConfig's dataDir default is .data, while web runtime independently uses ../../.data; seed uses cwd/.data. Ordinary package/root startup makes these converge, but arbitrary working directories may not. Evidence: packages/config/src/index.ts:117-127, apps/web/lib/app-instance.ts:46-65, scripts/seed.mjs:43.
- SECURITY.md:35 says runner private keys stay in the OS keychain. Current identity persistence writes runner.ed25519 and applies best-effort Unix chmod 0600 after writing; no Windows-specific ACL enforcement is shown. Both statements are retained as a documentation/implementation disagreement, not a validated exploit. Evidence: crates/runner-core/src/identity.rs:85-121.
- SECURITY.md:4 prohibits hosted custody of Codex authentication material. The optional text-review command deliberately passes HOME/CODEX_HOME to reuse an existing ChatGPT login. Its code does not read or copy token contents, but the host/process deployment and external CLI credential store determine whether it is a local reviewer or hosted credential custody. Evidence: packages/server/src/task-publication-codex.ts:113-127, scripts/review-task-publications.mjs:5-29.
- Mock provider names do not imply effect-free APIs: default mock billing verification feeds real file/PG entitlement mutations. Production config blocks BILLING_MODE=live as unsupported but does not replace the default mock verifier when Supabase production authentication is configured. Evidence: packages/config/src/index.ts:37-44, packages/config/src/index.ts:159-207, packages/server/src/app.ts:135-144, packages/server/src/pg/economy.ts:57-108.
- Local runner protocol pieces are incompletely connected: CLI gateway pairing only supports http:// and does not send the pairing Authorization header required by the gateway; desktop pairing is offline. These are source-established integration gaps, not evidence of a reachable production compromise. Evidence: crates/runner-cli/src/main.rs:81-97, crates/runner-cli/src/main.rs:134-162, apps/edge/src/api.ts:86-97, apps/runner-desktop/src-tauri/src/lib.rs:104-109.
- SandboxPolicy advertises conservative access rules, but actual OS isolation of the Rust adapter subprocess is not established by policy construction alone. Public application reachability of that adapter execution path remains unresolved. Evidence: crates/sandbox/src/lib.rs:1-4, crates/sandbox/src/lib.rs:52-69, crates/codex-adapter/src/lib.rs:203-221, README.md:17-19.
- Architecture review did not exhaustively inspect every migration, authorization method, MCP tool, template, adapter or test. Database role definitions/grants and all private-project query surfaces need focused scan coverage.
- db:reset documentation correctly describes destructive target behavior, but the script also logs the full configured database URL, potentially including credentials; recipient/access conditions require separate validation. Evidence: README.md:38, scripts/db-reset.mjs:15-20, scripts/db-reset.mjs:45.

## Findings

| Finding | Severity | Confidence | Detailed write-up |
| --- | --- | --- | --- |
| [Hosted webhook endpoints authenticate with publicly known mock secrets](#finding-1) | high | high | inline below |
| [One runner can exhaust the shared gateway through unbounded retained events](#finding-2) | medium | high | inline below |
| [Password recovery leaves previously issued Tanduna sessions valid](#finding-3) | medium | high | inline below |
| [Runner pairing sends the one-time pairing credential over unrestricted plaintext HTTP](#finding-4) | medium | high | inline below |
| [Unbound authentication callback permits login CSRF and silent account replacement](#finding-5) | medium | high | inline below |
| [Rust lease claims ignore claim and execution deadlines](#finding-6) | low | high | inline below |
| [Unvalidated run IDs escape the runner directory before sandbox validation](#finding-7) | low | high | inline below |
| [Execution uses an unverified replacement manifest after claiming a lease](#finding-8) | low | high | inline below |
| [Simulation mutations borrow ambient lease authority](#finding-9) | low | high | inline below |
| [Execution can restart a completed or cancelled run without another lease claim](#finding-10) | low | high | inline below |
| [Runner accepts manifests signed by an attacker-selected key](#finding-11) | low | high | inline below |
| [Unsigned lease fields allow new execution authority to be manufactured from a valid manifest](#finding-12) | low | high | inline below |
| [Real Codex execution does not enforce the accepted sandbox policy](#finding-13) | low | high | inline below |
| [Local object keys can escape the configured storage directory](#finding-14) | low | high | inline below |

### Confidence Scale

| Label | Meaning |
| --- | --- |
| high | Direct evidence supports the finding with no material unresolved blocker. |
| medium | Evidence supports a plausible issue, but material runtime or reachability proof remains. |
| low | Evidence is incomplete and the item is retained only for explicit follow-up. |

<a id="finding-1"></a>

### [1] Hosted webhook endpoints authenticate with publicly known mock secrets

| Field | Value |
| --- | --- |
| Severity | high |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Only authenticated provider deliveries may change billing entitlements or create provider delivery records. |
| CWE | CWE-798 |
| Affected lines | packages/server/src/app.ts:135-143, packages/billing/src/index.ts:80-108, packages/server/src/pg/app.ts:53-60, packages/server/src/pg/runtime.ts:19-22, apps/web/lib/app-instance.ts:60-70, apps/web/app/api/v1/billing/webhook/route.ts:5-12, packages/server/src/pg/economy.ts:57-108, packages/github/src/index.ts:48-64 |

#### Summary

An attacker can grant paid capacity without payment, revoke billing grants when their subscription identifiers are known, and insert forged GitHub delivery records. This does not establish authority to mutate repositories at GitHub.

#### Root Cause

The public billing webhook accepts an arbitrary body and signature. createConfiguredAppRuntime constructs PgApp through createPgRuntime without supplying production billing adapters. PgApp consequently uses defaultAdapters, which unconditionally selects the mock billing adapter without a webhookSecret. That adapter authenticates using its repository-known fallback secret. A forged subscription_created payload can select a valid paid plan and arbitrary subject ID; applyBillingWebhook subsequently writes the derived entitlement grants through the privileged service pool. The GitHub webhook has the same initialization defect, although its currently implemented effect is recording a forged delivery.

**packages/server/src/app.ts** — `packages/server/src/app.ts:135-143`

defaultAdapters constructs both mock webhook adapters without passing secrets.

```
export function defaultAdapters(): AppAdapters {
  const config = loadConfig();
  if (config.authEmailMode === 'live') {
    throw new Error('Live email delivery adapter is not configured');
  }
  return {
    github: createGitHubAdapter({ mode: 'mock' }),
    githubConnection: sourceControl.createDisabledGitHubConnectionAdapter(),
    billing: createBillingAdapter({ mode: 'mock' }),
```

**packages/billing/src/index.ts** — `packages/billing/src/index.ts:80-108`

The billing adapter takes plan_key, subject_type and subject_id from supplied custom_data.

```
export function createBillingAdapter(options: BillingAdapterOptions = {}): BillingAdapter {
  const secret = options.webhookSecret ?? 'dev-lemonsqueezy-secret';
  const base: BillingAdapterBase = {
    verifyWebhook(signature, rawBody) {
      const digest = createHmac('sha256', secret).update(rawBody).digest('hex');
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
    },
    mapWebhook(rawBody) {
      const parsed = JSON.parse(rawBody) as {
        meta?: { event_name?: string; custom_data?: Record<string, string> };
        data?: { id?: string; attributes?: { variant_id?: string } };
      };
      const dataId = parsed.data?.id;
      if (!dataId) {
        throw new DomainError('INVALID_INPUT', 'Billing webhook is missing data.id');
      }
      const type = mapEventName(parsed.meta?.event_name);
      const planKey = (parsed.meta?.custom_data?.plan_key as PlanKey | undefined) ?? 'capacity_pass';
      return {
        id: String(dataId),
        deliveryId: billingDeliveryId(rawBody),
        type,
        planKey,
        subjectType: (parsed.meta?.custom_data?.subject_type as BillingEvent['subjectType']) ?? 'project',
        subjectId: parsed.meta?.custom_data?.subject_id ?? 'unknown',
        variantId: parsed.data?.attributes?.variant_id ?? null,
```

**packages/server/src/pg/app.ts** — `packages/server/src/pg/app.ts:53-60`

The billing mutation uses withService and directly inserts entitlement_grants.

```
  constructor(options: PgAppOptions) {
    this.pool = options.pool;
    this.servicePool =
      options.servicePool ??
      createServicePool(
        process.env.DATABASE_URL ?? process.env.TEST_PG_URL ?? serviceDatabaseUrl('postgres://localhost/multiplayer'),
      );
    this.adapters = options.adapters ?? defaultAdapters();
```

**packages/server/src/pg/runtime.ts** — `packages/server/src/pg/runtime.ts:19-22`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
  return new PgApp({
    pool: createPool(appDatabaseUrl(databaseUrl)),
    servicePool: createServicePool(databaseUrl),
  });
```

**apps/web/lib/app-instance.ts** — `apps/web/lib/app-instance.ts:60-70`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
  if (config.persistenceMode === 'postgres') {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required when PERSISTENCE_MODE=postgres');
    app = await factories.createPgRuntime(databaseUrl);
  } else {
    app = await factories.createFileBackedApp(resolveDataFile(env, cwd));
  }

  app.adapters.analytics = analytics;
  app.adapters.githubConnection = githubConnection;
  return app;
```

**apps/web/app/api/v1/billing/webhook/route.ts** — `apps/web/app/api/v1/billing/webhook/route.ts:5-12`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get('x-signature') ?? '';
  const app = await getApp();
  try {
    const event = await app.applyBillingWebhook(signature, raw);
    await saveApp(app);
    return Response.json({ ok: true, event });
```

**packages/server/src/pg/economy.ts** — `packages/server/src/pg/economy.ts:57-108`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export async function applyBillingWebhook(
  ctx: PgContext,
  signature: string,
  rawBody: string,
): Promise<BillingEvent & { duplicate: boolean }> {
  if (!ctx.adapters.billing.verifyWebhook(signature, rawBody)) {
    throw new DomainError('UNAUTHORIZED', 'forged billing webhook');
  }
  const event = ctx.adapters.billing.mapWebhook(rawBody);
  return withService(ctx.servicePool, null, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'billing', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      return { ...event, duplicate: true };
    }
    const at = now();
    if (event.type === 'subscription_cancelled') {
      await tx.query(
        `UPDATE entitlement_grants
            SET expires_at = $4
          WHERE starts_with(id, $1)
            AND subject_type = $2
            AND subject_id = $3`,
        [billingGrantPrefix(event.id), event.subjectType, event.subjectId, at],
      );
    } else {
      for (const grant of entitlementsFromBillingEvent(event, at)) {
        await tx.query(
          `INSERT INTO entitlement_grants (
             id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)`,
          [
            grant.id,
            grant.source,
            grant.planKey,
            grant.key,
            JSON.stringify(grant.value),
            grant.subjectType,
            grant.subjectId,
            grant.startsAt,
            grant.expiresAt,
            grant.priority,
          ],
        );
      }
    }
    return { ...event, duplicate: false };
```

**packages/github/src/index.ts** — `packages/github/src/index.ts:48-64`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export function createGitHubAdapter(options: GitHubAdapterOptions = {}): GitHubAdapter {
  const mode = options.mode ?? 'mock';
  if (mode === 'live') {
    throw new Error('Live GitHub mode requires createLiveGitHubAdapter with an installation-scoped API client');
  }
  const secret = options.webhookSecret ?? 'dev-github-webhook-secret';
  const pulls = new Map<string, DraftPullRequest>();
  let nextNumber = 1;

  return {
    mode,
    verifyWebhook(signature: string, rawBody: string) {
      const digest = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
```

#### Validation

The public billing webhook accepts an arbitrary body and signature. createConfiguredAppRuntime constructs PgApp through createPgRuntime without supplying production billing adapters. PgApp consequently uses defaultAdapters, which unconditionally selects the mock billing adapter without a webhookSecret. That adapter authenticates using its repository-known fallback secret. A forged subscription_created payload can select a valid paid plan and arbitrary subject ID; applyBillingWebhook subsequently writes the derived entitlement grants through the privileged service pool. The GitHub webhook has the same initialization defect, although its currently implemented effect is recording a forged delivery.

Validation method: Static source-to-sink validation and local regression tests of remediation

**packages/server/src/app.ts** — `packages/server/src/app.ts:135-143`

defaultAdapters constructs both mock webhook adapters without passing secrets.

```
export function defaultAdapters(): AppAdapters {
  const config = loadConfig();
  if (config.authEmailMode === 'live') {
    throw new Error('Live email delivery adapter is not configured');
  }
  return {
    github: createGitHubAdapter({ mode: 'mock' }),
    githubConnection: sourceControl.createDisabledGitHubConnectionAdapter(),
    billing: createBillingAdapter({ mode: 'mock' }),
```

**packages/billing/src/index.ts** — `packages/billing/src/index.ts:80-108`

The billing adapter takes plan_key, subject_type and subject_id from supplied custom_data.

```
export function createBillingAdapter(options: BillingAdapterOptions = {}): BillingAdapter {
  const secret = options.webhookSecret ?? 'dev-lemonsqueezy-secret';
  const base: BillingAdapterBase = {
    verifyWebhook(signature, rawBody) {
      const digest = createHmac('sha256', secret).update(rawBody).digest('hex');
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
    },
    mapWebhook(rawBody) {
      const parsed = JSON.parse(rawBody) as {
        meta?: { event_name?: string; custom_data?: Record<string, string> };
        data?: { id?: string; attributes?: { variant_id?: string } };
      };
      const dataId = parsed.data?.id;
      if (!dataId) {
        throw new DomainError('INVALID_INPUT', 'Billing webhook is missing data.id');
      }
      const type = mapEventName(parsed.meta?.event_name);
      const planKey = (parsed.meta?.custom_data?.plan_key as PlanKey | undefined) ?? 'capacity_pass';
      return {
        id: String(dataId),
        deliveryId: billingDeliveryId(rawBody),
        type,
        planKey,
        subjectType: (parsed.meta?.custom_data?.subject_type as BillingEvent['subjectType']) ?? 'project',
        subjectId: parsed.meta?.custom_data?.subject_id ?? 'unknown',
        variantId: parsed.data?.attributes?.variant_id ?? null,
```

**packages/server/src/pg/app.ts** — `packages/server/src/pg/app.ts:53-60`

The billing mutation uses withService and directly inserts entitlement_grants.

```
  constructor(options: PgAppOptions) {
    this.pool = options.pool;
    this.servicePool =
      options.servicePool ??
      createServicePool(
        process.env.DATABASE_URL ?? process.env.TEST_PG_URL ?? serviceDatabaseUrl('postgres://localhost/multiplayer'),
      );
    this.adapters = options.adapters ?? defaultAdapters();
```

**packages/server/src/pg/runtime.ts** — `packages/server/src/pg/runtime.ts:19-22`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
  return new PgApp({
    pool: createPool(appDatabaseUrl(databaseUrl)),
    servicePool: createServicePool(databaseUrl),
  });
```

**apps/web/lib/app-instance.ts** — `apps/web/lib/app-instance.ts:60-70`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
  if (config.persistenceMode === 'postgres') {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required when PERSISTENCE_MODE=postgres');
    app = await factories.createPgRuntime(databaseUrl);
  } else {
    app = await factories.createFileBackedApp(resolveDataFile(env, cwd));
  }

  app.adapters.analytics = analytics;
  app.adapters.githubConnection = githubConnection;
  return app;
```

**apps/web/app/api/v1/billing/webhook/route.ts** — `apps/web/app/api/v1/billing/webhook/route.ts:5-12`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get('x-signature') ?? '';
  const app = await getApp();
  try {
    const event = await app.applyBillingWebhook(signature, raw);
    await saveApp(app);
    return Response.json({ ok: true, event });
```

**packages/server/src/pg/economy.ts** — `packages/server/src/pg/economy.ts:57-108`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export async function applyBillingWebhook(
  ctx: PgContext,
  signature: string,
  rawBody: string,
): Promise<BillingEvent & { duplicate: boolean }> {
  if (!ctx.adapters.billing.verifyWebhook(signature, rawBody)) {
    throw new DomainError('UNAUTHORIZED', 'forged billing webhook');
  }
  const event = ctx.adapters.billing.mapWebhook(rawBody);
  return withService(ctx.servicePool, null, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'billing', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      return { ...event, duplicate: true };
    }
    const at = now();
    if (event.type === 'subscription_cancelled') {
      await tx.query(
        `UPDATE entitlement_grants
            SET expires_at = $4
          WHERE starts_with(id, $1)
            AND subject_type = $2
            AND subject_id = $3`,
        [billingGrantPrefix(event.id), event.subjectType, event.subjectId, at],
      );
    } else {
      for (const grant of entitlementsFromBillingEvent(event, at)) {
        await tx.query(
          `INSERT INTO entitlement_grants (
             id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)`,
          [
            grant.id,
            grant.source,
            grant.planKey,
            grant.key,
            JSON.stringify(grant.value),
            grant.subjectType,
            grant.subjectId,
            grant.startsAt,
            grant.expiresAt,
            grant.priority,
          ],
        );
      }
    }
    return { ...event, duplicate: false };
```

**packages/github/src/index.ts** — `packages/github/src/index.ts:48-64`

Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

```
export function createGitHubAdapter(options: GitHubAdapterOptions = {}): GitHubAdapter {
  const mode = options.mode ?? 'mock';
  if (mode === 'live') {
    throw new Error('Live GitHub mode requires createLiveGitHubAdapter with an installation-scoped API client');
  }
  const secret = options.webhookSecret ?? 'dev-github-webhook-secret';
  const pulls = new Map<string, DraftPullRequest>();
  let nextNumber = 1;

  return {
    mode,
    verifyWebhook(signature: string, rawBody: string) {
      const digest = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
```

Assertions:
- defaultAdapters constructs both mock webhook adapters without passing secrets.
- The billing adapter takes plan_key, subject_type and subject_id from supplied custom_data.
- The billing mutation uses withService and directly inserts entitlement_grants.
- Production configuration rejects live billing/GitHub modes as unsupported but does not disable the webhook routes when those adapters are mock.

Limitations:
- HMAC comparison is timing-safe and billing deliveries are deduplicated transactionally; neither protects against an attacker who knows the configured key.
- Production startup validates several other secrets and requires Postgres, but those checks do not configure or disable these webhook adapters.
- An external ingress rule could make these routes unreachable, but no such effective restriction was established from the reviewed source.

#### Dataflow

The canonical finding records the affected path at packages/server/src/app.ts:135-143, packages/billing/src/index.ts:80-108, packages/server/src/pg/app.ts:53-60, packages/server/src/pg/runtime.ts:19-22, apps/web/lib/app-instance.ts:60-70, apps/web/app/api/v1/billing/webhook/route.ts:5-12, packages/server/src/pg/economy.ts:57-108, packages/github/src/index.ts:48-64, but no expanded source-to-sink narrative was recorded.

#### Reachability

The public billing webhook accepts an arbitrary body and signature. createConfiguredAppRuntime constructs PgApp through createPgRuntime without supplying production billing adapters. PgApp consequently uses defaultAdapters, which unconditionally selects the mock billing adapter without a webhookSecret. That adapter authenticates using its repository-known fallback secret. A forged subscription_created payload can select a valid paid plan and arbitrary subject ID; applyBillingWebhook subsequently writes the derived entitlement grants through the privileged service pool. The GitHub webhook has the same initialization defect, although its currently implemented effect is recording a forged delivery.

#### Severity

**High** — An attacker can grant paid capacity without payment, revoke billing grants when their subscription identifiers are known, and insert forged GitHub delivery records. This does not establish authority to mutate repositories at GitHub.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** An attacker can grant paid capacity without payment, revoke billing grants when their subscription identifiers are known, and insert forged GitHub delivery records. This does not establish authority to mutate repositories at GitHub.

#### Remediation

Fail closed on hosted webhook requests whenever their adapter is mock or disabled. Wire independently configured provider webhook secrets into supported production adapters before enabling those routes. Keep fixture webhook acceptance explicitly restricted to local/test runtimes, and verify that signatures made with repository fallback secrets cannot mutate a hosted-configured database.

<a id="finding-2"></a>

### [2] One runner can exhaust the shared gateway through unbounded retained events

| Field | Value |
| --- | --- |
| Severity | medium |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | A runner's event stream must not consume unbounded resources or impair unrelated tenants' control-plane availability. |
| CWE | CWE-770 |
| Affected lines | apps/edge/src/api.ts:254-279, apps/edge/src/events.ts:51-104, apps/edge/src/index.ts:26-33, apps/edge/src/index.ts:64-66 |

#### Summary

A valid runner can repeatedly submit large unique events or a very large batch, causing excessive memory retention or CPU work in the shared object and disrupting pairing, leases and other runners. Run state is not removed when its lease expires.

#### Root Cause

The events POST route accepts and parses an unrestricted events array after authorizing the runner's own run. normalizeBatch copies arbitrary payloads, and ingestEvents appends every new event to a retained array without payload-size, batch-size, cumulative-byte or event-count limits. Each insertion scans the existing array with some, making large batches quadratic. PairingHub stores every run in the same in-memory map, and all runner, pairing, lease and run requests use the single globally named Durable Object.

**apps/edge/src/api.ts** — `apps/edge/src/api.ts:254-279`

The event payload is retained directly as event.payload.

```
    const eventsMatch = url.pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
    if (eventsMatch?.[1] && request.method === 'POST') {
      const { binding } = await authorizeRunnerRun(request, ctx.env, ctx.store, eventsMatch[1]);
      const body = (await request.json()) as {
        runnerId?: string;
        projectId?: string;
        events: EventEnvelope[];
      };
      const existing = ctx.runs.get(binding.runId);
      if (
        existing &&
        (existing.runnerId !== binding.runnerId || existing.projectId !== binding.projectId)
      ) {
        throw new AuthError('not found', 404, 'NOT_FOUND');
      }
      const state = existing ?? {
        runId: binding.runId,
        runnerId: binding.runnerId,
        projectId: binding.projectId,
        cancelRequested: ctx.store.runCancels.get(binding.runId) === true,
        lastSequence: 0,
        events: [],
      };
      const result = ingestEvents(state, body.events);
      ctx.runs.set(binding.runId, state);
      return json(result, 200, cors);
```

**apps/edge/src/events.ts** — `apps/edge/src/events.ts:51-104`

The insertion loop performs state.events.some for each event and state.events.push for each new ID.

```
export function normalizeBatch(
  events: EventEnvelope[],
  context: { runId: string; runnerId: string; projectId: string },
): EventEnvelope[] {
  const seen = new Set<string>();
  const out: EventEnvelope[] = [];
  for (const event of events) {
    assertOutboundSafe(event);
    if (seen.has(event.eventId)) {
      continue;
    }
    seen.add(event.eventId);
    const next: EventEnvelope = {
      protocolVersion: event.protocolVersion,
      eventId: event.eventId || newUuidV4(),
      type: event.type,
      projectId: context.projectId,
      runId: context.runId,
      runnerId: context.runnerId,
      occurredAt: event.occurredAt,
      traceId: event.traceId || newUuidV4(),
      payload: event.payload,
    };
    if (event.sequence !== undefined) {
      next.sequence = event.sequence;
    }
    out.push(next);
  }
  return out;
}

export interface RunState {
  runId: string;
  runnerId: string;
  projectId: string;
  cancelRequested: boolean;
  lastSequence: number;
  events: EventEnvelope[];
}

export function ingestEvents(state: RunState, events: EventEnvelope[]): { acked: string[] } {
  const normalized = normalizeBatch(events, state);
  const acked: string[] = [];
  for (const event of normalized) {
    const existing = state.events.some((item) => item.eventId === event.eventId);
    if (!existing) {
      state.events.push(event);
      if (event.sequence !== undefined && event.sequence > state.lastSequence) {
        state.lastSequence = event.sequence;
      }
    }
    acked.push(event.eventId);
  }
  return { acked };
```

**apps/edge/src/index.ts** — `apps/edge/src/index.ts:26-33`

The shared runs map has no pruning operation in the reviewed gateway implementation.

```
    if (
      url.pathname.startsWith('/v1/pair') ||
      url.pathname.startsWith('/v1/runners') ||
      url.pathname.startsWith('/v1/leases') ||
      url.pathname.startsWith('/v1/runs')
    ) {
      const id = env.PAIRING_HUB.idFromName('global');
      return env.PAIRING_HUB.get(id).fetch(request);
```

**apps/edge/src/index.ts** — `apps/edge/src/index.ts:64-66`

All control-plane request prefixes route to PAIRING_HUB.idFromName('global').

```
export class PairingHub {
  private readonly store = new MemoryStore();
  private readonly runs = new Map<string, RunState>();
```

#### Validation

The events POST route accepts and parses an unrestricted events array after authorizing the runner's own run. normalizeBatch copies arbitrary payloads, and ingestEvents appends every new event to a retained array without payload-size, batch-size, cumulative-byte or event-count limits. Each insertion scans the existing array with some, making large batches quadratic. PairingHub stores every run in the same in-memory map, and all runner, pairing, lease and run requests use the single globally named Durable Object.

Validation method: Static source-to-sink validation and local regression tests of remediation

**apps/edge/src/api.ts** — `apps/edge/src/api.ts:254-279`

The event payload is retained directly as event.payload.

```
    const eventsMatch = url.pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
    if (eventsMatch?.[1] && request.method === 'POST') {
      const { binding } = await authorizeRunnerRun(request, ctx.env, ctx.store, eventsMatch[1]);
      const body = (await request.json()) as {
        runnerId?: string;
        projectId?: string;
        events: EventEnvelope[];
      };
      const existing = ctx.runs.get(binding.runId);
      if (
        existing &&
        (existing.runnerId !== binding.runnerId || existing.projectId !== binding.projectId)
      ) {
        throw new AuthError('not found', 404, 'NOT_FOUND');
      }
      const state = existing ?? {
        runId: binding.runId,
        runnerId: binding.runnerId,
        projectId: binding.projectId,
        cancelRequested: ctx.store.runCancels.get(binding.runId) === true,
        lastSequence: 0,
        events: [],
      };
      const result = ingestEvents(state, body.events);
      ctx.runs.set(binding.runId, state);
      return json(result, 200, cors);
```

**apps/edge/src/events.ts** — `apps/edge/src/events.ts:51-104`

The insertion loop performs state.events.some for each event and state.events.push for each new ID.

```
export function normalizeBatch(
  events: EventEnvelope[],
  context: { runId: string; runnerId: string; projectId: string },
): EventEnvelope[] {
  const seen = new Set<string>();
  const out: EventEnvelope[] = [];
  for (const event of events) {
    assertOutboundSafe(event);
    if (seen.has(event.eventId)) {
      continue;
    }
    seen.add(event.eventId);
    const next: EventEnvelope = {
      protocolVersion: event.protocolVersion,
      eventId: event.eventId || newUuidV4(),
      type: event.type,
      projectId: context.projectId,
      runId: context.runId,
      runnerId: context.runnerId,
      occurredAt: event.occurredAt,
      traceId: event.traceId || newUuidV4(),
      payload: event.payload,
    };
    if (event.sequence !== undefined) {
      next.sequence = event.sequence;
    }
    out.push(next);
  }
  return out;
}

export interface RunState {
  runId: string;
  runnerId: string;
  projectId: string;
  cancelRequested: boolean;
  lastSequence: number;
  events: EventEnvelope[];
}

export function ingestEvents(state: RunState, events: EventEnvelope[]): { acked: string[] } {
  const normalized = normalizeBatch(events, state);
  const acked: string[] = [];
  for (const event of normalized) {
    const existing = state.events.some((item) => item.eventId === event.eventId);
    if (!existing) {
      state.events.push(event);
      if (event.sequence !== undefined && event.sequence > state.lastSequence) {
        state.lastSequence = event.sequence;
      }
    }
    acked.push(event.eventId);
  }
  return { acked };
```

**apps/edge/src/index.ts** — `apps/edge/src/index.ts:26-33`

The shared runs map has no pruning operation in the reviewed gateway implementation.

```
    if (
      url.pathname.startsWith('/v1/pair') ||
      url.pathname.startsWith('/v1/runners') ||
      url.pathname.startsWith('/v1/leases') ||
      url.pathname.startsWith('/v1/runs')
    ) {
      const id = env.PAIRING_HUB.idFromName('global');
      return env.PAIRING_HUB.get(id).fetch(request);
```

**apps/edge/src/index.ts** — `apps/edge/src/index.ts:64-66`

All control-plane request prefixes route to PAIRING_HUB.idFromName('global').

```
export class PairingHub {
  private readonly store = new MemoryStore();
  private readonly runs = new Map<string, RunState>();
```

Assertions:
- The event payload is retained directly as event.payload.
- The insertion loop performs state.events.some for each event and state.events.push for each new ID.
- The shared runs map has no pruning operation in the reviewed gateway implementation.
- All control-plane request prefixes route to PAIRING_HUB.idFromName('global').

Limitations:
- The route correctly requires the assigned runner and an active claimed, unrevoked lease; arbitrary unauthenticated clients cannot use this attack path.
- Duplicate event IDs are suppressed and credential-shaped field names are rejected, but unique large events remain unrestricted.
- Any platform request-size ceiling would limit individual requests, not cumulative retained events across requests.

#### Dataflow

The canonical finding records the affected path at apps/edge/src/api.ts:254-279, apps/edge/src/events.ts:51-104, apps/edge/src/index.ts:26-33, apps/edge/src/index.ts:64-66, but no expanded source-to-sink narrative was recorded.

#### Reachability

The events POST route accepts and parses an unrestricted events array after authorizing the runner's own run. normalizeBatch copies arbitrary payloads, and ingestEvents appends every new event to a retained array without payload-size, batch-size, cumulative-byte or event-count limits. Each insertion scans the existing array with some, making large batches quadratic. PairingHub stores every run in the same in-memory map, and all runner, pairing, lease and run requests use the single globally named Durable Object.

#### Severity

**Medium** — A valid runner can repeatedly submit large unique events or a very large batch, causing excessive memory retention or CPU work in the shared object and disrupting pairing, leases and other runners. Run state is not removed when its lease expires.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** A valid runner can repeatedly submit large unique events or a very large batch, causing excessive memory retention or CPU work in the shared object and disrupting pairing, leases and other runners. Run state is not removed when its lease expires.

#### Remediation

Enforce bounded request bytes before JSON parsing, bounded event batches and payloads, and a cumulative retained-byte/event quota per run. Use an indexed ID set instead of repeated linear scans, expire completed/expired run state, and keep event-stream resource consumption isolated from the shared pairing and lease authority.

<a id="finding-3"></a>

### [3] Password recovery leaves previously issued Tanduna sessions valid

| Field | Value |
| --- | --- |
| Severity | medium |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Completing account recovery must retire prior application sessions that could belong to the party from whom the account is being recovered. |
| CWE | CWE-613 |
| Affected lines | apps/web/lib/supabase-auth-handlers.ts:123-146, packages/server/src/auth/supabase-provider.ts:184-189, packages/server/src/pg/auth.ts:798-819, packages/server/src/pg/sessions.ts:215-228, packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql:1888-1907, packages/db/migrations/0026_wave2_credential_and_admission_authority.sql:309-340, packages/server/src/auth/constants.ts:7-8 |

#### Summary

The stolen cookie continues authenticating the attacker after the victim successfully changes the password, for the remainder of its seven-day local session lifetime. Provider-side revocation alone cannot invalidate this independent application cookie.

#### Root Cause

handleSupabaseCallback calls the provider's updatePassword when newPassword is supplied, verifies the access token, and calls completeSupabaseSignIn. That method issues an additional local session without revoking prior sessions. Subsequent web authentication uses sessionUser and lookup_session_user against local session rows; it does not consult the changed provider password or provider session revocation. The final issue_session function only inserts a new session and refresh token.

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:123-146`

The recovery callback has no local session or refresh-token revocation operation.

```
export async function handleSupabaseCallback(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const body = await fields(request);
  try {
    const auth = client(options);
    const accessToken = body.accessToken ?? '';
    if (body.newPassword) await auth.updatePassword(accessToken, body.newPassword);
    const identity = await auth.verifyAccessToken(accessToken);
    const result = await app.completeSupabaseSignIn({
      identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const next = body.newPassword ? null : conversationReturnCookie(request.headers.get('cookie'));
    const response = sessionResponse(request, result, next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
```

**packages/server/src/auth/supabase-provider.ts** — `packages/server/src/auth/supabase-provider.ts:184-189`

completeSupabaseSignIn delegates directly to issueSessionTx after resolving the existing identity.

```
    async updatePassword(accessToken, password) {
      await call(
        '/user',
        { method: 'PUT', body: JSON.stringify({ password }) },
        accessToken,
      );
```

**packages/server/src/pg/auth.ts** — `packages/server/src/pg/auth.ts:798-819`

lookup_session_user accepts an existing matching local token while revoked_at is null and expires_at is in the future.

```
export async function completeSupabaseSignIn(
  ctx: PgContext,
  input: {
    identity: SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
  },
): Promise<AuthSessionResult> {
  const resolved = await resolveSupabaseIdentity(ctx, input.identity);
  const issued = await withService(ctx.servicePool, resolved.user.id, (tx) =>
    issueSessionTx(tx, resolved.user.id, {
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    }, resolved.decidedAt),
  );
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user: resolved.user,
    isNewUser: resolved.isNewUser,
    redirectTo: resolved.user.usernameClaimedAt == null ? '/auth/onboarding' : '/app',
  };
```

**packages/server/src/pg/sessions.ts** — `packages/server/src/pg/sessions.ts:215-228`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
export async function sessionUser(ctx: PgContext, token: string | null): Promise<User | null> {
  if (!token) return null;
  const user = await withActor(ctx.pool, null, (tx) => lookupSessionUser(tx, token));
  if (!user) return null;
  // Usage telemetry is best-effort. Isolating it prevents a contended session
  // row from aborting the already-authorized lookup transaction.
  try {
    await withActor(ctx.pool, null, (tx) =>
      tx.query('SELECT touch_session($1, $2)', [hashToken(token), now()]),
    );
  } catch {
    // Authentication succeeded; a missed touch is safe to retry later.
  }
  return user;
```

**packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql** — `packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql:1888-1907`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
CREATE OR REPLACE FUNCTION public.lookup_session_user(p_token text, p_now bigint)
RETURNS TABLE (
  id text, email text, username text, display_name text, bio text, locale text,
  is_platform_admin boolean, is_jam_host boolean, created_at bigint,
  username_claimed_at bigint, email_verified_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE s.token = pg_catalog.encode(
          public.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'), 'hex'
        )
    AND s.revoked_at IS NULL
    AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
$$;
```

**packages/db/migrations/0026_wave2_credential_and_admission_authority.sql** — `packages/db/migrations/0026_wave2_credential_and_admission_authority.sql:309-340`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
CREATE OR REPLACE FUNCTION public.issue_session(
  p_id text,p_user_id text,p_token text,p_created_at bigint,p_expires_at bigint,
  p_ip text,p_user_agent text,p_decided_at bigint,p_refresh_id text,
  p_refresh_token_hash text,p_refresh_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
  v_transferred_at bigint;
  v_transferred_xid bigint;
BEGIN
  IF session_user <> 'app_service' OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'session issue denied' USING ERRCODE='42501';
  END IF;
  SELECT u.transferred_at,u.transferred_xid INTO v_transferred_at,v_transferred_xid
    FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user does not exist' USING ERRCODE='23503'; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF p_decided_at IS NULL OR p_decided_at>v_now
     OR (v_transferred_at IS NOT NULL AND v_transferred_at>=p_decided_at
         AND (v_transferred_xid IS NULL
              OR v_transferred_xid<>pg_catalog.pg_current_xact_id()::text::bigint)) THEN
    RAISE EXCEPTION 'authorization predates an account transfer' USING ERRCODE='40001';
  END IF;
  INSERT INTO public.sessions(
    id,user_id,token,created_at,expires_at,revoked_at,last_used_at,
    reauthenticated_at,ip,user_agent
  ) VALUES (p_id,p_user_id,p_token,v_now,v_now+604800000,NULL,NULL,NULL,p_ip,p_user_agent);
  INSERT INTO public.refresh_tokens(id,session_id,token_hash,created_at,expires_at,consumed_at)
  VALUES(p_refresh_id,p_id,p_refresh_token_hash,v_now,v_now+2592000000,NULL);
```

**packages/server/src/auth/constants.ts** — `packages/server/src/auth/constants.ts:7-8`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
```

#### Validation

handleSupabaseCallback calls the provider's updatePassword when newPassword is supplied, verifies the access token, and calls completeSupabaseSignIn. That method issues an additional local session without revoking prior sessions. Subsequent web authentication uses sessionUser and lookup_session_user against local session rows; it does not consult the changed provider password or provider session revocation. The final issue_session function only inserts a new session and refresh token.

Validation method: Static source-to-sink validation and local regression tests of remediation

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:123-146`

The recovery callback has no local session or refresh-token revocation operation.

```
export async function handleSupabaseCallback(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const body = await fields(request);
  try {
    const auth = client(options);
    const accessToken = body.accessToken ?? '';
    if (body.newPassword) await auth.updatePassword(accessToken, body.newPassword);
    const identity = await auth.verifyAccessToken(accessToken);
    const result = await app.completeSupabaseSignIn({
      identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const next = body.newPassword ? null : conversationReturnCookie(request.headers.get('cookie'));
    const response = sessionResponse(request, result, next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
```

**packages/server/src/auth/supabase-provider.ts** — `packages/server/src/auth/supabase-provider.ts:184-189`

completeSupabaseSignIn delegates directly to issueSessionTx after resolving the existing identity.

```
    async updatePassword(accessToken, password) {
      await call(
        '/user',
        { method: 'PUT', body: JSON.stringify({ password }) },
        accessToken,
      );
```

**packages/server/src/pg/auth.ts** — `packages/server/src/pg/auth.ts:798-819`

lookup_session_user accepts an existing matching local token while revoked_at is null and expires_at is in the future.

```
export async function completeSupabaseSignIn(
  ctx: PgContext,
  input: {
    identity: SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
  },
): Promise<AuthSessionResult> {
  const resolved = await resolveSupabaseIdentity(ctx, input.identity);
  const issued = await withService(ctx.servicePool, resolved.user.id, (tx) =>
    issueSessionTx(tx, resolved.user.id, {
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    }, resolved.decidedAt),
  );
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user: resolved.user,
    isNewUser: resolved.isNewUser,
    redirectTo: resolved.user.usernameClaimedAt == null ? '/auth/onboarding' : '/app',
  };
```

**packages/server/src/pg/sessions.ts** — `packages/server/src/pg/sessions.ts:215-228`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
export async function sessionUser(ctx: PgContext, token: string | null): Promise<User | null> {
  if (!token) return null;
  const user = await withActor(ctx.pool, null, (tx) => lookupSessionUser(tx, token));
  if (!user) return null;
  // Usage telemetry is best-effort. Isolating it prevents a contended session
  // row from aborting the already-authorized lookup transaction.
  try {
    await withActor(ctx.pool, null, (tx) =>
      tx.query('SELECT touch_session($1, $2)', [hashToken(token), now()]),
    );
  } catch {
    // Authentication succeeded; a missed touch is safe to retry later.
  }
  return user;
```

**packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql** — `packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql:1888-1907`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
CREATE OR REPLACE FUNCTION public.lookup_session_user(p_token text, p_now bigint)
RETURNS TABLE (
  id text, email text, username text, display_name text, bio text, locale text,
  is_platform_admin boolean, is_jam_host boolean, created_at bigint,
  username_claimed_at bigint, email_verified_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.id, u.email, u.username, u.display_name, u.bio, u.locale,
         u.is_platform_admin, u.is_jam_host, u.created_at,
         u.username_claimed_at, u.email_verified_at
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE s.token = pg_catalog.encode(
          public.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'), 'hex'
        )
    AND s.revoked_at IS NULL
    AND s.expires_at > (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
$$;
```

**packages/db/migrations/0026_wave2_credential_and_admission_authority.sql** — `packages/db/migrations/0026_wave2_credential_and_admission_authority.sql:309-340`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
CREATE OR REPLACE FUNCTION public.issue_session(
  p_id text,p_user_id text,p_token text,p_created_at bigint,p_expires_at bigint,
  p_ip text,p_user_agent text,p_decided_at bigint,p_refresh_id text,
  p_refresh_token_hash text,p_refresh_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
  v_transferred_at bigint;
  v_transferred_xid bigint;
BEGIN
  IF session_user <> 'app_service' OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'session issue denied' USING ERRCODE='42501';
  END IF;
  SELECT u.transferred_at,u.transferred_xid INTO v_transferred_at,v_transferred_xid
    FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user does not exist' USING ERRCODE='23503'; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF p_decided_at IS NULL OR p_decided_at>v_now
     OR (v_transferred_at IS NOT NULL AND v_transferred_at>=p_decided_at
         AND (v_transferred_xid IS NULL
              OR v_transferred_xid<>pg_catalog.pg_current_xact_id()::text::bigint)) THEN
    RAISE EXCEPTION 'authorization predates an account transfer' USING ERRCODE='40001';
  END IF;
  INSERT INTO public.sessions(
    id,user_id,token,created_at,expires_at,revoked_at,last_used_at,
    reauthenticated_at,ip,user_agent
  ) VALUES (p_id,p_user_id,p_token,v_now,v_now+604800000,NULL,NULL,NULL,p_ip,p_user_agent);
  INSERT INTO public.refresh_tokens(id,session_id,token_hash,created_at,expires_at,consumed_at)
  VALUES(p_refresh_id,p_id,p_refresh_token_hash,v_now,v_now+2592000000,NULL);
```

**packages/server/src/auth/constants.ts** — `packages/server/src/auth/constants.ts:7-8`

The current database issue_session implementation inserts a seven-day session without updating older sessions.

```
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
```

Assertions:
- The recovery callback has no local session or refresh-token revocation operation.
- completeSupabaseSignIn delegates directly to issueSessionTx after resolving the existing identity.
- lookup_session_user accepts an existing matching local token while revoked_at is null and expires_at is in the future.
- The current database issue_session implementation inserts a seven-day session without updating older sessions.

Limitations:
- Explicit sign-out and revoke-other-sessions operations exist, but the password recovery path calls neither.
- The provider access token is verified; this finding does not bypass provider authentication.
- The application already uses hashed tokens, database-clock expiry and revocation checks. The missing operation is advancing that revocation state upon recovery.

#### Dataflow

The canonical finding records the affected path at apps/web/lib/supabase-auth-handlers.ts:123-146, packages/server/src/auth/supabase-provider.ts:184-189, packages/server/src/pg/auth.ts:798-819, packages/server/src/pg/sessions.ts:215-228, packages/db/migrations/0025_wave2_grant_and_definer_sweep.sql:1888-1907, packages/db/migrations/0026_wave2_credential_and_admission_authority.sql:309-340, packages/server/src/auth/constants.ts:7-8, but no expanded source-to-sink narrative was recorded.

#### Reachability

handleSupabaseCallback calls the provider's updatePassword when newPassword is supplied, verifies the access token, and calls completeSupabaseSignIn. That method issues an additional local session without revoking prior sessions. Subsequent web authentication uses sessionUser and lookup_session_user against local session rows; it does not consult the changed provider password or provider session revocation. The final issue_session function only inserts a new session and refresh token.

#### Severity

**Medium** — The stolen cookie continues authenticating the attacker after the victim successfully changes the password, for the remainder of its seven-day local session lifetime. Provider-side revocation alone cannot invalidate this independent application cookie.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** The stolen cookie continues authenticating the attacker after the victim successfully changes the password, for the remainder of its seven-day local session lifetime. Provider-side revocation alone cannot invalidate this independent application cookie.

#### Remediation

Introduce a trusted recovery completion operation that revokes prior local sessions and their refresh families before issuing the replacement session. Fence concurrent sign-in decisions against recovery, and fail visibly if the provider password changes but local revocation cannot be completed. Verify recovery using a second preexisting session and confirm that it immediately stops authenticating.

<a id="finding-4"></a>

### [4] Runner pairing sends the one-time pairing credential over unrestricted plaintext HTTP

| Field | Value |
| --- | --- |
| Severity | medium |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | The credential that authorizes enrollment of a runner must remain confidential in transit. |
| CWE | CWE-319 |
| Affected lines | crates/runner-cli/src/main.rs:80-95, crates/runner-cli/src/main.rs:134-147, crates/runner-cli/src/main.rs:158-174, apps/edge/src/api.ts:86-108, apps/edge/src/auth.ts:107-112, apps/edge/src/pairing.ts:77-115 |

#### Summary

An observer can consume the pending pairing invitation and obtain a runner credential associated with the invitation's owner. The operator's legitimate pairing attempt does not need to succeed for the code to be disclosed.

#### Root Cause

The Pair command places the supplied pairing code into JSON and passes it to the handwritten HTTP client. UrlParts accepts only http://, allows arbitrary hostnames, and post_json sends the body over a raw TcpStream. A captured code can be submitted to the gateway with the attacker's public key and matching bearer header; the gateway treats knowledge of that code as pairing authority.

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:80-95`

The client accepts only an http:// URL and does not restrict its destination to loopback.

```
            let identity = engine.start_pairing()?;
            let body = serde_json::json!({
                "code": code,
                "publicKeyHex": identity.public_key_hex(),
                "device": DeviceMetadata {
                    os: std::env::consts::OS.to_string(),
                    arch: std::env::consts::ARCH.to_string(),
                    runner_version: RUNNER_VERSION.to_string(),
                }
            });
            let gateway = gateway.expect("gateway checked");
            let response = http::post_json(
                &format!("{}/v1/pair/complete", gateway.trim_end_matches('/')),
                &body,
            )
            .await?;
```

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:134-147`

The code is serialized into the plaintext request body.

```
    pub async fn post_json(url: &str, body: &Value) -> Result<Value, Box<dyn std::error::Error>> {
        let parsed = UrlParts::parse(url)?;
        let payload = serde_json::to_vec(body)?;
        let request = format!(
            "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            parsed.path,
            parsed.host_header,
            payload.len()
        );
        let mut stream = TcpStream::connect((parsed.host.as_str(), parsed.port)).await?;
        stream.write_all(request.as_bytes()).await?;
        stream.write_all(&payload).await?;
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await?;
```

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:158-174`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
    impl UrlParts {
        fn parse(url: &str) -> Result<Self, Box<dyn std::error::Error>> {
            let rest = url
                .strip_prefix("http://")
                .ok_or("only http:// gateway URLs are supported by this CLI")?;
            let (hostport, path) = rest.split_once('/').unwrap_or((rest, "/"));
            let (host, port) = if let Some((h, p)) = hostport.split_once(':') {
                (h.to_string(), p.parse()?)
            } else {
                (hostport.to_string(), 80)
            };
            Ok(Self {
                host_header: hostport.to_string(),
                host,
                port,
                path: format!("/{path}"),
            })
```

**apps/edge/src/api.ts** — `apps/edge/src/api.ts:86-108`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
    if (request.method === 'POST' && url.pathname === '/v1/pair/complete') {
      const body = (await readJsonAfterAuth(request)) as {
        code?: string;
        publicKeyHex?: string;
        device?: { os: string; arch: string; runnerVersion: string };
      };
      await requireAuth(request, ctx.env, 'pairing', { pairingCode: body.code ?? '' });
      const completed = await completePairing(ctx.store, {
        code: body.code ?? '',
        publicKeyHex: body.publicKeyHex ?? '',
        device: body.device ?? { os: 'unknown', arch: 'unknown', runnerVersion: '0.0.0' },
        clientKey: clientKey(request),
      });
      ctx.store.putRunner({
        ...completed.credential,
        tokenHash: await hashRunnerToken(completed.runnerToken),
      });
      return json(
        {
          runnerId: completed.runnerId,
          runnerToken: completed.runnerToken,
          credential: completed.credential,
        },
```

**apps/edge/src/auth.ts** — `apps/edge/src/auth.ts:107-112`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
  if (scope === 'pairing') {
    const expected = options.pairingCode ?? '';
    if (!expected || !timingSafeEqual(normalizePairingCode(token), normalizePairingCode(expected))) {
      throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
    }
    return { kind: 'pairing', ownerId: 'pairing' };
```

**apps/edge/src/pairing.ts** — `apps/edge/src/pairing.ts:77-115`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
  const codeHash = await hashPairingCode(code);
  const record = store.getByCodeHash(codeHash);
  if (!record) {
    if (store.bumpRate(`fail:${input.clientKey}`, now) > MAX_FAILED_COMPLETES) {
      throw new PairingError('pairing rate limit exceeded', 429, 'RATE_LIMIT');
    }
    throw new PairingError('pairing code not found', 404, 'NOT_FOUND');
  }
  if (record.status !== 'PENDING') {
    throw new PairingError('pairing code already used', 409, 'CONFLICT');
  }
  if (Date.parse(record.expiresAt) <= now) {
    record.status = 'EXPIRED';
    store.put(record);
    throw new PairingError('pairing code expired', 410, 'EXPIRED');
  }
  if (!/^[0-9a-f]{64}$/i.test(input.publicKeyHex)) {
    throw new PairingError('invalid public key', 400, 'INVALID_INPUT');
  }

  const runnerId = newUuidV4();
  const runnerToken = randomHex(32);
  record.status = 'COMPLETED';
  record.runnerId = runnerId;
  record.publicKeyHex = input.publicKeyHex.toLowerCase();
  store.put(record);

  const credential: Omit<RunnerRecord, 'tokenHash'> = {
    runnerId,
    ownerId: record.ownerId,
    kind: record.kind,
    publicKeyHex: record.publicKeyHex,
    status: 'ONLINE',
    lastSeenAt: new Date(now).toISOString(),
    paused: false,
    createdAt: new Date(now).toISOString(),
  };
  void input.device;
  return { credential, runnerToken, runnerId };
```

#### Validation

The Pair command places the supplied pairing code into JSON and passes it to the handwritten HTTP client. UrlParts accepts only http://, allows arbitrary hostnames, and post_json sends the body over a raw TcpStream. A captured code can be submitted to the gateway with the attacker's public key and matching bearer header; the gateway treats knowledge of that code as pairing authority.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:80-95`

The client accepts only an http:// URL and does not restrict its destination to loopback.

```
            let identity = engine.start_pairing()?;
            let body = serde_json::json!({
                "code": code,
                "publicKeyHex": identity.public_key_hex(),
                "device": DeviceMetadata {
                    os: std::env::consts::OS.to_string(),
                    arch: std::env::consts::ARCH.to_string(),
                    runner_version: RUNNER_VERSION.to_string(),
                }
            });
            let gateway = gateway.expect("gateway checked");
            let response = http::post_json(
                &format!("{}/v1/pair/complete", gateway.trim_end_matches('/')),
                &body,
            )
            .await?;
```

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:134-147`

The code is serialized into the plaintext request body.

```
    pub async fn post_json(url: &str, body: &Value) -> Result<Value, Box<dyn std::error::Error>> {
        let parsed = UrlParts::parse(url)?;
        let payload = serde_json::to_vec(body)?;
        let request = format!(
            "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            parsed.path,
            parsed.host_header,
            payload.len()
        );
        let mut stream = TcpStream::connect((parsed.host.as_str(), parsed.port)).await?;
        stream.write_all(request.as_bytes()).await?;
        stream.write_all(&payload).await?;
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await?;
```

**crates/runner-cli/src/main.rs** — `crates/runner-cli/src/main.rs:158-174`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
    impl UrlParts {
        fn parse(url: &str) -> Result<Self, Box<dyn std::error::Error>> {
            let rest = url
                .strip_prefix("http://")
                .ok_or("only http:// gateway URLs are supported by this CLI")?;
            let (hostport, path) = rest.split_once('/').unwrap_or((rest, "/"));
            let (host, port) = if let Some((h, p)) = hostport.split_once(':') {
                (h.to_string(), p.parse()?)
            } else {
                (hostport.to_string(), 80)
            };
            Ok(Self {
                host_header: hostport.to_string(),
                host,
                port,
                path: format!("/{path}"),
            })
```

**apps/edge/src/api.ts** — `apps/edge/src/api.ts:86-108`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
    if (request.method === 'POST' && url.pathname === '/v1/pair/complete') {
      const body = (await readJsonAfterAuth(request)) as {
        code?: string;
        publicKeyHex?: string;
        device?: { os: string; arch: string; runnerVersion: string };
      };
      await requireAuth(request, ctx.env, 'pairing', { pairingCode: body.code ?? '' });
      const completed = await completePairing(ctx.store, {
        code: body.code ?? '',
        publicKeyHex: body.publicKeyHex ?? '',
        device: body.device ?? { os: 'unknown', arch: 'unknown', runnerVersion: '0.0.0' },
        clientKey: clientKey(request),
      });
      ctx.store.putRunner({
        ...completed.credential,
        tokenHash: await hashRunnerToken(completed.runnerToken),
      });
      return json(
        {
          runnerId: completed.runnerId,
          runnerToken: completed.runnerToken,
          credential: completed.credential,
        },
```

**apps/edge/src/auth.ts** — `apps/edge/src/auth.ts:107-112`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
  if (scope === 'pairing') {
    const expected = options.pairingCode ?? '';
    if (!expected || !timingSafeEqual(normalizePairingCode(token), normalizePairingCode(expected))) {
      throw new AuthError('unauthorized', 401, 'UNAUTHORIZED');
    }
    return { kind: 'pairing', ownerId: 'pairing' };
```

**apps/edge/src/pairing.ts** — `apps/edge/src/pairing.ts:77-115`

Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

```
  const codeHash = await hashPairingCode(code);
  const record = store.getByCodeHash(codeHash);
  if (!record) {
    if (store.bumpRate(`fail:${input.clientKey}`, now) > MAX_FAILED_COMPLETES) {
      throw new PairingError('pairing rate limit exceeded', 429, 'RATE_LIMIT');
    }
    throw new PairingError('pairing code not found', 404, 'NOT_FOUND');
  }
  if (record.status !== 'PENDING') {
    throw new PairingError('pairing code already used', 409, 'CONFLICT');
  }
  if (Date.parse(record.expiresAt) <= now) {
    record.status = 'EXPIRED';
    store.put(record);
    throw new PairingError('pairing code expired', 410, 'EXPIRED');
  }
  if (!/^[0-9a-f]{64}$/i.test(input.publicKeyHex)) {
    throw new PairingError('invalid public key', 400, 'INVALID_INPUT');
  }

  const runnerId = newUuidV4();
  const runnerToken = randomHex(32);
  record.status = 'COMPLETED';
  record.runnerId = runnerId;
  record.publicKeyHex = input.publicKeyHex.toLowerCase();
  store.put(record);

  const credential: Omit<RunnerRecord, 'tokenHash'> = {
    runnerId,
    ownerId: record.ownerId,
    kind: record.kind,
    publicKeyHex: record.publicKeyHex,
    status: 'ONLINE',
    lastSeenAt: new Date(now).toISOString(),
    paused: false,
    createdAt: new Date(now).toISOString(),
  };
  void input.device;
  return { credential, runnerToken, runnerId };
```

Assertions:
- The client accepts only an http:// URL and does not restrict its destination to loopback.
- The code is serialized into the plaintext request body.
- Successful gateway pairing returns a runnerToken after binding the supplied public key to the invitation owner.

Limitations:
- The documented gateway example is loopback and offline pairing has no network exposure.
- Pairing codes are random, expire after ten minutes and are single-use; an observer receiving the actual code does not need to guess it.
- The current CLI also omits the bearer header expected by the gateway, so its normal online pairing request is rejected. That does not prevent transmission or malicious reuse of the exposed body credential.

#### Dataflow

The canonical finding records the affected path at crates/runner-cli/src/main.rs:80-95, crates/runner-cli/src/main.rs:134-147, crates/runner-cli/src/main.rs:158-174, apps/edge/src/api.ts:86-108, apps/edge/src/auth.ts:107-112, apps/edge/src/pairing.ts:77-115, but no expanded source-to-sink narrative was recorded.

#### Reachability

The Pair command places the supplied pairing code into JSON and passes it to the handwritten HTTP client. UrlParts accepts only http://, allows arbitrary hostnames, and post_json sends the body over a raw TcpStream. A captured code can be submitted to the gateway with the attacker's public key and matching bearer header; the gateway treats knowledge of that code as pairing authority.

#### Severity

**Medium** — An observer can consume the pending pairing invitation and obtain a runner credential associated with the invitation's owner. The operator's legitimate pairing attempt does not need to succeed for the code to be disclosed.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** An observer can consume the pending pairing invitation and obtain a runner credential associated with the invitation's owner. The operator's legitimate pairing attempt does not need to succeed for the code to be disclosed.

#### Remediation

Until a certificate-validating HTTPS client is implemented, reject all non-loopback gateway destinations before sending any pairing data. When online pairing is supported, require HTTPS outside explicit loopback development and send the gateway's required authentication header.

<a id="finding-5"></a>

### [5] Unbound authentication callback permits login CSRF and silent account replacement

| Field | Value |
| --- | --- |
| Severity | medium |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | The browser must not establish or replace a Tanduna session with an attacker-selected account without a browser-bound attempt or informed account confirmation. |
| CWE | CWE-352 |
| Affected lines | apps/web/components/tanduna/AuthContract.tsx:316-333, apps/web/components/tanduna/AuthCallback.tsx:49-84, apps/web/app/auth/callback/page.tsx:19-31, apps/web/lib/supabase-auth-handlers.ts:123-146, apps/web/lib/supabase-auth-handlers.ts:51-58 |

#### Summary

A crafted /auth/callback#access_token=\<attacker-token\> URL silently signs the victim into the attacker account, replacing any existing Tanduna cookie. Subsequent work or account-linking actions can be attributed to the attacker account. Theft of the original victim session or private repositories was not established.

#### Root Cause

readCallbackParams accepts access_token from the URL fragment or query. CallbackPage always mounts AuthCallback, which automatically posts that token to the same-origin callback endpoint unless the URL is labeled recovery. The endpoint verifies the token and issues mp_session without an initiation binding or existing-actor comparison. The site's own JavaScript generates the POST, satisfying Origin validation after attacker-directed navigation.

**apps/web/components/tanduna/AuthContract.tsx** — `apps/web/components/tanduna/AuthContract.tsx:316-333`

readCallbackParams selects fragment.get(name) ?? query.get(name).

```
export function readCallbackParams(search: string, hash: string): CallbackParams {
  const fragment = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const pick = (name: string) => fragment.get(name) ?? query.get(name);

  const error = pick('error');
  const errorCode = pick('error_code');
  const description = pick('error_description');
  if (error || errorCode) {
    const text = `${errorCode ?? ''} ${description ?? ''} ${error ?? ''}`.toLowerCase();
    return {
      kind: 'failed',
      expired: text.includes('expired') || text.includes('otp_expired') || text.includes('invalid') || text.includes('used'),
      description,
    };
  }
  const accessToken = pick('access_token');
  if (accessToken) return { kind: 'tokens', accessToken, type: pick('type') };
```

**apps/web/components/tanduna/AuthCallback.tsx** — `apps/web/components/tanduna/AuthCallback.tsx:49-84`

AuthCallback automatically calls postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).

```
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params: CallbackParams = readCallbackParams(window.location.search, window.location.hash);
    // Tokens and codes do not belong in the address bar or in history once read.
    if (params.kind !== 'empty') {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (params.kind === 'failed') {
      setPhase({ kind: 'link-failed', expired: params.expired, description: params.description });
      return;
    }
    if (params.kind === 'code') {
      setPhase({ kind: 'code-unsupported' });
      return;
    }
    if (params.kind === 'empty') {
      setPhase({ kind: 'empty' });
      return;
    }
    if (params.type === 'recovery') {
      setPhase({ kind: 'recovery', accessToken: params.accessToken });
      return;
    }
    setPhase({ kind: 'working' });
    void postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).then((outcome) => {
      if (outcome.kind === 'navigate') {
        window.location.assign(outcome.to);
        return;
      }
      if (outcome.kind === 'error') {
        setPhase({ kind: 'failed', outcome });
        return;
      }
      // The server accepted but named no destination: the ordinary signed-in home.
      window.location.assign(DEFAULT_AFTER_AUTH);
```

**apps/web/app/auth/callback/page.tsx** — `apps/web/app/auth/callback/page.tsx:19-31`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
export default async function CallbackPage() {
  const next = conversationReturnPath((await cookies()).get(CONVERSATION_RETURN_COOKIE)?.value);
  return (
    <AuthShell
      title="Finishing sign-in"
      lede="This page completes a GitHub sign-in, an email confirmation or a password recovery link."
      footer={
        <div>
          Stuck? <Link href={authReturnEntry('/auth/sign-in', next)}>Return to sign in</Link>{next ? <form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form> : null}
        </div>
      }
    >
      <AuthCallback nextPath={next} />
```

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:123-146`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
export async function handleSupabaseCallback(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const body = await fields(request);
  try {
    const auth = client(options);
    const accessToken = body.accessToken ?? '';
    if (body.newPassword) await auth.updatePassword(accessToken, body.newPassword);
    const identity = await auth.verifyAccessToken(accessToken);
    const result = await app.completeSupabaseSignIn({
      identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const next = body.newPassword ? null : conversationReturnCookie(request.headers.get('cookie'));
    const response = sessionResponse(request, result, next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
```

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:51-58`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
function sessionResponse(request: Request, result: AuthSessionResult, next?: unknown): NextResponse {
  const redirectTo = afterAuthDestination(result.user, next, result.redirectTo);
  const wantsJson = (request.headers.get('content-type') ?? '').includes('application/json');
  const response = wantsJson
    ? NextResponse.json({ status: 'signed_in', user: result.user, redirectTo })
    : new NextResponse(null, { status: 303, headers: { Location: redirectTo } });
  response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return response;
```

#### Validation

readCallbackParams accepts access_token from the URL fragment or query. CallbackPage always mounts AuthCallback, which automatically posts that token to the same-origin callback endpoint unless the URL is labeled recovery. The endpoint verifies the token and issues mp_session without an initiation binding or existing-actor comparison. The site's own JavaScript generates the POST, satisfying Origin validation after attacker-directed navigation.

Validation method: Static source-to-sink validation and local regression tests of remediation

**apps/web/components/tanduna/AuthContract.tsx** — `apps/web/components/tanduna/AuthContract.tsx:316-333`

readCallbackParams selects fragment.get(name) ?? query.get(name).

```
export function readCallbackParams(search: string, hash: string): CallbackParams {
  const fragment = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const pick = (name: string) => fragment.get(name) ?? query.get(name);

  const error = pick('error');
  const errorCode = pick('error_code');
  const description = pick('error_description');
  if (error || errorCode) {
    const text = `${errorCode ?? ''} ${description ?? ''} ${error ?? ''}`.toLowerCase();
    return {
      kind: 'failed',
      expired: text.includes('expired') || text.includes('otp_expired') || text.includes('invalid') || text.includes('used'),
      description,
    };
  }
  const accessToken = pick('access_token');
  if (accessToken) return { kind: 'tokens', accessToken, type: pick('type') };
```

**apps/web/components/tanduna/AuthCallback.tsx** — `apps/web/components/tanduna/AuthCallback.tsx:49-84`

AuthCallback automatically calls postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).

```
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params: CallbackParams = readCallbackParams(window.location.search, window.location.hash);
    // Tokens and codes do not belong in the address bar or in history once read.
    if (params.kind !== 'empty') {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (params.kind === 'failed') {
      setPhase({ kind: 'link-failed', expired: params.expired, description: params.description });
      return;
    }
    if (params.kind === 'code') {
      setPhase({ kind: 'code-unsupported' });
      return;
    }
    if (params.kind === 'empty') {
      setPhase({ kind: 'empty' });
      return;
    }
    if (params.type === 'recovery') {
      setPhase({ kind: 'recovery', accessToken: params.accessToken });
      return;
    }
    setPhase({ kind: 'working' });
    void postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).then((outcome) => {
      if (outcome.kind === 'navigate') {
        window.location.assign(outcome.to);
        return;
      }
      if (outcome.kind === 'error') {
        setPhase({ kind: 'failed', outcome });
        return;
      }
      // The server accepted but named no destination: the ordinary signed-in home.
      window.location.assign(DEFAULT_AFTER_AUTH);
```

**apps/web/app/auth/callback/page.tsx** — `apps/web/app/auth/callback/page.tsx:19-31`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
export default async function CallbackPage() {
  const next = conversationReturnPath((await cookies()).get(CONVERSATION_RETURN_COOKIE)?.value);
  return (
    <AuthShell
      title="Finishing sign-in"
      lede="This page completes a GitHub sign-in, an email confirmation or a password recovery link."
      footer={
        <div>
          Stuck? <Link href={authReturnEntry('/auth/sign-in', next)}>Return to sign in</Link>{next ? <form action={cancelConversationReturn}><button type="submit" className="td-link">Continue without returning</button></form> : null}
        </div>
      }
    >
      <AuthCallback nextPath={next} />
```

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:123-146`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
export async function handleSupabaseCallback(
  request: Request,
  app: AppContract,
  persist: (app: AppContract) => Promise<void>,
  options: HandlerOptions = {},
): Promise<Response> {
  const originError = assertRequestOrigin(request);
  if (originError) return originError;
  const body = await fields(request);
  try {
    const auth = client(options);
    const accessToken = body.accessToken ?? '';
    if (body.newPassword) await auth.updatePassword(accessToken, body.newPassword);
    const identity = await auth.verifyAccessToken(accessToken);
    const result = await app.completeSupabaseSignIn({
      identity,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent'),
    });
    await persist(app);
    const next = body.newPassword ? null : conversationReturnCookie(request.headers.get('cookie'));
    const response = sessionResponse(request, result, next);
    response.cookies.set(CONVERSATION_RETURN_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
    return response;
```

**apps/web/lib/supabase-auth-handlers.ts** — `apps/web/lib/supabase-auth-handlers.ts:51-58`

The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

```
function sessionResponse(request: Request, result: AuthSessionResult, next?: unknown): NextResponse {
  const redirectTo = afterAuthDestination(result.user, next, result.redirectTo);
  const wantsJson = (request.headers.get('content-type') ?? '').includes('application/json');
  const response = wantsJson
    ? NextResponse.json({ status: 'signed_in', user: result.user, redirectTo })
    : new NextResponse(null, { status: 303, headers: { Location: redirectTo } });
  response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return response;
```

Assertions:
- readCallbackParams selects fragment.get(name) ?? query.get(name).
- AuthCallback automatically calls postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).
- The callback handler calls completeSupabaseSignIn and sessionResponse sets the cookie.

Limitations:
- Provider verification prevents arbitrary identity forgery; the attack uses a valid attacker-owned token.
- Origin validation exists but the site's callback JavaScript generates the request.
- Recovery asks for a new password; ordinary callbacks do not ask for account confirmation.
- Email confirmation/recovery legitimately support cross-browser links, so a blanket initiation-cookie requirement would break supported behavior.

#### Dataflow

The canonical finding records the affected path at apps/web/components/tanduna/AuthContract.tsx:316-333, apps/web/components/tanduna/AuthCallback.tsx:49-84, apps/web/app/auth/callback/page.tsx:19-31, apps/web/lib/supabase-auth-handlers.ts:123-146, apps/web/lib/supabase-auth-handlers.ts:51-58, but no expanded source-to-sink narrative was recorded.

#### Reachability

readCallbackParams accepts access_token from the URL fragment or query. CallbackPage always mounts AuthCallback, which automatically posts that token to the same-origin callback endpoint unless the URL is labeled recovery. The endpoint verifies the token and issues mp_session without an initiation binding or existing-actor comparison. The site's own JavaScript generates the POST, satisfying Origin validation after attacker-directed navigation.

#### Severity

**Medium** — A crafted /auth/callback#access_token=\<attacker-token\> URL silently signs the victim into the attacker account, replacing any existing Tanduna cookie. Subsequent work or account-linking actions can be attributed to the attacker account. Theft of the original victim session or private repositories was not established.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** A crafted /auth/callback#access_token=\<attacker-token\> URL silently signs the victim into the attacker account, replacing any existing Tanduna cookie. Subsequent work or account-linking actions can be attributed to the attacker account. Theft of the original victim session or private repositories was not established.

#### Remediation

Use browser-bound authorization-code/PKCE for initiated OAuth. For unbound email callbacks, verify the token server-side and explicitly confirm the verified account before issuing or replacing a session. Do not trust URL type as provenance. Test unsolicited tokens, existing-account replacement, initiated login, and legitimate cross-browser email flows.

<a id="finding-6"></a>

### [6] Rust lease claims ignore claim and execution deadlines

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Expired execution credential to active runner authority. |
| CWE | CWE-613 |
| Affected lines | crates/runner-core/src/engine.rs:252-318, crates/runner-core/src/error.rs:19-20 |

#### Summary

A delivery first presented after its claim window or execution expiry is accepted and receives a fresh execution budget.

#### Root Cause

claim_lease checks revoked, replay, runner identity, token/hash and manifest, but never parses or compares claim_by or expires_at. It starts a new local runtime clock at now_unix.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:252-318`

Complete claim path contains no deadline validation; started_at_unix is initialized to now_unix().

```
    pub fn claim_lease(&mut self, delivery: &LeaseDelivery) -> Result<Signed<LeaseClaim>> {
        self.ensure_not_revoked()?;
        let lease = &delivery.lease;
        if lease.claimed
            || self.claimed_lease_ids.contains(&lease.lease_id)
            || self.claimed_token_hashes.contains(&lease.token_hash)
        {
            return Err(CoreError::LeaseReplay);
        }
        self.ensure_can_accept_work()?;
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let signing_key = identity.signing_key().clone();
        if lease.runner_id != identity.stored.runner_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        if lease.revoked {
            return Err(CoreError::LeaseRevoked);
        }
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
        let sandbox = SandboxPolicy::from_manifest(
            self.run_workspace(&lease.run_id),
            &delivery.signed_manifest.payload,
        )?;
        sandbox.assert_no_production_secrets()?;

        self.claimed_lease_ids.insert(lease.lease_id.clone());
        self.claimed_token_hashes.insert(lease.token_hash.clone());
        // Never persist the raw token; only hashes are stored.
        debug_assert!(!self.claimed_token_hashes.contains(token.reveal()));

        self.machine.transition(RunnerStatus::Busy)?;
        self.current_run = Some(ActiveRun {
            run_id: lease.run_id.clone(),
            lease_id: lease.lease_id.clone(),
            project_id: delivery.signed_manifest.payload.project_id.clone(),
            status: RunStatus::Leased,
            phase: RunPhase::LeaseReceived,
            started_at_unix: now_unix(),
            max_wall_clock_seconds: delivery.signed_manifest.payload.max_wall_clock_seconds,
            manifest_digest: digest,
            cancel_requested: false,
            last_checkpoint: None,
            completion: None,
        });
        self.emit(
            "lease_claimed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "lease_id": lease.lease_id,
                "run_id": lease.run_id,
                "token_hash": lease.token_hash,
            }),
        )?;
        self.write_manifest(&delivery.signed_manifest.payload)?;
        self.save()?;
        let claim = LeaseClaim::new(lease, &token)?;
        Ok(Signed::sign(claim, &signing_key)?)
```

**crates/runner-core/src/error.rs** — `crates/runner-core/src/error.rs:19-20`

LeaseExpired exists but has no caller in the reviewed Rust sources.

```
    #[error("lease expired or claim window closed")]
    LeaseExpired,
```

#### Validation

claim_lease checks revoked, replay, runner identity, token/hash and manifest, but never parses or compares claim_by or expires_at. It starts a new local runtime clock at now_unix.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:252-318`

Complete claim path contains no deadline validation; started_at_unix is initialized to now_unix().

```
    pub fn claim_lease(&mut self, delivery: &LeaseDelivery) -> Result<Signed<LeaseClaim>> {
        self.ensure_not_revoked()?;
        let lease = &delivery.lease;
        if lease.claimed
            || self.claimed_lease_ids.contains(&lease.lease_id)
            || self.claimed_token_hashes.contains(&lease.token_hash)
        {
            return Err(CoreError::LeaseReplay);
        }
        self.ensure_can_accept_work()?;
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let signing_key = identity.signing_key().clone();
        if lease.runner_id != identity.stored.runner_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        if lease.revoked {
            return Err(CoreError::LeaseRevoked);
        }
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
        let sandbox = SandboxPolicy::from_manifest(
            self.run_workspace(&lease.run_id),
            &delivery.signed_manifest.payload,
        )?;
        sandbox.assert_no_production_secrets()?;

        self.claimed_lease_ids.insert(lease.lease_id.clone());
        self.claimed_token_hashes.insert(lease.token_hash.clone());
        // Never persist the raw token; only hashes are stored.
        debug_assert!(!self.claimed_token_hashes.contains(token.reveal()));

        self.machine.transition(RunnerStatus::Busy)?;
        self.current_run = Some(ActiveRun {
            run_id: lease.run_id.clone(),
            lease_id: lease.lease_id.clone(),
            project_id: delivery.signed_manifest.payload.project_id.clone(),
            status: RunStatus::Leased,
            phase: RunPhase::LeaseReceived,
            started_at_unix: now_unix(),
            max_wall_clock_seconds: delivery.signed_manifest.payload.max_wall_clock_seconds,
            manifest_digest: digest,
            cancel_requested: false,
            last_checkpoint: None,
            completion: None,
        });
        self.emit(
            "lease_claimed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "lease_id": lease.lease_id,
                "run_id": lease.run_id,
                "token_hash": lease.token_hash,
            }),
        )?;
        self.write_manifest(&delivery.signed_manifest.payload)?;
        self.save()?;
        let claim = LeaseClaim::new(lease, &token)?;
        Ok(Signed::sign(claim, &signing_key)?)
```

**crates/runner-core/src/error.rs** — `crates/runner-core/src/error.rs:19-20`

LeaseExpired exists but has no caller in the reviewed Rust sources.

```
    #[error("lease expired or claim window closed")]
    LeaseExpired,
```

Limitations:
- The edge claimLease implementation enforces deadlines correctly. The Rust core does not invoke it. Exact previously claimed delivery IDs/hashes remain rejected.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:252-318, crates/runner-core/src/error.rs:19-20, but no expanded source-to-sink narrative was recorded.

#### Reachability

claim_lease checks revoked, replay, runner identity, token/hash and manifest, but never parses or compares claim_by or expires_at. It starts a new local runtime clock at now_unix.

#### Severity

**Low** — A delivery first presented after its claim window or execution expiry is accepted and receives a fresh execution budget. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** A delivery first presented after its claim window or execution expiry is accepted and receives a fresh execution budget.

#### Remediation

Validate authenticated deadlines against an injected clock before state changes or filesystem writes; reject malformed or expired timestamps. Bound execution by the authenticated remaining runtime rather than restarting it.

<a id="finding-7"></a>

### [7] Unvalidated run IDs escape the runner directory before sandbox validation

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Protocol identifier to local filesystem path. |
| CWE | CWE-22 |
| Affected lines | crates/runner-core/src/engine.rs:293-315, crates/runner-core/src/engine.rs:660-676, crates/runner-core/src/engine.rs:685-703 |

#### Summary

An absolute run ID replaces the intended path prefix; parent components escape it. The core creates directories and writes or overwrites metadata/manifest.json outside the runner home. Execution additionally creates a worktree marker outside the home. This occurs before the later validate_path('.') call.

#### Root Cause

claim_lease copies lease.run_id into ActiveRun, then write_manifest joins that string beneath home/runs and writes metadata/manifest.json. prepare_workspace independently uses the same unchecked run ID.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:293-315`

run_id: lease.run_id.clone(); self.write_manifest(&delivery.signed_manifest.payload)?

```
        self.current_run = Some(ActiveRun {
            run_id: lease.run_id.clone(),
            lease_id: lease.lease_id.clone(),
            project_id: delivery.signed_manifest.payload.project_id.clone(),
            status: RunStatus::Leased,
            phase: RunPhase::LeaseReceived,
            started_at_unix: now_unix(),
            max_wall_clock_seconds: delivery.signed_manifest.payload.max_wall_clock_seconds,
            manifest_digest: digest,
            cancel_requested: false,
            last_checkpoint: None,
            completion: None,
        });
        self.emit(
            "lease_claimed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "lease_id": lease.lease_id,
                "run_id": lease.run_id,
                "token_hash": lease.token_hash,
            }),
        )?;
        self.write_manifest(&delivery.signed_manifest.payload)?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:660-676`

self.home.join("runs").join(run_id); join(&r.run_id).join("metadata"); fs::write(&path, json)

```
    fn run_workspace(&self, run_id: &str) -> PathBuf {
        self.home.join("runs").join(run_id).join("worktree")
    }

    fn write_manifest(&self, manifest: &ExecutionManifest) -> Result<()> {
        let dir = self.home.join("runs").join(&manifest.accepted_pledge_id);
        // Use run id if available
        let dir = self
            .current_run
            .as_ref()
            .map(|r| self.home.join("runs").join(&r.run_id).join("metadata"))
            .unwrap_or(dir);
        fs::create_dir_all(&dir).map_err(|e| CoreError::Io(e.to_string()))?;
        let path = dir.join("manifest.json");
        let json =
            serde_json::to_string_pretty(manifest).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(&path, json).map_err(|e| CoreError::Io(e.to_string()))?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:685-703`

prepare_workspace creates and writes under self.run_workspace(&run_id)

```
    fn prepare_workspace(&self, manifest: &ExecutionManifest) -> Result<PathBuf> {
        let run_id = self
            .current_run
            .as_ref()
            .map(|r| r.run_id.clone())
            .unwrap_or_else(new_uuid_v4);
        let workspace = self.run_workspace(&run_id);
        fs::create_dir_all(&workspace).map_err(|e| CoreError::Io(e.to_string()))?;
        let marker = workspace.join(".multiplayer-workspace");
        fs::write(
            marker,
            format!(
                "repository={}\nbase_sha={}\nmanifest={}\n",
                manifest.repository.slug(),
                manifest.base_sha,
                manifest.manifest_id
            ),
        )
        .map_err(|e| CoreError::Io(e.to_string()))?;
```

#### Validation

claim_lease copies lease.run_id into ActiveRun, then write_manifest joins that string beneath home/runs and writes metadata/manifest.json. prepare_workspace independently uses the same unchecked run ID.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:293-315`

run_id: lease.run_id.clone(); self.write_manifest(&delivery.signed_manifest.payload)?

```
        self.current_run = Some(ActiveRun {
            run_id: lease.run_id.clone(),
            lease_id: lease.lease_id.clone(),
            project_id: delivery.signed_manifest.payload.project_id.clone(),
            status: RunStatus::Leased,
            phase: RunPhase::LeaseReceived,
            started_at_unix: now_unix(),
            max_wall_clock_seconds: delivery.signed_manifest.payload.max_wall_clock_seconds,
            manifest_digest: digest,
            cancel_requested: false,
            last_checkpoint: None,
            completion: None,
        });
        self.emit(
            "lease_claimed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "lease_id": lease.lease_id,
                "run_id": lease.run_id,
                "token_hash": lease.token_hash,
            }),
        )?;
        self.write_manifest(&delivery.signed_manifest.payload)?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:660-676`

self.home.join("runs").join(run_id); join(&r.run_id).join("metadata"); fs::write(&path, json)

```
    fn run_workspace(&self, run_id: &str) -> PathBuf {
        self.home.join("runs").join(run_id).join("worktree")
    }

    fn write_manifest(&self, manifest: &ExecutionManifest) -> Result<()> {
        let dir = self.home.join("runs").join(&manifest.accepted_pledge_id);
        // Use run id if available
        let dir = self
            .current_run
            .as_ref()
            .map(|r| self.home.join("runs").join(&r.run_id).join("metadata"))
            .unwrap_or(dir);
        fs::create_dir_all(&dir).map_err(|e| CoreError::Io(e.to_string()))?;
        let path = dir.join("manifest.json");
        let json =
            serde_json::to_string_pretty(manifest).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(&path, json).map_err(|e| CoreError::Io(e.to_string()))?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:685-703`

prepare_workspace creates and writes under self.run_workspace(&run_id)

```
    fn prepare_workspace(&self, manifest: &ExecutionManifest) -> Result<PathBuf> {
        let run_id = self
            .current_run
            .as_ref()
            .map(|r| r.run_id.clone())
            .unwrap_or_else(new_uuid_v4);
        let workspace = self.run_workspace(&run_id);
        fs::create_dir_all(&workspace).map_err(|e| CoreError::Io(e.to_string()))?;
        let marker = workspace.join(".multiplayer-workspace");
        fs::write(
            marker,
            format!(
                "repository={}\nbase_sha={}\nmanifest={}\n",
                manifest.repository.slug(),
                manifest.base_sha,
                manifest.manifest_id
            ),
        )
        .map_err(|e| CoreError::Io(e.to_string()))?;
```

Limitations:
- Output filenames have fixed suffixes; this is not arbitrary-content writing to any chosen filename. The later sandbox check treats the already escaped workspace as its root. Current executable entry points generate local UUIDs; the vulnerable boundary is the public core API.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:293-315, crates/runner-core/src/engine.rs:660-676, crates/runner-core/src/engine.rs:685-703, but no expanded source-to-sink narrative was recorded.

#### Reachability

claim_lease copies lease.run_id into ActiveRun, then write_manifest joins that string beneath home/runs and writes metadata/manifest.json. prepare_workspace independently uses the same unchecked run ID.

#### Severity

**Low** — An absolute run ID replaces the intended path prefix; parent components escape it. The core creates directories and writes or overwrites metadata/manifest.json outside the runner home. Execution additionally creates a worktree marker outside the home. This occurs before the later validate_path('.') call. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** An absolute run ID replaces the intended path prefix; parent components escape it. The core creates directories and writes or overwrites metadata/manifest.json outside the runner home. Execution additionally creates a worktree marker outside the home. This occurs before the later validate_path('.') call.

#### Remediation

Parse run IDs into a strict identifier type before any mutation or I/O, reject absolute paths and separators, and verify filesystem containment using symlink-safe operations. Apply the same invariant to metadata and workspace construction.

<a id="finding-8"></a>

### [8] Execution uses an unverified replacement manifest after claiming a lease

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Immutable approved manifest to adapter execution. |
| CWE | CWE-345 |
| Affected lines | crates/runner-core/src/engine.rs:333-359, crates/runner-core/src/engine.rs:562-567, packages/runner-protocol/src/index.ts:105-109 |

#### Summary

Keeping run ID and the original lease digest/token while changing task revision, repository, tests, paths, or permitted network settings causes different work to reach the adapter without a valid signature or pledge for that work.

#### Root Cause

execute accepts a new LeaseDelivery, verifies only its run ID against current_run, validates broad local policy, then passes the new payload into StartRequest and the adapter. The TypeScript executeCodexAdapter similarly claims input.digest while independently passing input.manifest to invoke.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:333-359`

ensure_busy_run(&delivery.lease.run_id); validate_manifest(...); manifest: delivery.signed_manifest.payload.clone()

```
    pub async fn execute(
        &mut self,
        delivery: &LeaseDelivery,
        adapter: &CodexAdapter,
        simulate: bool,
    ) -> Result<RunCompletion> {
        self.ensure_busy_run(&delivery.lease.run_id)?;
        if self.timed_out() {
            return self.fail_timeout();
        }
        self.set_phase(RunPhase::Validating, RunStatus::Starting)?;
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;

        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
        let request = StartRequest {
            manifest: delivery.signed_manifest.payload.clone(),
            workspace,
            simulate,
        };
        let session = adapter.start(&request);
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:562-567`

ensure_busy_run checks only run.run_id != run_id

```
    fn ensure_busy_run(&self, run_id: &str) -> Result<()> {
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        if run.run_id != run_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        Ok(())
```

**packages/runner-protocol/src/index.ts** — `packages/runner-protocol/src/index.ts:105-109`

app.claimLease(input.runnerId, input.token, input.digest); invocation(detection.binary, input.manifest)

```
  const claimed = await app.claimLease(input.runnerId, input.token, input.digest);
  if (!claimed.run) throw new DomainError('NOT_FOUND', 'Run missing');
  await app.markRunRunning(claimed.run.id, input.token);
  const invocation = input.invoke ?? (async () => ({ output: 'simulated because host invoke is not wired' }));
  const result = await invocation(detection.binary, input.manifest);
```

#### Validation

execute accepts a new LeaseDelivery, verifies only its run ID against current_run, validates broad local policy, then passes the new payload into StartRequest and the adapter. The TypeScript executeCodexAdapter similarly claims input.digest while independently passing input.manifest to invoke.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:333-359`

ensure_busy_run(&delivery.lease.run_id); validate_manifest(...); manifest: delivery.signed_manifest.payload.clone()

```
    pub async fn execute(
        &mut self,
        delivery: &LeaseDelivery,
        adapter: &CodexAdapter,
        simulate: bool,
    ) -> Result<RunCompletion> {
        self.ensure_busy_run(&delivery.lease.run_id)?;
        if self.timed_out() {
            return self.fail_timeout();
        }
        self.set_phase(RunPhase::Validating, RunStatus::Starting)?;
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;

        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
        let request = StartRequest {
            manifest: delivery.signed_manifest.payload.clone(),
            workspace,
            simulate,
        };
        let session = adapter.start(&request);
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:562-567`

ensure_busy_run checks only run.run_id != run_id

```
    fn ensure_busy_run(&self, run_id: &str) -> Result<()> {
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        if run.run_id != run_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        Ok(())
```

**packages/runner-protocol/src/index.ts** — `packages/runner-protocol/src/index.ts:105-109`

app.claimLease(input.runnerId, input.token, input.digest); invocation(detection.binary, input.manifest)

```
  const claimed = await app.claimLease(input.runnerId, input.token, input.digest);
  if (!claimed.run) throw new DomainError('NOT_FOUND', 'Run missing');
  await app.markRunRunning(claimed.run.id, input.token);
  const invocation = input.invoke ?? (async () => ({ output: 'simulated because host invoke is not wired' }));
  const result = await invocation(detection.binary, input.manifest);
```

Limitations:
- Rust claim_lease verifies the original payload and stores its digest. The helper refuse_if_manifest_mismatch exists and is unit tested, but execute never calls it or compares against ActiveRun.manifest_digest. The TypeScript default invoke is a stub; its injected adapter interface still receives the unbound payload. No production remote execution path is demonstrated.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:333-359, crates/runner-core/src/engine.rs:562-567, packages/runner-protocol/src/index.ts:105-109, but no expanded source-to-sink narrative was recorded.

#### Reachability

execute accepts a new LeaseDelivery, verifies only its run ID against current_run, validates broad local policy, then passes the new payload into StartRequest and the adapter. The TypeScript executeCodexAdapter similarly claims input.digest while independently passing input.manifest to invoke.

#### Severity

**Low** — Keeping run ID and the original lease digest/token while changing task revision, repository, tests, paths, or permitted network settings causes different work to reach the adapter without a valid signature or pledge for that work. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** Keeping run ID and the original lease digest/token while changing task revision, repository, tests, paths, or permitted network settings causes different work to reach the adapter without a valid signature or pledge for that work.

#### Remediation

Execute the immutable manifest stored at successful claim rather than accepting a replacement. Require current lease/run/digest identity and verified authority at the adapter boundary. In TypeScript, obtain the authoritative claimed manifest or calculate and compare its canonical digest before invoking.

<a id="finding-9"></a>

### [9] Simulation mutations borrow ambient lease authority

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Simulation mutations borrow ambient lease authority |
| CWE | CWE-862 |
| Affected lines | apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts:21-46, packages/server/src/pg/app.ts:95-97, packages/server/src/app.ts:1599-1633 |

#### Summary

A reader can advance simulated work and create mock PR metadata for another claimed run. The normal LEASED/RUNNING state transitions reject some attempts, and a general remote runner takeover was not established.

#### Root Cause

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

**apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts** — `apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts:21-46`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
export async function startSim(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const runId = String(formData.get('runId'));
  const slug = String(formData.get('slug'));
  const { run, lease, manifest } = await loadOrNotFound(() => getRunExecution(app, slug, runId, user.id));
  if (!lease || !manifest) return;
  const token = String(formData.get('token') ?? '');
  await loadOrNotFoundAsync(async () => {
    if (token) {
      await executeSimulatedRun(app, {
        runnerId: run.runnerId,
        token,
        manifest: manifest.manifest,
        digest: manifest.digest,
      });
    } else if (run.status === 'LEASED' || run.status === 'STARTING' || run.status === 'RUNNING') {
      await app.markRunRunning(run.id);
      await app.completeSimulatedRun(run.id);
    }
  });
  await saveApp(app);
}
```

**packages/server/src/pg/app.ts** — `packages/server/src/pg/app.ts:95-97`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
  private leaseTokenFor(runId: string, explicit?: string): string | undefined {
    return explicit ?? this.leaseTokens.get(runId);
  }
```

**packages/server/src/app.ts** — `packages/server/src/app.ts:1599-1633`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
  async appendRunEvent(runId: string, type: string, body: string, _leaseToken?: string) {
    const run = this.db.runs.find((item) => item.id === runId);
    if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
    const seq = this.db.runEvents.filter((event) => event.runId === runId).length + 1;
    const event = { id: createId('evt'), runId, seq, type, body, createdAt: now() };
    this.db.runEvents.push(event);
    void this.adapters.realtime.publish(`run:${runId}`, type, event);
    return event;
  }

  async markRunRunning(runId: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.status = transitionRun(run.status, 'RUNNING');
    return run;
  }

  async checkpointRun(runId: string, checkpoint: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.checkpoint = checkpoint;
    await this.appendRunEvent(runId, 'checkpoint', checkpoint);
    return run;
  }

  async blockProviderLimit(runId: string, summary: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.status = transitionRun(run.status, 'BLOCKED_PROVIDER_LIMIT');
    await this.appendRunEvent(runId, 'provider_limit', summary);
    return run;
  }

  async completeSimulatedRun(runId: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    const task = this.db.tasks.find((item) => item.id === run.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = this.project(run.projectId);
```

#### Validation

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

Validation method: Static source-to-sink validation and local regression tests of remediation

**apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts** — `apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts:21-46`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
export async function startSim(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const runId = String(formData.get('runId'));
  const slug = String(formData.get('slug'));
  const { run, lease, manifest } = await loadOrNotFound(() => getRunExecution(app, slug, runId, user.id));
  if (!lease || !manifest) return;
  const token = String(formData.get('token') ?? '');
  await loadOrNotFoundAsync(async () => {
    if (token) {
      await executeSimulatedRun(app, {
        runnerId: run.runnerId,
        token,
        manifest: manifest.manifest,
        digest: manifest.digest,
      });
    } else if (run.status === 'LEASED' || run.status === 'STARTING' || run.status === 'RUNNING') {
      await app.markRunRunning(run.id);
      await app.completeSimulatedRun(run.id);
    }
  });
  await saveApp(app);
}
```

**packages/server/src/pg/app.ts** — `packages/server/src/pg/app.ts:95-97`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
  private leaseTokenFor(runId: string, explicit?: string): string | undefined {
    return explicit ?? this.leaseTokens.get(runId);
  }
```

**packages/server/src/app.ts** — `packages/server/src/app.ts:1599-1633`

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

```
  async appendRunEvent(runId: string, type: string, body: string, _leaseToken?: string) {
    const run = this.db.runs.find((item) => item.id === runId);
    if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
    const seq = this.db.runEvents.filter((event) => event.runId === runId).length + 1;
    const event = { id: createId('evt'), runId, seq, type, body, createdAt: now() };
    this.db.runEvents.push(event);
    void this.adapters.realtime.publish(`run:${runId}`, type, event);
    return event;
  }

  async markRunRunning(runId: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.status = transitionRun(run.status, 'RUNNING');
    return run;
  }

  async checkpointRun(runId: string, checkpoint: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.checkpoint = checkpoint;
    await this.appendRunEvent(runId, 'checkpoint', checkpoint);
    return run;
  }

  async blockProviderLimit(runId: string, summary: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    run.status = transitionRun(run.status, 'BLOCKED_PROVIDER_LIMIT');
    await this.appendRunEvent(runId, 'provider_limit', summary);
    return run;
  }

  async completeSimulatedRun(runId: string, _leaseToken?: string) {
    const run = this.requireRun(runId);
    const task = this.db.tasks.find((item) => item.id === run.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = this.project(run.projectId);
```

Limitations:
- The identified path is simulation and depends on a STARTING run; current providers do not open an actual GitHub PR from this mocked result.

#### Dataflow

The canonical finding records the affected path at apps/web/app/p/\[projectSlug\]/runs/\[runId\]/actions.ts:21-46, packages/server/src/pg/app.ts:95-97, packages/server/src/app.ts:1599-1633, but no expanded source-to-sink narrative was recorded.

#### Reachability

The web action checks run visibility then permits an omitted token to call runner mutation methods. The file backend ignores token arguments; PgApp fills omitted tokens from a process-global cache populated by a legitimate claim. Thus visibility plus the claim timing window can authorize simulation state changes without a bearer supplied by this caller.

#### Severity

**Low** — A reader can advance simulated work and create mock PR metadata for another claimed run. The normal LEASED/RUNNING state transitions reject some attempts, and a general remote runner takeover was not established.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** A reader can advance simulated work and create mock PR metadata for another claimed run. The normal LEASED/RUNNING state transitions reject some attempts, and a general remote runner takeover was not established.

#### Remediation

Require the explicit run-bound claimed unexpired lease bearer at every runner mutation, remove process-global token fallback, and remove the tokenless web simulation branch. Keep separately authorized maintainer cancellation independent of runner bearer.

<a id="finding-10"></a>

### [10] Execution can restart a completed or cancelled run without another lease claim

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Terminal or cancelled run state to side-effecting execution. |
| CWE | CWE-841 |
| Affected lines | crates/runner-core/src/engine.rs:333-353, crates/runner-core/src/engine.rs:562-567, crates/runner-core/src/engine.rs:624-633 |

#### Summary

Repeated execute calls can rerun a completed lease, and calling execute after kill restarts work despite cancel_requested and paused being set. Revocation can likewise fail to prevent adapter side effects before the eventual status transition errors.

#### Root Cause

execute invokes ensure_busy_run, which checks only run ID. current_run survives completion and kill. execute overwrites its phase/status with Starting and Running without checking runner pause/revocation, cancellation, or terminal run status.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:333-353`

execute changes phases immediately after ensure_busy_run and timed_out

```
    pub async fn execute(
        &mut self,
        delivery: &LeaseDelivery,
        adapter: &CodexAdapter,
        simulate: bool,
    ) -> Result<RunCompletion> {
        self.ensure_busy_run(&delivery.lease.run_id)?;
        if self.timed_out() {
            return self.fail_timeout();
        }
        self.set_phase(RunPhase::Validating, RunStatus::Starting)?;
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;

        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:562-567`

The only admission condition is matching run.run_id.

```
    fn ensure_busy_run(&self, run_id: &str) -> Result<()> {
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        if run.run_id != run_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        Ok(())
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:624-633`

set_phase unconditionally assigns run.phase and run.status.

```
    fn set_phase(&mut self, phase: RunPhase, status: RunStatus) -> Result<()> {
        let project = self
            .current_run
            .as_ref()
            .map(|r| r.project_id.clone())
            .unwrap_or_default();
        if let Some(run) = &mut self.current_run {
            run.phase = phase;
            run.status = status;
        }
```

#### Validation

execute invokes ensure_busy_run, which checks only run ID. current_run survives completion and kill. execute overwrites its phase/status with Starting and Running without checking runner pause/revocation, cancellation, or terminal run status.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:333-353`

execute changes phases immediately after ensure_busy_run and timed_out

```
    pub async fn execute(
        &mut self,
        delivery: &LeaseDelivery,
        adapter: &CodexAdapter,
        simulate: bool,
    ) -> Result<RunCompletion> {
        self.ensure_busy_run(&delivery.lease.run_id)?;
        if self.timed_out() {
            return self.fail_timeout();
        }
        self.set_phase(RunPhase::Validating, RunStatus::Starting)?;
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;

        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:562-567`

The only admission condition is matching run.run_id.

```
    fn ensure_busy_run(&self, run_id: &str) -> Result<()> {
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        if run.run_id != run_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        Ok(())
```

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:624-633`

set_phase unconditionally assigns run.phase and run.status.

```
    fn set_phase(&mut self, phase: RunPhase, status: RunStatus) -> Result<()> {
        let project = self
            .current_run
            .as_ref()
            .map(|r| r.project_id.clone())
            .unwrap_or_default();
        if let Some(run) = &mut self.current_run {
            run.phase = phase;
            run.status = status;
        }
```

Limitations:
- claim_lease rejects reclaims and kill records cancellation. Existing kill tests assert flags but do not attempt execution afterward. Wall-clock expiration eventually limits the window. CLI and desktop currently invoke only simulations.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:333-353, crates/runner-core/src/engine.rs:562-567, crates/runner-core/src/engine.rs:624-633, but no expanded source-to-sink narrative was recorded.

#### Reachability

execute invokes ensure_busy_run, which checks only run ID. current_run survives completion and kill. execute overwrites its phase/status with Starting and Running without checking runner pause/revocation, cancellation, or terminal run status.

#### Severity

**Low** — Repeated execute calls can rerun a completed lease, and calling execute after kill restarts work despite cancel_requested and paused being set. Revocation can likewise fail to prevent adapter side effects before the eventual status transition errors. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** Repeated execute calls can rerun a completed lease, and calling execute after kill restarts work despite cancel_requested and paused being set. Revocation can likewise fail to prevent adapter side effects before the eventual status transition errors.

#### Remediation

Require an explicit eligible run state and unpaused, non-revoked runner before execution; atomically consume an execution-start transition. Reject cancelled/completed runs and wire cancellation into the active adapter session.

<a id="finding-11"></a>

### [11] Runner accepts manifests signed by an attacker-selected key

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Untrusted signed protocol object to platform execution authority. |
| CWE | CWE-347 |
| Affected lines | crates/runner-core/src/engine.rs:270-280, crates/runner-protocol/src/crypto.rs:106-119 |

#### Summary

An attacker can generate their own key, sign a policy-compliant manifest, construct a matching lease/token, and have the core accept it as authorized work.

#### Root Cause

RunnerEngine::claim_lease calls delivery.signed_manifest.verify(); Signed::verify verifies against self.public_key_hex supplied in that same object.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:270-280`

delivery.signed_manifest.verify()?; followed by digest equality and local policy checks

```
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
```

**crates/runner-protocol/src/crypto.rs** — `crates/runner-protocol/src/crypto.rs:106-119`

verify_ed25519(&self.public_key_hex, &canonical, &self.signature_hex); verify_with exists but is unused by the core

```
    pub fn verify(&self) -> Result<()> {
        let canonical = canonicalize_bytes(&self.payload)?;
        let digest = sha256_hex(&canonical);
        if digest != self.digest_sha256 {
            return Err(ProtocolError::DigestMismatch);
        }
        verify_ed25519(&self.public_key_hex, &canonical, &self.signature_hex)
    }

    pub fn verify_with(&self, public_key_hex: &str) -> Result<()> {
        if self.public_key_hex != public_key_hex {
            return Err(ProtocolError::Signature);
        }
        self.verify()
```

#### Validation

RunnerEngine::claim_lease calls delivery.signed_manifest.verify(); Signed::verify verifies against self.public_key_hex supplied in that same object.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:270-280`

delivery.signed_manifest.verify()?; followed by digest equality and local policy checks

```
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
```

**crates/runner-protocol/src/crypto.rs** — `crates/runner-protocol/src/crypto.rs:106-119`

verify_ed25519(&self.public_key_hex, &canonical, &self.signature_hex); verify_with exists but is unused by the core

```
    pub fn verify(&self) -> Result<()> {
        let canonical = canonicalize_bytes(&self.payload)?;
        let digest = sha256_hex(&canonical);
        if digest != self.digest_sha256 {
            return Err(ProtocolError::DigestMismatch);
        }
        verify_ed25519(&self.public_key_hex, &canonical, &self.signature_hex)
    }

    pub fn verify_with(&self, public_key_hex: &str) -> Result<()> {
        if self.public_key_hex != public_key_hex {
            return Err(ProtocolError::Signature);
        }
        self.verify()
```

Limitations:
- Manifest tampering without resigning is detected. Local runner/project/network policy still applies. Current CLI and desktop entry points expose simulation only; remote delivery into this Rust API is not wired in the reviewed source.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:270-280, crates/runner-protocol/src/crypto.rs:106-119, but no expanded source-to-sink narrative was recorded.

#### Reachability

RunnerEngine::claim_lease calls delivery.signed_manifest.verify(); Signed::verify verifies against self.public_key_hex supplied in that same object.

#### Severity

**Low** — An attacker can generate their own key, sign a policy-compliant manifest, construct a matching lease/token, and have the core accept it as authorized work. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** An attacker can generate their own key, sign a policy-compliant manifest, construct a matching lease/token, and have the core accept it as authorized work.

#### Remediation

Configure a platform verification trust anchor independently of deliveries and require verify_with against that anchor before changing state or writing files. Keep mock signing trust explicitly confined to simulation.

<a id="finding-12"></a>

### [12] Unsigned lease fields allow new execution authority to be manufactured from a valid manifest

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Untrusted lease envelope to single-use runner execution authority. |
| CWE | CWE-345 |
| Affected lines | crates/runner-core/src/engine.rs:252-288, crates/runner-protocol/src/types.rs:483-513 |

#### Summary

Even after fixing manifest key pinning, an attacker can retain a genuine signed manifest while replacing lease ID, token/hash, runner binding, run ID, and lease state. Fresh IDs/hashes bypass previous-use tracking and permit unauthorized fresh claims.

#### Root Cause

LeaseDelivery contains an unsigned ExecutionLease. claim_lease compares a caller-supplied token to its caller-supplied hash and checks replay against caller-supplied lease ID/hash before accepting the envelope.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:252-288`

Replay checks use lease.lease_id and lease.token_hash; runner_id and token/hash are compared only within supplied delivery state.

```
    pub fn claim_lease(&mut self, delivery: &LeaseDelivery) -> Result<Signed<LeaseClaim>> {
        self.ensure_not_revoked()?;
        let lease = &delivery.lease;
        if lease.claimed
            || self.claimed_lease_ids.contains(&lease.lease_id)
            || self.claimed_token_hashes.contains(&lease.token_hash)
        {
            return Err(CoreError::LeaseReplay);
        }
        self.ensure_can_accept_work()?;
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let signing_key = identity.signing_key().clone();
        if lease.runner_id != identity.stored.runner_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        if lease.revoked {
            return Err(CoreError::LeaseRevoked);
        }
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
        let sandbox = SandboxPolicy::from_manifest(
            self.run_workspace(&lease.run_id),
            &delivery.signed_manifest.payload,
        )?;
        sandbox.assert_no_production_secrets()?;

        self.claimed_lease_ids.insert(lease.lease_id.clone());
        self.claimed_token_hashes.insert(lease.token_hash.clone());
```

**crates/runner-protocol/src/types.rs** — `crates/runner-protocol/src/types.rs:483-513`

issue_lease verifies only signed_manifest and constructs ExecutionLease with caller-provided runner_id, pledge_id, and run_id without signing the lease.

```
pub fn issue_lease(
    runner_id: impl Into<String>,
    pledge_id: impl Into<String>,
    run_id: impl Into<String>,
    signed_manifest: crate::crypto::Signed<ExecutionManifest>,
    claim_window_secs: u64,
) -> Result<(ExecutionLease, LeaseToken, LeaseDelivery)> {
    signed_manifest.verify()?;
    let manifest_digest = signed_manifest.payload.digest()?;
    if manifest_digest != signed_manifest.digest_sha256 {
        return Err(ProtocolError::DigestMismatch);
    }
    let token = LeaseToken::generate();
    let now = now_unix();
    let lease = ExecutionLease {
        lease_id: new_uuid_v4(),
        runner_id: runner_id.into(),
        pledge_id: pledge_id.into(),
        run_id: run_id.into(),
        manifest_id: signed_manifest.payload.manifest_id.clone(),
        manifest_digest,
        token_hash: token.hash(),
        issued_at: unix_now_rfc(),
        claim_by: add_seconds_rfc3339(now, claim_window_secs),
        expires_at: add_seconds_rfc3339(now, claim_window_secs),
        revoked: false,
        claimed: false,
        encrypted_secrets: Vec::new(),
    };
    let delivery = LeaseDelivery::from_parts(lease.clone(), token.clone(), signed_manifest)?;
    Ok((lease, token, delivery))
```

#### Validation

LeaseDelivery contains an unsigned ExecutionLease. claim_lease compares a caller-supplied token to its caller-supplied hash and checks replay against caller-supplied lease ID/hash before accepting the envelope.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:252-288`

Replay checks use lease.lease_id and lease.token_hash; runner_id and token/hash are compared only within supplied delivery state.

```
    pub fn claim_lease(&mut self, delivery: &LeaseDelivery) -> Result<Signed<LeaseClaim>> {
        self.ensure_not_revoked()?;
        let lease = &delivery.lease;
        if lease.claimed
            || self.claimed_lease_ids.contains(&lease.lease_id)
            || self.claimed_token_hashes.contains(&lease.token_hash)
        {
            return Err(CoreError::LeaseReplay);
        }
        self.ensure_can_accept_work()?;
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let signing_key = identity.signing_key().clone();
        if lease.runner_id != identity.stored.runner_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        if lease.revoked {
            return Err(CoreError::LeaseRevoked);
        }
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
        let sandbox = SandboxPolicy::from_manifest(
            self.run_workspace(&lease.run_id),
            &delivery.signed_manifest.payload,
        )?;
        sandbox.assert_no_production_secrets()?;

        self.claimed_lease_ids.insert(lease.lease_id.clone());
        self.claimed_token_hashes.insert(lease.token_hash.clone());
```

**crates/runner-protocol/src/types.rs** — `crates/runner-protocol/src/types.rs:483-513`

issue_lease verifies only signed_manifest and constructs ExecutionLease with caller-provided runner_id, pledge_id, and run_id without signing the lease.

```
pub fn issue_lease(
    runner_id: impl Into<String>,
    pledge_id: impl Into<String>,
    run_id: impl Into<String>,
    signed_manifest: crate::crypto::Signed<ExecutionManifest>,
    claim_window_secs: u64,
) -> Result<(ExecutionLease, LeaseToken, LeaseDelivery)> {
    signed_manifest.verify()?;
    let manifest_digest = signed_manifest.payload.digest()?;
    if manifest_digest != signed_manifest.digest_sha256 {
        return Err(ProtocolError::DigestMismatch);
    }
    let token = LeaseToken::generate();
    let now = now_unix();
    let lease = ExecutionLease {
        lease_id: new_uuid_v4(),
        runner_id: runner_id.into(),
        pledge_id: pledge_id.into(),
        run_id: run_id.into(),
        manifest_id: signed_manifest.payload.manifest_id.clone(),
        manifest_digest,
        token_hash: token.hash(),
        issued_at: unix_now_rfc(),
        claim_by: add_seconds_rfc3339(now, claim_window_secs),
        expires_at: add_seconds_rfc3339(now, claim_window_secs),
        revoked: false,
        claimed: false,
        encrypted_secrets: Vec::new(),
    };
    let delivery = LeaseDelivery::from_parts(lease.clone(), token.clone(), signed_manifest)?;
    Ok((lease, token, delivery))
```

Limitations:
- The edge HTTP claim handler validates against its authoritative stored lease and authenticates the runner. The Rust core never calls that authority before accepting a delivery. Existing identical-lease replay protection works, but fresh unsigned identifiers avoid it. No remote Rust ingestion path is currently established.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:252-288, crates/runner-protocol/src/types.rs:483-513, but no expanded source-to-sink narrative was recorded.

#### Reachability

LeaseDelivery contains an unsigned ExecutionLease. claim_lease compares a caller-supplied token to its caller-supplied hash and checks replay against caller-supplied lease ID/hash before accepting the envelope.

#### Severity

**Low** — Even after fixing manifest key pinning, an attacker can retain a genuine signed manifest while replacing lease ID, token/hash, runner binding, run ID, and lease state. Fresh IDs/hashes bypass previous-use tracking and permit unauthorized fresh claims. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** Even after fixing manifest key pinning, an attacker can retain a genuine signed manifest while replacing lease ID, token/hash, runner binding, run ID, and lease state. Fresh IDs/hashes bypass previous-use tracking and permit unauthorized fresh claims.

#### Remediation

Authenticate a canonical lease envelope binding runner, run, pledge, manifest digest, token hash, deadlines, and nonce to platform authority, or require verified authoritative claim confirmation before local acceptance. Enforce accepted-pledge consistency.

<a id="finding-13"></a>

### [13] Real Codex execution does not enforce the accepted sandbox policy

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Approved restricted task to a local executable with ambient host capabilities. |
| CWE | CWE-693 |
| Affected lines | crates/runner-core/src/engine.rs:347-370, crates/codex-adapter/src/lib.rs:203-222, crates/codex-adapter/src/lib.rs:304-327 |

#### Summary

Accepted network, filesystem, prohibited-path, and command restrictions are not imposed on the child. Depending on the user's existing Codex configuration, task-directed operations can use broader network and filesystem access than the runner approved. The implementation cannot guarantee the stated isolation of local credentials or host resources.

#### Root Cause

RunnerEngine constructs SandboxPolicy but only validates '.'. StartRequest carries no enforced sandbox. execute_cli starts codex exec --json with the ambient configuration/environment and includes some restrictions only as prompt text.

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:347-370`

SandboxPolicy is not passed to or enforced around adapter execution.

```
        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
        let request = StartRequest {
            manifest: delivery.signed_manifest.payload.clone(),
            workspace,
            simulate,
        };
        let session = adapter.start(&request);
        self.checkpoint("started adapter session")?;

        let (tx, mut rx) = mpsc::channel::<AdapterEvent>(32);
        let max = Duration::from_secs(
            delivery
                .signed_manifest
                .payload
                .max_wall_clock_seconds
                .max(1),
        );
        let result = tokio::time::timeout(max, adapter.execute(&session, &request, tx)).await;
```

**crates/codex-adapter/src/lib.rs** — `crates/codex-adapter/src/lib.rs:203-222`

Command::new(binary).arg("exec").arg("--json").current_dir(...), removing only three environment variables before spawn

```
async fn execute_cli(
    session: &AdapterSession,
    request: &StartRequest,
    events: mpsc::Sender<AdapterEvent>,
) -> Result<RunCompletion> {
    let binary = session.binary_path.as_ref().ok_or(AdapterError::Missing)?;
    let prompt = manifest_prompt(&request.manifest);
    let mut child = Command::new(binary)
        .arg("exec")
        .arg("--json")
        .current_dir(&request.workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .env_remove("CODEX_API_KEY")
        .env_remove("OPENAI_API_KEY")
        .env_remove("CHATGPT_SESSION")
        .spawn()
        .map_err(|e| AdapterError::Io(e.to_string()))?;
```

**crates/codex-adapter/src/lib.rs** — `crates/codex-adapter/src/lib.rs:304-327`

manifest_prompt represents network/filesystem restrictions as natural-language input and omits allowed/prohibited path enforcement.

```
         base_sha={}\n\
         required_tests={}\n\
         network={:?}\n\
         filesystem={:?}\n\
         deploy=forbidden\n\
         auto_merge=forbidden\n\
         instruction=Implement the exact accepted task revision. Produce a branch, commit, checks, and a draft PR. Never merge or deploy. Never print secrets or hidden reasoning.\n",
        manifest.task_id,
        manifest.task_revision_hash,
        manifest.repository.slug(),
        manifest.base_sha,
        manifest.required_tests.join(","),
        manifest.network_policy.mode,
        manifest.filesystem_mode
    )
}

pub fn detect_provider_limit(text: &str) -> Option<ProviderLimitPayload> {
    let lower = text.to_ascii_lowercase();
    let hit = [
        "usage limit",
        "rate limit",
        "quota exceeded",
        "out of credits",
```

#### Validation

RunnerEngine constructs SandboxPolicy but only validates '.'. StartRequest carries no enforced sandbox. execute_cli starts codex exec --json with the ambient configuration/environment and includes some restrictions only as prompt text.

Validation method: Static source-to-sink validation and local regression tests of remediation

**crates/runner-core/src/engine.rs** — `crates/runner-core/src/engine.rs:347-370`

SandboxPolicy is not passed to or enforced around adapter execution.

```
        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
        let request = StartRequest {
            manifest: delivery.signed_manifest.payload.clone(),
            workspace,
            simulate,
        };
        let session = adapter.start(&request);
        self.checkpoint("started adapter session")?;

        let (tx, mut rx) = mpsc::channel::<AdapterEvent>(32);
        let max = Duration::from_secs(
            delivery
                .signed_manifest
                .payload
                .max_wall_clock_seconds
                .max(1),
        );
        let result = tokio::time::timeout(max, adapter.execute(&session, &request, tx)).await;
```

**crates/codex-adapter/src/lib.rs** — `crates/codex-adapter/src/lib.rs:203-222`

Command::new(binary).arg("exec").arg("--json").current_dir(...), removing only three environment variables before spawn

```
async fn execute_cli(
    session: &AdapterSession,
    request: &StartRequest,
    events: mpsc::Sender<AdapterEvent>,
) -> Result<RunCompletion> {
    let binary = session.binary_path.as_ref().ok_or(AdapterError::Missing)?;
    let prompt = manifest_prompt(&request.manifest);
    let mut child = Command::new(binary)
        .arg("exec")
        .arg("--json")
        .current_dir(&request.workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .env_remove("CODEX_API_KEY")
        .env_remove("OPENAI_API_KEY")
        .env_remove("CHATGPT_SESSION")
        .spawn()
        .map_err(|e| AdapterError::Io(e.to_string()))?;
```

**crates/codex-adapter/src/lib.rs** — `crates/codex-adapter/src/lib.rs:304-327`

manifest_prompt represents network/filesystem restrictions as natural-language input and omits allowed/prohibited path enforcement.

```
         base_sha={}\n\
         required_tests={}\n\
         network={:?}\n\
         filesystem={:?}\n\
         deploy=forbidden\n\
         auto_merge=forbidden\n\
         instruction=Implement the exact accepted task revision. Produce a branch, commit, checks, and a draft PR. Never merge or deploy. Never print secrets or hidden reasoning.\n",
        manifest.task_id,
        manifest.task_revision_hash,
        manifest.repository.slug(),
        manifest.base_sha,
        manifest.required_tests.join(","),
        manifest.network_policy.mode,
        manifest.filesystem_mode
    )
}

pub fn detect_provider_limit(text: &str) -> Option<ProviderLimitPayload> {
    let lower = text.to_ascii_lowercase();
    let hit = [
        "usage limit",
        "rate limit",
        "quota exceeded",
        "out of credits",
```

Limitations:
- An installed Codex CLI may independently apply its own sandbox, but this code neither selects nor verifies it; that does not establish the accepted manifest's restrictions. CLI and desktop currently expose simulations only. This finding concerns the callable real adapter, not demonstrated deployed remote RCE.
- No remote delivery into this Rust API is wired in shipped CLI/desktop entry points. This is a conditional public-library boundary finding, not demonstrated hosted compromise. Tactical correction confines execution to exact locally generated simulation; authenticated external transport and sandbox remain unavailable.

#### Dataflow

The canonical finding records the affected path at crates/runner-core/src/engine.rs:347-370, crates/codex-adapter/src/lib.rs:203-222, crates/codex-adapter/src/lib.rs:304-327, but no expanded source-to-sink narrative was recorded.

#### Reachability

RunnerEngine constructs SandboxPolicy but only validates '.'. StartRequest carries no enforced sandbox. execute_cli starts codex exec --json with the ambient configuration/environment and includes some restrictions only as prompt text.

#### Severity

**Low** — Accepted network, filesystem, prohibited-path, and command restrictions are not imposed on the child. Depending on the user's existing Codex configuration, task-directed operations can use broader network and filesystem access than the runner approved. The implementation cannot guarantee the stated isolation of local credentials or host resources. Current exposure is limited to public library callers; shipped entry points simulate.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** Accepted network, filesystem, prohibited-path, and command restrictions are not imposed on the child. Depending on the user's existing Codex configuration, task-directed operations can use broader network and filesystem access than the runner approved. The implementation cannot guarantee the stated isolation of local credentials or host resources.

#### Remediation

Fail closed for real execution until a supported sandbox configuration is explicitly enforced and verified. Translate each accepted capability into actual child-process controls, use an environment allowlist, and reject unsupported policy modes. Add boundary tests using a controlled executable that attempts representative forbidden operations.

<a id="finding-14"></a>

### [14] Local object keys can escape the configured storage directory

| Field | Value |
| --- | --- |
| Severity | low |
| Confidence | high |
| Confidence rationale | Independent source trace confirms the described input, omitted control and consumer; deployment limits are explicit. |
| Category | Local object keys can escape the configured storage directory |
| CWE | CWE-22 |
| Affected lines | packages/storage/src/index.ts:27-48 |

#### Summary

Untrusted keys can read or overwrite files outside the local object-store directory with host process permissions. No hosted route accepting arbitrary local-store keys was established; the web default uses memory storage.

#### Root Cause

The local store passes the supplied key to path.join(rootDir, key), then reads or writes the resulting object and metadata sidecar. Parent traversal escapes the intended root, and existing symlinks redirect the filesystem operations. No common key validator or containment check runs before either operation.

**packages/storage/src/index.ts** — `packages/storage/src/index.ts:27-48`

The local store passes the supplied key to path.join(rootDir, key), then reads or writes the resulting object and metadata sidecar. Parent traversal escapes the intended root, and existing symlinks redirect the filesystem operations. No common key validator or containment check runs before either operation.

```
export function createLocalObjectStore(rootDir: string): ObjectStore {
  return {
    async put(key, bytes, contentType) {
      const file = path.join(rootDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
      await writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
      return { key };
    },
    async get(key) {
      try {
        const file = path.join(rootDir, key);
        const bytes = await readFile(file);
        const meta = JSON.parse(await readFile(`${file}.meta.json`, 'utf8')) as { contentType: string };
        return { bytes, contentType: meta.contentType };
      } catch {
        return null;
      }
    },
    async signedUrl(key) {
      return `/api/v1/objects/${encodeURIComponent(key)}`;
    },
```

#### Validation

The local store passes the supplied key to path.join(rootDir, key), then reads or writes the resulting object and metadata sidecar. Parent traversal escapes the intended root, and existing symlinks redirect the filesystem operations. No common key validator or containment check runs before either operation.

Validation method: Static source-to-sink validation and local regression tests of remediation

**packages/storage/src/index.ts** — `packages/storage/src/index.ts:27-48`

The local store passes the supplied key to path.join(rootDir, key), then reads or writes the resulting object and metadata sidecar. Parent traversal escapes the intended root, and existing symlinks redirect the filesystem operations. No common key validator or containment check runs before either operation.

```
export function createLocalObjectStore(rootDir: string): ObjectStore {
  return {
    async put(key, bytes, contentType) {
      const file = path.join(rootDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
      await writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
      return { key };
    },
    async get(key) {
      try {
        const file = path.join(rootDir, key);
        const bytes = await readFile(file);
        const meta = JSON.parse(await readFile(`${file}.meta.json`, 'utf8')) as { contentType: string };
        return { bytes, contentType: meta.contentType };
      } catch {
        return null;
      }
    },
    async signedUrl(key) {
      return `/api/v1/objects/${encodeURIComponent(key)}`;
    },
```

Limitations:
- Default web runtime uses the memory store. This is a local adapter/library boundary finding; concurrent hostile local directory renames remain outside the trusted-host model.

#### Dataflow

The canonical finding records the affected path at packages/storage/src/index.ts:27-48, but no expanded source-to-sink narrative was recorded.

#### Reachability

The local store passes the supplied key to path.join(rootDir, key), then reads or writes the resulting object and metadata sidecar. Parent traversal escapes the intended root, and existing symlinks redirect the filesystem operations. No common key validator or containment check runs before either operation.

#### Severity

**Low** — Untrusted keys can read or overwrite files outside the local object-store directory with host process permissions. No hosted route accepting arbitrary local-store keys was established; the web default uses memory storage.

Additional runtime or deployment evidence could raise or lower this severity.

**Impact assessment:** Untrusted keys can read or overwrite files outside the local object-store directory with host process permissions. No hosted route accepting arbitrary local-store keys was established; the web default uses memory storage.

#### Remediation

Validate the shared key grammar and reserved metadata namespace; require all local-store path components and leaves to stay within the trusted root and reject existing symlinks. Preserve normal nested-key and missing-object behavior.

## Structural Hardening

The scan also produced derived, unsealed design guidance based on the complete finding collection. These proposals describe options and tradeoffs; they do not indicate that any finding has been remediated.

[Open the structural hardening portfolio](hardening/hardening.md)

## Reviewed Surfaces

| Surface | Risk Area | Outcome | Notes |
| --- | --- | --- | --- |
| Web and server baseline | not recorded | Reported | No additional canonical notes were recorded. |
| Runner and edge | not recorded | Reported | No additional canonical notes were recorded. |
| Web transports and adapters | not recorded | Reported | No additional canonical notes were recorded. |
| Database authorization | not recorded | No issue found | No additional canonical notes were recorded. |
| Local storage | not recorded | Reported | No additional canonical notes were recorded. |
| Web authentication and MCP transport | not recorded | No issue found | MCP resolves bearer identities through provider /user verification and rejects foreign Origin; web session cookies are HttpOnly/Lax; sign-out persists revocation before confirming. Broader source audit continues. |
| Runner and gateway independent review | not recorded | Needs follow-up | Can an ordinary user session exercise platform-only edge operations?: No source-backed bypass found. The edge accepts a configured service platform bearer, not an ordinary user session. x-owner-id is trusted only after matching that bearer. Can a paired runner access or mutate another runner's runs?: No source-backed bypass found. requireAuth binds runner credentials, authorizeRun resolves exactly one active claimed lease, foreign runs return generic not-found, and incoming event identities are overwritten with the authoritative binding. Can websocket frames broadcast arbitrary events across runs?: No. Socket admission validates runner/run bindings, and client messages support only ping/pong; arbitrary frames are rejected without fan-out. Do edge lease claims protect replay and concurrency?: Identical valid claims are deliberately idempotent. Token hashing occurs before the synchronous read/check/mutation region; first claims enforce runner eligibility and deadline, and active run/pledge issuance conflicts are rejected. Tests cover concurrent claims and issuance. Does control-plane recovery preserve all state?: Only pairings, runners, and leases are hydrated/persisted. Event histories, cancellation flags, rate buckets, and pending raw lease tokens are in memory only. This establishes recovery/data-loss limitations; no separate attacker-triggered authorization bypass was established. Are signing defaults accepted in production?: The production configuration rejects missing/default keys and platform token, and signPayload verifies the configured public/private key pairing. Is the sandbox path validator symlink-safe?: No: it canonicalizes the root but only lexically normalizes candidate paths. However, the only current production caller validates '.', so no independently reachable symlink-to-sensitive-file operation was established beyond the broader unenforced-sandbox finding. Are real execution and remote Rust delivery wired into the shipped entry points?: No. Rust CLI Run requires --simulate, desktop exposes run_simulate, and the TypeScript default invoke is a stub. Findings against callable library security boundaries must not be described as currently deployed remote RCE. Are pairing, transport, and identity implementations complete?: CLI pairing supports only plaintext HTTP, omits the edge-required bearer, ignores HTTP status, and does not install the returned gateway identity. Consequently no working remote pairing flow was established. Private-key storage uses a local file and post-write chmod rather than an OS keychain; no separate concrete attacker path was established. Was application code run or source modified?: No. Review was read-only and offline. Tests and configuration were read, not executed. Root SECURITY.md is the only discovered security policy. |
| Independent repository baseline | not recorded | Needs follow-up | Which security policy applied?: The supplied resolver returned the root SECURITY.md. The repository search found no more-specific SECURITY.md. Its relevant invariants include provider signature verification, private-project non-enumeration, single-use leases and runner credential confidentiality. Are the Rust signer-trust, path-jail and process-sandbox weaknesses remotely reachable in the shipped runner?: Not established. RunnerEngine.claim_lease uses self-described-key Signed.verify rather than verify_with; run IDs flow into joined filesystem paths; SandboxPolicy validates declarations but is not installed as process isolation. However, the reviewed CLI rejects non-simulated Run commands, and the desktop command layer exposes only locally generated simulated execution. These are source-backed integration blockers, not reported here as demonstrated remote execution vulnerabilities. Does the local object store establish an attacker-reachable filesystem escape?: The local store joins unrestricted keys to rootDir, but the actual default web runtime uses the memory store and no user-facing local-object route was established. Path confinement and signed-URL enforcement should precede exposing this adapter, but a complete attacker-to-filesystem path was not established. Is keychain storage implemented for the desktop runner identity?: No. Identity.save writes the private signing seed to runner.ed25519, then attempts Unix chmod, rather than using an OS keychain. The reviewed code does not demonstrate a remote read path. Secure creation permissions and keychain-backed storage remain needed before claiming the documented runner isolation contract. Were apparent injection and authorization candidates counterchecked?: Reviewed web mutations obtain actors from application sessions or provider-verified bearer tokens; MCP dispatch passes the resolved actor into scoped server methods. Reviewed SQL operations use parameterized values. The reviewed Supabase identity mapping requires provider-verified email and rejects cross-account email collisions. Recent campaign and supersession definer functions enforce project/organization roles and validate field structure. No reportable SQL injection, XSS, SSRF or account-linking bypass was established from those paths. What validation level supports this result?: Static source analysis of the supplied stable repository copy only. No application code, tests, network requests, external applications or Git-history revisions were executed or inspected. Files examined only through searches or partial excerpts are excluded from fully_reviewed_files. This result does not claim exhaustive file coverage or runtime verification. |

## Open Questions And Follow Up

- Which security policy applied?
- Are the Rust signer-trust, path-jail and process-sandbox weaknesses remotely reachable in the shipped runner?
- Does the local object store establish an attacker-reachable filesystem escape?
- Is keychain storage implemented for the desktop runner identity?
- Were apparent injection and authorization candidates counterchecked?
- What validation level supports this result?
- Can an ordinary user session exercise platform-only edge operations?
- Can a paired runner access or mutate another runner's runs?
- Can websocket frames broadcast arbitrary events across runs?
- Do edge lease claims protect replay and concurrency?
- Does control-plane recovery preserve all state?
- Are signing defaults accepted in production?
- Is the sandbox path validator symlink-safe?
- Are real execution and remote Rust delivery wired into the shipped entry points?
- Are pairing, transport, and identity implementations complete?
- Was application code run or source modified?
- Simulation run authorization candidate
- Markdown/message XSS
- GitHub pagination credential disclosure
- Poll-analysis CSRF
- Additional IDOR
- Public MCP configuration
- Role management and removal
- Elevated invitation roles
- Join link redemption
- Hidden project lookup stubs
- Platform admins and project writes
- Former claimant disclosure
- Publication cross-project and stale-review binding
- Supersession target/replacement ownership
- Inbox mutation isolation
- Independent baseline candidate awaiting final evidence and parent validation.
  - Follow-up prompt: Review deferred unit default-mock-webhooks and close its stated proof gap.
- Awaiting independent parent validation and calibration against actual callable boundary.
  - Follow-up prompt: Review deferred unit EDGE-01 and close its stated proof gap.
