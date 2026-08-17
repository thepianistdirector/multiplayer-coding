# Visual QA

Canonical generated anchor: `design/generated/01-explore.jpg`.

Implemented screens use the token system in `design/tokens/tokens.json` and `apps/web/app/globals.css`. Generated rasters are references and covers, not interactive UI.

Checks performed 2026-08-16:

- Landing `/` 200, contains “Join a project” and Neon Colony.
- Explore `/explore` 200, lists public projects, does not list Project Aster.
- Jams `/jams` 200, Agentic Game Jam 2026 present.
- Production `next build` emitted the full route inventory.
