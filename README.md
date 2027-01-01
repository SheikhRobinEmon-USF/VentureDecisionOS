# Venture Decision OS

A research workbench for evaluating early-stage venture ideas in the United States and Bangladesh. Each venture has claims checked against saved sources, reviewer verdicts with audited citations, a 24-month cash model, experiments, forecasts and a rule-based recommendation.

It runs in two modes: a local app (Next.js, FastAPI, PostgreSQL, optional Ollama) and a static public demo that runs the same TypeScript engines in the browser.

![Landing](docs/screenshots/01-landing.png)

| Research Dossier | Economics Lab |
| --- | --- |
| ![Research charts](docs/screenshots/10-charts-research.png) | ![Economics map](docs/screenshots/11-charts-economics-map.png) |
| **AI Review Board** | **Venture Simulator** |
| ![Review heat map](docs/screenshots/12-charts-review-heatmap.png) | ![Simulator charts](docs/screenshots/13-charts-simulator.png) |

## Data in this repository

| Item | Source |
| --- | --- |
| ClinicFlow, Shonar Budget, AuditBridge | Fictional sample ventures. Their assumptions are simulated and labeled as such. |
| US and Bangladesh indicators (FX, PPP, GDP and GNI per capita, population, Internet use, account ownership) | World Bank Indicators API snapshot, stored with retrieval time, period and SHA-256 digest. |
| Competitors | ClinicFlow compares NexHealth and Weave using links to their official pages. The booking observations are unverified because the page text could not be stored under the vendors' terms, and workflow prices are unknown. Shonar Budget and AuditBridge use unnamed example competitors. |
| Review rounds in the seed data and demo | Written by hand. No model produced them. |
| Live model reviews | Local mode with Ollama, plus an optional hosted reviewer. Not available in the demo. |
| Forecast outcomes in the demo | Illustrative. |
| Success probability | Not computed. Forecast probabilities are labeled uncalibrated. |

## Modes

- **Local**: the Next.js static export talks to FastAPI on `127.0.0.1:8000`, with PostgreSQL, a research job worker, restricted source fetching, DuckDB read models and optional Ollama or hosted reviewers.
- **Public demo**: the same UI built with `NEXT_PUBLIC_APP_MODE=demo`. It loads the seed JSON, runs the TypeScript engines (tested for parity with Python), stores changes in `localStorage` and makes no network calls to a backend or model.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Features

### Multiple ventures

The sidebar lists ventures by last opened. Create, search, rename and delete them there. Each venture has its own claims, sources, scenarios, reviews, forecasts and decisions, and switching ventures keeps the current workspace open.

### Assumption breakpoints

For price, variable cost, fixed costs, acquisition cost, new customers and churn, the Simulator finds the nearest value at which the lowest month-end cash balance changes sign, holding the other inputs fixed. An input can be linked to a claim; the link is saved with a new scenario version and cleared when the input is edited.

Money steps in cents; customers and churn step in 0.0001. The search runs from zero to the larger of four times the current value or 10,000 (100 for new customers), with churn capped at 100%. If no boundary is found in range, or the search hits its work limit, the Simulator says so. API clients can request breakpoints with `POST /api/v1/economics/compute?include_breakpoints=true`.

### Evidence expiration

**Research Dossier, Evidence expiration** lists review dates for each snapshot and the claims that depend on it. Review periods run from the capture date: 90 days for vendor pages, 365 for official datasets and 180 for everything else. Records are due soon within 30 days of that date and expired after it; a missing capture date shows as Unknown. A new snapshot restarts the period for the claims that cite it.

The Decision Room flags current and saved decisions that rely on expired evidence and reports the share of saved decisions still supported by current evidence. Exported dossiers include the assessment.

### Research budget

**Validation & Forecasts, Research budget** (`/validation/budget/`) plans tests across up to five ventures. It suggests one test per uncertain key assumption (critical, material and not verified, or verified with expired evidence), reusing existing experiments where they fit. You enter cost, hours and a 0 to 100 priority score per test and one budget in USD or BDT (costs are not converted). The planner checks every combination of up to 15 tests and returns the highest-scoring set within both limits, with at most one test per assumption. Ties go to lower cost, then lower effort, then more ventures covered, then test ID. Each excluded test shows the reason.

Saved plans cannot be edited (a PostgreSQL trigger locally, browser storage in the demo). **Fill illustrative numbers** fills the sample ventures with example values labeled Simulated.

![Research budget planner](docs/screenshots/16-research-budget-plan.png)

### Experiment order

Experiments can list prerequisite experiments in the same venture. A prerequisite is met only when the upstream experiment succeeded with a confirmed outcome. Until then the downstream experiment cannot start or record a result; the API returns 409 `PREREQUISITE_UNMET` and the demo refuses the same way. Planning (Proposed or Planned) is always allowed.

The **Experiment order** card shows a topological order with stages, a dependency graph, each experiment's state (Ready, Waiting, Running, Satisfied, Awaiting confirmation, Closed or Blocked) and the next test to run, which the Decision Room also uses. It also reports how many started experiments had their prerequisites met at the time; starts recorded before this feature existed are counted separately.

Self links, unknown or duplicate IDs and cycles are rejected with 422 `INVALID_DEPENDENCY` and the loop, for example `cf-exp-0 -> cf-exp-1 -> cf-exp-0`. Link changes go to the audit trail. ClinicFlow's seed has two upstream tests (a front-desk time study and an integration check) before its paid pilot; reset the workspace in Settings to load them into an existing database.

