# Poll analysis backend

`createPollAnalysisAdapter` is an exported server adapter that turns a draft poll into a reviewable analysis. It does not create or modify a proposal, cast a ballot, choose a final decision, reserve resources or launch work. The web package exposes a narrow host seam and an explicit review-draft POST route. The proposal analysis editor consumes that route and offers selective transfer of a returned draft into its unsaved form. The provider remains disabled in production; the implemented interface does not establish live generation.

## Input and result

The input supplies a title, body, optional project context and the existing structured options. The request contains the data supplied by its caller; it performs no repository or project lookup. A successful result preserves option keys, order, labels and descriptions. It suggests separate ranges for future coding-agent inference tokens and developer person-minutes, records their basis, and retains existing risks alongside generated risks. Unknown estimates remain null; an explicit zero is a valid estimate.

The model may recommend no option when the supplied facts are insufficient. The result includes a conclusion and assumptions regardless. A recommendation includes those assumptions in its explanation and records the provider's returned model, response ID and generation timestamp. These fields are attached by the adapter, not invented by the generated JSON.

Provider-reported input/output/total token consumption describes this analysis call only. It is separate from the estimates of future implementation work. Missing usage stays null. Nothing converts tokens into money, infers a provider price or treats an estimate as metered consumption.

## Configuration and invocation

The default adapter returns `disabled` and makes no requests. `getPollAnalysisHost()` uses that default and is therefore also disabled without making an HTTP request. `createPollAnalysisHost({ adapter })` is the explicit injection point for a configured adapter or local fixture. The web host reads no environment variables, discovers no credentials and has no access to proposal, vote or task mutation methods.

An enabled adapter requires an explicit Responses API endpoint, configured model, API key and positive output-token allowance. A later composition task must supply those values deliberately; no live provider or paid inference was activated for this implementation.

```ts
const adapter = createPollAnalysisAdapter({
  mode: 'responses',
  endpoint: configuredResponsesEndpoint,
  apiKey: configuredApiKey,
  model: configuredModel,
  maxOutputTokens: approvedAnalysisOutputLimit,
});
const analyzer = createPollAnalysisHost({ adapter });
const result = await analyzer.analyzeDraft(draftPoll, cancellationSignal);
// Present result.status === 'ready' for human review before saving a proposal.
```

The request uses the [Responses API structured-output format](https://developers.openai.com/api/docs/guides/structured-outputs), with an explicit JSON schema and `store: false`. The schema requires one analysis for each supplied option. The adapter also checks option coverage, recommendation references, integer ranges, explanatory bases and reported usage totals before returning a usable draft.

HTTP failures, incomplete output, declined requests, malformed results, cancellation and timeout return explicit failure results. The timeout covers both response headers and body. There are no automatic retries or fallback models. A host must not announce a saved recommendation merely because generation succeeded.

## Review-draft route

An explicit `POST` to `/p/:projectSlug/proposals/:proposalId/analysis/draft` reads the current scoped proposal view and invokes the web host once. The caller must be the proposal author or a project maintainer, and the proposal must still be in discussion. No page loads, proposal reads or background process invoke analysis.

The request snapshots the saved title, body, revision, advisory and ordered options, including their keys and current token/developer estimates, bases, provenance and risks. Every disabled, ready or failed response includes the originating proposal revision and saved-proposal provenance. The request's abort signal reaches the adapter, where cancellation remains the typed `failed/cancelled` result when a response can still be delivered.

The route does not save the returned draft or call proposal, vote or task mutations. A ready result remains review material. The editor checks the originating proposal revision and option identity, transfers only explicitly selected fields and requires a separate save through the existing proposal-analysis update path. Generation or transfer alone is not a saved recommendation.

## Verification and remaining integration

Focused adapter tests exercise local fixture responses and a real loopback HTTP server through native fetch. Focused web tests establish the disabled default, zero-HTTP behavior, explicit fixture injection, saved proposal snapshot, one-call POST boundary, cancellation forwarding, zero application writes and preservation of typed results. Together they establish request shape, parsing, provenance, estimate/usage distinctions and ordinary transport behavior. They do not establish live provider compatibility, model recommendation quality, actual inference cost, production operation or user acceptance.

Pending work: configure an explicitly approved inference source and evaluate real outputs against representative projects. The review/save interface is implemented and distinguishes a returned draft from saved analysis. Existing polls and author-supplied advisory data remain unchanged; no live generation is claimed.
