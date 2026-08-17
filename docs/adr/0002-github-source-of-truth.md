<!-- generated-by: gsd-doc-writer -->
# ADR 0002 — GitHub as the Code Source of Truth

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

The product coordinates work around real software. Building native Git hosting, merge queues, and check infrastructure in v1 would delay the community and runner experience and duplicate GitHub.

## Decision

**Do not host Git in v1.** Implement a GitHub App (not a catch-all user OAuth token) for installations, repository links, webhooks, PR/check/release caches, and Project Runner short-lived installation tokens.

GitHub remains authoritative for repositories, branches, commits, pull requests, reviews, checks, and releases.

MULTIPLAYER remains authoritative for community, memberships, proposals, task revisions, build slots, pledges, manifests, leases, runner events, entitlements, credits, and reputation.

Personal Runner Git uses local `git` / `gh`. The platform never receives that token.

Default automation result: branch, commit, checks, **draft PR**. No auto-merge to a protected default branch. No automatic production deploy.

`GITHUB_MODE=mock` is required for local and CI.

## Consequences

- PR review UI must confirm actions with GitHub (or the mock) before showing success.
- Cached rows need ETags / cursors and a reconciliation job.
- Users without GitHub cannot complete code contributions; identity can still use magic link.
- Native Git hosting remains a v2+ question, not a hidden half-implementation.