![Experiment order](docs/screenshots/18-validation-dependency-plan.png)

### Customer concentration

**Venture Simulator, Customer concentration** (`/simulator/concentration/`) shows how much revenue depends on a few customers or segments. For a saved scenario, enter up to 25 customers or segments with their current monthly revenue. The page shows the largest share, the top three share, HHI, how many entries make up half of revenue and a level (moderate from 10% largest share, high from 25%; these are policy thresholds).

Tick entries to lose and pick a month: their share of modeled revenue and variable cost is removed from that month on, and the 24-month cash outlook is recalculated next to the base scenario. Fixed, step and acquisition costs are unchanged. A table ranks the effect of losing each entry on its own. Analyses are saved as new records and never change the scenario. **Fill example mix** adds made-up rows labeled Simulated.

![Customer concentration](docs/screenshots/19-customer-concentration.png)

## Quick start (local full mode)

Prerequisites: Node.js 22+, pnpm 10, Python 3.12+, [uv](https://docs.astral.sh/uv/), PostgreSQL 16 (Docker Desktop or a local install). Ollama is optional.

```bash
cp .env.example .env
pnpm install --frozen-lockfile
uv sync --project apps/api
docker compose up -d db
uv run --project apps/api alembic -c apps/api/alembic.ini upgrade head
uv run --project apps/api python scripts/seed_data.py
```

Then, in two terminals:

```bash
uv run --project apps/api uvicorn venture_os.main:app --app-dir apps/api/src --host 127.0.0.1 --port 8000 --reload
```

```bash
pnpm --filter web dev
```

Open http://localhost:3000. `make bootstrap`, `make dev`, `make api`, `make web`, `make test`, `make demo` and `make doctor` wrap the same commands.

Without Docker, point `DATABASE_URL` in `.env` at any PostgreSQL 16 you run yourself (role `venture`, database `venture_os`).

For an existing local workspace, run `make migrate seed` to add the ClinicFlow comparison and preserve saved work.

### Running a real local review with Ollama

```bash
ollama pull qwen3:4b
```

Set `OLLAMA_MARKET_MODEL=qwen3:4b` (and optionally `OLLAMA_SKEPTIC_MODEL`) in `.env`, restart the API, and press **Start new review round** in the AI Review Board. Reviewers run one at a time, which suits a 16 GB machine. An Aligned status needs a second, different model family (for example the optional hosted reviewer); with one family the board shows `LIMITED_INDEPENDENCE`. Any 3B to 4B model works; check its license first.

## Public demo

```bash
uv run --project apps/api python scripts/build_public_demo.py --base-path /VentureDecisionOS
```

```bash
NEXT_PUBLIC_BASE_PATH=/VentureDecisionOS node scripts/serve_static.mjs apps/web/out 4173
```

`.github/workflows/pages.yml` builds and deploys `apps/web/out` to GitHub Pages (base path taken from the Pages configuration) after a secret scan.

## Tests

| Command | What it checks |
| --- | --- |
| `cd apps/api && uv run pytest -q` | 203 tests: customer concentration fixtures and oracle; validation dependency fixtures, permutation oracle and cycle properties; research budget planner fixtures, brute-force oracle and properties; economics formulas and properties (Hypothesis), evidence verification, review audit and agreement, decision gate, forecast hash chain, SSRF guards, provider adapters, DuckDB analytics, API and PostgreSQL append-only triggers |
| `pnpm test` | Python/TypeScript parity on golden fixtures, OpenAPI contract coverage, formatting |
| `pnpm --filter web build:e2e` then `pnpm test:e2e` | 27 Playwright tests: every demo route, axe accessibility, mobile, keyboard, the budget, dependency and concentration pages, and the local golden walkthrough against FastAPI and PostgreSQL |
| `uv run --project apps/api python scripts/model_eval.py` | 20 synthetic review bundles; every scripted failure mode must be caught |
| `uv run --project apps/api python scripts/verify_fixture_sources.py` | Pinned snapshot digests and claim states reproduce |
| `python3 scripts/check_no_secrets.py . apps/web/out` | No credentials in the repo or the public bundle |

If Playwright's bundled browser is not installed, set `PLAYWRIGHT_CHROMIUM_PATH` to an existing Chromium.

## Repository layout

```
apps/api        FastAPI, SQLAlchemy, Alembic, research worker, providers, tests
apps/web        Next.js 16 App Router UI (static export), Playwright E2E
packages/domain Deterministic TypeScript engines (economics, concentration, evidence, review, decision, forecasts, export)
packages/contracts  OpenAPI exported from FastAPI and the client endpoint table checked against it
packages/fixtures   Pinned World Bank snapshot, curated vendor source records and the seed ventures
scripts         seed, golden fixtures, demo build, secret scan, source verification, evaluation
docs            PRD, guide, architecture, threat model, sources, decisions, status, evaluation, limitations
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/DECISIONS.md)
- [Project status and measured results](docs/PROJECT_STATUS.md)
- [Threat model](docs/THREAT_MODEL.md), [source registry](docs/SOURCE_REGISTRY.md)
- [Model evaluation](docs/MODEL_EVAL.md), [demo limitations](docs/DEMO_LIMITATIONS.md)
- [Competitor research workflow and paid monitoring option](docs/CONSULTANCY.md)

Not financial, legal or investment advice. "Venture Decision OS" is a working name and is not trademark-cleared.

## License

MIT. See [LICENSE](LICENSE).
