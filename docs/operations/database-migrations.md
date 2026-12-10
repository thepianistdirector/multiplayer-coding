# Database migrations

The schema is the ordered SQL files in `packages/db/migrations/`. `migrate()` in `packages/db` applies the ones a database has not seen and records them in `_migrations`.

- Locally the app applies them itself with `DATABASE_MIGRATIONS_MODE=apply`.
- Staging and production use `DATABASE_MIGRATIONS_MODE=external`: apply migrations with the database owner role before deploying the code that needs them. The Worker's roles cannot change the schema.

## A new hosted database

Before the first migration, create the runtime roles `app_user` and `app_service` with strong generated passwords. Migrations 0002 and 0009 keep existing roles, and create missing ones with development passwords.

## Rules

1. Never edit a migration that has run in production. Add a new one.
2. A new tenant table gets row-level security in the same migration.
3. Rehearse on staging before production.
4. Before dropping or rewriting data, take a full dump and check that it restores.
5. `packages/server/tests/pg/project-needs.pg.test.ts` pins the number of migration files. Update it when you add one.
