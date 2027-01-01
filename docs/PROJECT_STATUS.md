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
`docs/screenshots/01-landing.png` to `09-mobile-decision.png` (desktop 1440 px at 2x, mobile 390 px); `10` to `15` show the chart layer; `16` and `17` the research budget planner; `18` to `20` the validation dependency planner (plan and graph, refused start, refused cycle).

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

Tests run 2026-12-19: backend 114 passed; domain 57, contracts 32, web 3 passed; Playwright 22 passed (demo, mobile, local with FastAPI + PostgreSQL), including axe on the new page; no horizontal overflow at 320, 375 and 768 px. Not measured at the time: Lighthouse on the new page (measured on 2026-12-26: 94 to 97, see the performance section). KPI is defined (share of key uncertain assumptions covered within budget and time) but no real planning usage exists to report.

## Validation Dependency Planner (added 2026-12-26, Week 4 plan item 6)
Prerequisite links on experiments, cycle rejection, deterministic execution order, next eligible activity and the prerequisite KPI, in demo and local modes. Python engine (`services/validation_dependencies.py`) with a TypeScript twin (`packages/domain/src/validation-dependencies.ts`); API `GET /api/v1/ventures/{vid}/validation-plan`, and `prerequisite_ids` on experiment create and patch; start enforcement in the store and in the demo gateway.

Acceptance evidence:
- All 20 valid dependency fixtures (`tests/fixtures/validation_dependency_fixtures.json`, hand-checked) produce the expected execution order, and each order is checked to place every test after its prerequisites. Expected states, stages, next activity and KPI values match.
- Every cyclic case is rejected: 5 cycle fixtures (2, 3 and 4 nodes, a cycle beside a valid root, a cycle inside a larger graph) plus the self-link, unknown and duplicate cases, each with an exact error message. 150 random graphs (Hypothesis) are rejected exactly when a brute-force permutation oracle finds no valid order; for the rest, the order is valid, stages equal the longest-path depth and the order does not depend on input order.
- Python and TypeScript give identical plans and error messages for all 28 fixtures (golden parity).
- API: a start is refused with 409 while either upstream test lacks confirmed evidence and allowed afterwards (KPI then 3 of 3); cycles, self links and cross-venture links are refused with 422 and nothing is stored; link changes are audited; decision and forecast rows are byte-identical before and after link edits.
- E2E (demo and local): refusal message, cycle refusal in the editor, unlock after confirmed outcomes, next activity, and the Decision Room's next experiment.

Tests run 2026-12-26: backend 145 passed at the time; domain 85, contracts 33, web 6 passed (including demo-gateway regression tests: patched fields are kept, start refusal, cycle rejection); Playwright 24 passed (demo, mobile, local with FastAPI + PostgreSQL) including axe; no horizontal overflow at 320, 375 and 768 px; ruff, types, lint, OpenAPI check, golden reproducibility and secret scan pass. The KPI is defined and computed, but no real experiment history exists to report a value; the 3 of 3 above comes from a test fixture. Proposed KPIs and thresholds are development targets, not business results.

## Customer Concentration Risk Simulator (added 2027-01-01, Week 5 plan item 8)
A page under the Venture Simulator (`/simulator/concentration/`) for a venture's saved scenario: enter a revenue mix by customer or segment, see largest share, top three share, HHI, the number of entries making up half of revenue and a concentration level, test losing one or more entries from a chosen month, and compare the effect of each loss on its own. Python engine (`services/concentration.py`) with a TypeScript twin (`packages/domain/src/concentration.ts`); API `POST /api/v1/ventures/{vid}/concentration` (preview), `POST` and `GET /api/v1/ventures/{vid}/concentration-analyses`; append-only `concentration_analyses` table (migration 0004). The demo computes in the browser and saves to browser storage.

Acceptance evidence:
- All 25 concentration fixtures (`tests/fixtures/concentration_fixtures.json`) reconcile with an independent exact-fraction oracle in `tests/test_concentration.py` (shares, HHI, lost revenue, ending cash, cash-out month). 12 of them also match values worked out by hand on a 6-month scenario.
- 15 invalid requests are refused with exact messages. 150 random mixes (Hypothesis) keep HHI between the even-mix and single-customer bounds, never gain cash from a loss, cost no more when a loss starts later, and give the same result in any account order.
- Python and TypeScript give identical results and error messages for all 40 cases (golden parity).
- API: history is newest first per venture, `UPDATE` and `DELETE` are rejected by the trigger, saves are audited, and scenario, forecast, decision, claim and experiment rows are byte-identical before and after saving.
- E2E: hand-checked metrics in the demo, loss test, save, reload and load back, no new scenario version, invalid amounts refused, example rows labeled; local mode saves through the API and the browser preview matches the API result.

Tests run 2027-01-01: backend 203 passed; domain 126, contracts 36, web 6 passed; Playwright 27 passed (demo, mobile, local with FastAPI + PostgreSQL) including axe on the new page; no horizontal overflow on the new page at 320, 375 and 768 px. The KPIs (largest-customer exposure, sensitivity of ending cash to each loss) are computed from entered or example mixes; no real customer data exists, so no value is reported as a result.

