# Agent instructions (Codex and other coding agents)

Read `docs/PRD.md` (feature truth), `docs/DEVELOPMENT_GUIDE.md`, `docs/DECISIONS.md` and `docs/PROJECT_STATUS.md` before changing code.

## Non-negotiables
- Never fabricate sources, statistics, competitor data, model outputs, evaluation results or user data. Unavailable means shown as unavailable.
- Models may propose; code verifies. Model prose never sets scores, evidence grades or decisions.
- Money is decimal (Python `Decimal`, TS `decimal.js` with 28 digits, half-even). No binary floats in money paths.
- Economics, evidence, review, decision and forecast logic exist twice (Python and `packages/domain`). Change both, then run `scripts/build_golden.py` and `pnpm --filter @vdos/domain test`.
- Forecast versions, outcomes, snapshots, scenarios, review rounds and decisions are append-only (PostgreSQL triggers). Corrections are new records.
- PPP is context only. FX direction is always "1 USD = X local".
- The public demo must never call a backend, model or third-party host. Keep `NEXT_PUBLIC_APP_MODE=demo` builds free of server features (no route handlers, server actions, middleware).
- No secrets in git or bundles; `.env.example` holds placeholders only.
- Commits are authored by Sheikh Robin Emon only. Do not add co-author trailers.
- Do not modify the Hospital-Ops-Copilot, Model-ROI-AI, Paylineage or UIUXPortfolio projects.

## Commands
- API tests: `cd apps/api && uv run pytest -q`
- Lint: `uv run --project apps/api ruff check apps/api scripts` and `pnpm lint`
- JS tests and types: `pnpm test`, `pnpm typecheck`
- E2E: `pnpm --filter web build:e2e && pnpm test:e2e`
- OpenAPI: `uv run --project apps/api python scripts/export_openapi.py` after changing routes
