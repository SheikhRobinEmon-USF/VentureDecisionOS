# Project status

**Date:** 2026-11-29. **State:** MVP implemented through M9 in a local build environment. Public deployment pending repository creation.

## Milestones

| Milestone | Status | Evidence |
| --- | --- | --- |
| M0 Foundation | Done | pnpm + uv monorepo, FastAPI `/healthz`, Alembic, static export, CI workflow |
| M1 Venture & Ideas | Done | Venture CRUD with revision conflicts, three seeds, authored idea catalog, optional model ideas (503 when unavailable), local persistence and reset |
| M2 Sources & Evidence | Done | World Bank adapter with real pinned snapshot, SSRF-safe URL ingestion, immutable snapshots, code verification, Postgres research worker |
| M3 Research Dossier | Done | Claims, sources, mock competitor archetypes, segments, claim-linked SWOT, bottom-up market model that refuses to compute with missing inputs |
| M4 Forecast & Validation | Done | Hash-chained append-only versions, DB triggers, outcomes as separate records, missing follow-up state |
| M5 Economics & Simulator | Done | 6 to 24 month engine, FX vs PPP separation, sensitivity, capacity breakpoints, immutable scenario versions, Python/TS parity |
| M6 AI Review Board | Done, real-model run pending | Ollama and opt-in OpenRouter adapters, schema validation with retries, citation audit, family independence, contested states |
| M7 Decision Room | Done | Readiness rubric with Not scorable, confidence factors, gate precedence, labeled user override, Markdown/JSON export, print styles |
| M8 Premium UI & Demo | Done, deployment pending | Seven workspaces, responsive 320 to 1920 px, keyboard, axe clean, static demo |
| M9 Release QA | Done in sandbox | Tests below; clean migration from repo root verified |

## Commands run (2026-11-29)

| Command | Result |
| --- | --- |
| `cd apps/api && uv run pytest -q` | 74 passed |
| `pnpm test` (domain parity 33, contracts 29, web 3) | 65 passed |
| `pnpm typecheck`, `pnpm lint` | pass |
| `uv run --project apps/api ruff check apps/api scripts`, `ruff format --check` | pass |
| `pnpm --filter web build:e2e` then Playwright (demo, mobile, local with FastAPI + PostgreSQL) | 14 passed |
| `scripts/model_eval.py` | 20/20 synthetic cases passed |
| `scripts/verify_fixture_sources.py` | 0 problems |
| `scripts/export_openapi.py --check` | up to date |
| `scripts/check_no_secrets.py . apps/web/out-demo` | 0 findings |
| Live research run against api.worldbank.org through the API | succeeded: 8 observations, 8 verified claims; loopback URL blocked |

## Lighthouse (static demo, Lighthouse 13 mobile preset with simulated throttling, gzip server)

| Page | Performance | Accessibility | Best practices |
| --- | --- | --- | --- |
| `/` | 91 | 100 | 100 |
| `/ideas/` | 81 | 100 | 100 |
| `/research/` | 83 | 100 | 100 |
| `/review/` | 83 | 100 | 100 |
| `/economics/` | 75 | 100 | 100 |
| `/simulator/` | 62 | 100 | 100 |
| `/validation/` | 79 | 100 | 100 |
| `/decision/` | 79 | 100 | 100 |

Accessibility and best-practice targets are met. The performance target (90) is met on the landing page only. Workspaces render on the client after loading the seed JSON and running the engines; under 4x CPU throttling LCP is about 3.7 s (Simulator 5 s, TBT 720 ms from decimal-heavy sensitivity runs and the chart). Next steps: prerender seeded workspace content at build time, move sensitivity into a Web Worker, and split the seed JSON per venture.

## Performance follow-up (2026-12-01)
The Simulator and Economics Lab headings are now part of the exported HTML instead of waiting for the venture data, so the largest contentful paint is the static heading. Lighthouse 13.6, mobile preset with simulated throttling, local gzip server, two runs each:

| Page | Before | After | LCP before | LCP after |
| --- | --- | --- | --- | --- |
| `/simulator/` | 63 to 64 | 78 to 81 | 4.4 to 4.6 s | 0.76 s |
| `/economics/` | 69 to 70 | 78 to 79 | 3.6 to 3.7 s | 0.76 s |

Total blocking time is still 0.8 to 1.0 s from chart and engine scripts on load; the next step remains moving sensitivity into a Web Worker and splitting the seed JSON per venture. All 13 demo Playwright tests pass after the change.

## Screenshots
`docs/screenshots/01-landing.png` to `09-mobile-decision.png` (desktop 1440 px at 2x, mobile 390 px); `10` to `15` show the chart layer.

## ClinicFlow online booking comparison

