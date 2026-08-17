<!-- generated-by: gsd-doc-writer -->
# ADR 0001 — Supabase Postgres and RLS

- **Status:** Accepted
- **Date:** 2026-08-16
- **Deciders:** MULTIPLAYER engineering

## Context

MULTIPLAYER needs a durable multi-tenant system of record for community data, state machines, entitlements, and audit. The beta must stay low-cost, enforce tenancy in the database (not only in application code), and support local development without a bespoke ops stack.

## Decision

Use **Supabase Postgres** as the system of record, **Supabase Auth** for identity, and **Row Level Security** on every tenant-bearing public table.

- Schemas: `public` (RLS-protected), `private` (service-only), optional `audit`.
- SQL migrations under `supabase/migrations/` are authoritative.
- Drizzle is the typed server access layer; it does not replace SQL for RLS, indexes, or functions.
- The service-role key never ships to clients.
- Local reset path: `pnpm db:reset`.

## Consequences

- Tenant isolation can be tested as SQL, independent of UI.
- Serverless deployments use the pooler URL.
- RLS predicates must stay index-friendly; recursive policies are forbidden.
- A policy bug is a Sev-1. The RLS matrix and automated tests are mandatory.
- Chat realtime can reuse the same project (ADR 0003) without a second database.