## Performance and layout-stability fixes (2026-12-26)
Measured with Lighthouse 13.9, mobile preset, simulated throttling, local gzip server, two runs per page. "Before" is the same day's build before these fixes.

| Page | Performance before | Performance after | LCP after | TBT after | CLS after |
| --- | --- | --- | --- | --- | --- |
| `/` | 97 to 99 | 96 | 0.8 s | 210 ms | 0 |
| `/ideas/` | 70 to 72 | 86 | 0.8 s | 540 to 560 ms | 0.026 |
| `/research/` | 74 to 75 | 88 to 90 | 0.8 s | 400 to 470 ms | 0 |
| `/review/` | 87 to 88 | 97 to 99 | 0.8 s | 150 to 190 ms | 0 |
| `/economics/` | 82 to 83 | 84 | 0.8 s | 630 to 640 ms | 0 |
| `/simulator/` | 96 to 97 | 97 to 98 | 0.8 s | 160 to 190 ms | 0 |
| `/validation/` | 71 to 74 | 97 to 98 | 0.8 s | 150 to 200 ms | 0 |
| `/validation/budget/` | 84 to 86 | 94 to 97 | 0.8 s | 190 to 300 ms | 0 |
| `/decision/` | 64 to 68 | 96 to 98 | 0.8 s | 180 to 220 ms | 0 |
| `/settings/` | 87 to 88 | 96 to 98 | 0.8 s | 180 to 220 ms | 0 |
| `/methodology/` | 97 | 95 to 98 | 0.8 s | 160 to 250 ms | 0 |

Accessibility, best practices and SEO are 100 on every page. Landing-page desktop CLS went from 0.178 to 0.003, and CLS on the workspace pages from 0.079 to 0. What changed:
- Workspace headings for Ideas, Research, Review, Validation, Budget, Decision Room and Settings are part of the exported HTML. The Research heading is now "What is known, and how we know it", with the venture name, idea and labels in a section below it (added 2026-12-29 at the owner's request). The Decision Room heading is now "The recommendation and its reasons", with the venture named in the line below it (screenshots 07 and 14 show the earlier heading).
- Metric-matched fallback fonts (Georgia and Arial scaled to Fraunces and Manrope) stop the hero heading from gaining a line when the web font arrives. They were checked here with Gelasio and Liberation Sans, which are metric-compatible with Georgia and Arial; real Georgia and Arial were not available in the sandbox.
- `main` reserves the viewport height, so the footer no longer jumps when a workspace renders, and the landing card reserves space for lines that load later.
- Charts load ECharts only when they come within 300 px of the viewport, and ECharts is imported through one tree-shaken module (about 740 KB instead of about 918 KB across four chunks).

Still below the target of 90: Ideas and Economics (about 340 ms of ECharts start-up for charts visible on load), and Research on one of two runs (88 and 90). Next step: move engine and chart work off the main thread.

## Multiple ventures (added 2026-11-30)
Sidebar ventures list with New venture dialog, recent ordering, search, rename and delete, in demo and local modes. E2E: 16/16 pass, including isolation between ventures and PostgreSQL persistence.

## Data visualization (added 2026-11-29)
Donut, treemap, heat maps, world map, index bars, area, stacked bars, step line, radar and meters across all seven workspaces; palette validated in both themes; no horizontal overflow at 375 px; axe scans clean; 14/14 E2E pass after the change. Lighthouse was not re-measured at the time; see the 2026-12-26 performance section for current numbers.

## Not done or not verifiable here
- **Real Ollama review:** Ollama's install and model hosts were unreachable from the build sandbox. Adapters are tested against protocol-faithful mocks. To verify: `ollama pull qwen3:4b`, set `OLLAMA_MARKET_MODEL`, run a review round and `scripts/model_eval.py --ollama qwen3:4b`.
- **Hosted reviewer:** implemented and mock-tested; not called (no key, by design).
- **`docker compose up`:** compose file and API Dockerfile written but not executed (no Docker daemon in the sandbox). PostgreSQL 16 was run natively for all tests.
- **GitHub Pages:** the repository exists and the "Deploy public demo" workflow succeeds on every push to `main`. The Pages source is still "Deploy from a branch", so GitHub also runs its own Jekyll "pages build and deployment" on each push, and whichever finishes last is served. The owner needs to set Settings → Pages → Source to "GitHub Actions". The live URL (https://sheikhrobinemon-usf.github.io/VentureDecisionOS/) cannot be reached from the build sandbox, so it is not verified here.
- **macOS 16 GB constrained mode:** reviewers run sequentially with bounded tokens and `keep_alive` of 30 s, not measured on hardware.
- Census, BLS, IMF, FRED and Bangladesh government adapters are not implemented; affected claims show as missing or unverified.

## Next milestone
Create the repository, push, enable Pages, verify direct-route refresh on the live URL, then run the real Ollama acceptance step and record it here.