Research Dossier now links NexHealth and Weave's official pages from the ClinicFlow competitor rows. Markdown and JSON dossiers carry the same vendor and claim IDs. The observations are unverified because no vendor page excerpts could be republished. The workflow price is Unknown for both vendors. [Source registry](SOURCE_REGISTRY.md)

The offline provenance checks, lint, type checks, PostgreSQL and TypeScript tests, Playwright walkthroughs and GitHub Pages static build passed locally. ClinicFlow's readiness, confidence and Experiment recommendation matched the previous seed. Existing local workspaces can apply the source migration and refresh just the comparison with `make migrate seed`.

## Assumption Breakpoint Analysis

The Simulator ranks six editable assumptions by the smallest relative change that flips cash viability. Adjacent values show the limiting cash balance and month. Users can attach a venture claim, inspect its provenance, and save the link with an immutable scenario version. Golden tests substitute the boundary values into the engine in both currencies. The capacity-step regression covers a viable interval between unviable endpoints.

## Evidence Expiration Monitor

The Research Dossier groups evidence by record and follows dependencies to claims, market sizing inputs, and linked scenario assumptions. The Decision Room evaluates review deadlines against both the current decision and evidence tracked in saved decisions. Days are based on the immutable cited snapshot. Expiration is advisory and leaves the original verification states and forecast hashes intact.

## Cross-Venture Research Budget Planner (added 2026-12-19, Week 3 plan item 07)
Planner at `/validation/budget/` in demo and local modes; Python engine with a TypeScript twin; API `POST /api/v1/research-budget/plan`, `POST/GET /api/v1/research-budget/plans`; append-only storage (migration 0003, verified on a fresh and on an existing populated database).

Acceptance evidence:
- 12 hand-checked allocation fixtures (`tests/fixtures/research_budget_fixtures.json`) and 5 refusal cases. Selected tests never exceed the cost or effort limit; results match an independent `itertools` brute-force oracle on every fixture and on 120 random plans (Hypothesis), and do not depend on candidate order.
- Duplicate assumptions are never counted twice (engine, fixtures, properties and E2E).
- Saving a new budget creates a new plan; earlier plans are unchanged and the table rejects UPDATE; forecasts, outcomes, decisions, scenarios, claims and experiments are byte-identical after saving plans.
- Python and TypeScript produce identical plans and error messages for all 17 fixtures (golden parity).
- On the fictional seeds with the illustrative (SIMULATED) numbers, $1,500 and 50 h select 4 tests across 3 ventures (score 285, $1,500.00, 49.00 h) and cover 4 of 9 key assumptions; the oracle agrees.

Tests run 2026-12-19: backend 114 passed; domain 57, contracts 32, web 3 passed; Playwright 22 passed (demo, mobile, local with FastAPI + PostgreSQL), including axe on the new page; no horizontal overflow at 320, 375 and 768 px. Not measured: Lighthouse on the new page. KPI is defined (share of key uncertain assumptions covered within budget and time) but no real planning usage exists to report.

## Multiple ventures (added 2026-11-30)
Sidebar ventures list with New venture dialog, recent ordering, search, rename and delete, in demo and local modes. E2E: 16/16 pass, including isolation between ventures and PostgreSQL persistence.

## Data visualization (added 2026-11-29)
Donut, treemap, heat maps, world map, index bars, area, stacked bars, step line, radar and meters across all seven workspaces; palette validated in both themes; no horizontal overflow at 375 px; axe scans clean; 14/14 E2E pass after the change. Lighthouse was not re-measured after adding charts; expect the chart pages to be somewhat heavier (ECharts loads lazily per page).

## Not done or not verifiable here
- **Real Ollama review:** Ollama's install and model hosts were unreachable from the build sandbox. Adapters are tested against protocol-faithful mocks. To verify: `ollama pull qwen3:4b`, set `OLLAMA_MARKET_MODEL`, run a review round and `scripts/model_eval.py --ollama qwen3:4b`.
- **Hosted reviewer:** implemented and mock-tested; not called (no key, by design).
- **`docker compose up`:** compose file and API Dockerfile written but not executed (no Docker daemon in the sandbox). PostgreSQL 16 was run natively for all tests.
- **GitHub Pages:** workflow written; not deployed because the `VentureDecisionOS` repository has not been created (PRD: create only with the owner's approval). Do not treat the demo as deployed until the Pages URL is verified.
- **macOS 16 GB constrained mode:** reviewers run sequentially with bounded tokens and `keep_alive` of 30 s, not measured on hardware.
- Census, BLS, IMF, FRED and Bangladesh government adapters are not implemented; affected claims show as missing or unverified.

## Next milestone
Create the repository, push, enable Pages, verify direct-route refresh on the live URL, then run the real Ollama acceptance step and record it here.
