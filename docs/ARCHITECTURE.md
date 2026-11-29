# Architecture

```
                 Next.js 16 UI (static export, App Router, React 19, Tailwind v4)
                 apps/web  +  packages/domain  +  packages/contracts
                        |                                   |
               NEXT_PUBLIC_APP_MODE=local          NEXT_PUBLIC_APP_MODE=demo
                        |                                   |
               HttpGateway (fetch)                 DemoGateway (browser only)
               127.0.0.1:8000                      /demo-data/seed.json + localStorage
                        |                          TS engines (parity-tested)
                 FastAPI (apps/api)
   routes -> store (SQLAlchemy Core) -> PostgreSQL (authoritative, append-only triggers)
          -> research worker (Postgres job table: lease, retry, cancel, dedup)
          -> providers: World Bank API, SSRF-safe URL ingestion, Ollama, opt-in hosted, fixtures
          -> services: evidence, review, economics, decision, forecasts, export, model_eval
          -> DuckDB read models (single writer, atomic swap, allowlisted queries)
```

## Gateways
`apps/web/src/lib/gateway.ts` defines one `DataGateway` interface. `gateway-factory.ts` picks the implementation from the build-time mode; there is no fallback from local to demo. The demo gateway throws `DEMO_UNAVAILABLE` for live research, model reviews and idea generation, and the UI explains it.

## Deterministic core in two languages
| Concern | Python | TypeScript |
| --- | --- | --- |
| Economics (monthly model, break-even, LTV, runway, FX, breakpoints, sensitivity) | `services/economics.py` | `packages/domain/src/economics.ts` |
| Claim verification | `services/evidence.py` | `evidence.ts` |
| Review audit and agreement | `services/review.py` | `review.ts` |
| Readiness, confidence, decision gate | `services/decision.py` | `decision.ts` |
| Forecast hash chain | `services/forecasts.py` | `forecasts.ts` |
| Dossier export | `services/export.py` | `export.ts` |

`scripts/build_golden.py` writes Python outputs for every seed scenario, edge case, venture evaluation and verification case to `tests/parity/golden.json`; `packages/domain/test/parity.test.ts` requires exact equality. Both use 28 significant digits with half-even rounding.

## Data model (PostgreSQL)
`ventures`, `sources`, `source_snapshots`*, `evidence`*, `economic_observations`, `claims`, `research_runs`, `review_rounds`*, `scenarios`*, `experiments`, `forecast_events`*, `forecast_versions`*, `forecast_outcomes`*, `decisions`*, `audit_log`*. Tables marked * reject `UPDATE` and `DELETE` through the `vdos_forbid_mutation` trigger. Only an explicit user workspace reset or venture deletion sets `vdos.allow_cascade` for its own transaction.

The API returns venture aggregates in the same JSON shape as `packages/fixtures/seed/ventures.json`, so the UI has one type for both modes.

## Research jobs
`POST /api/v1/research-runs` enqueues a job keyed by a fingerprint of its input; a partial unique index on active runs deduplicates. Workers claim with `FOR UPDATE SKIP LOCKED`, hold a 180 s lease renewed at each step, retry up to 3 attempts, and `recover_expired` requeues runs whose worker died. Cancellation is cooperative between steps. Each step's status and detail is stored and shown.

## Review board
Roles: market (Ollama), finance (opt-in hosted provider), skeptic (Ollama). Reviewers run sequentially on one frozen bundle with a fixed system prompt that marks evidence as untrusted. Outputs must validate against a Pydantic schema (Ollama `format` JSON Schema, OpenRouter `json_schema`); two retries, then the reviewer is marked unavailable. Code rejects verdicts citing unknown evidence, unknown claims or unlinked evidence. Agreement counts only supported material claims both independent families reviewed. Same-family reviewers are never counted twice.

## Static export constraints
Every page is statically exported. Selected venture is a `?venture=` query parameter, read inside Suspense boundaries; data-driven workspaces render after mount so the prerendered HTML and first client render match. No server actions, route handlers, middleware or image optimizer.
