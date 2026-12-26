# Venture Decision OS

An evidence-first venture research workbench. Give it a business idea, a market (United States and/or Bangladesh) and constraints; it keeps sourced facts apart from assumptions, lets independent reviewers disagree in the open, runs deterministic economics in the right currency units, locks forecasts you cannot quietly rewrite, and produces a decision you can audit.

> Know what the evidence says, what it doesn't say, what assumptions matter most, and what to test next.

![Landing](docs/screenshots/01-landing.png)

| Research: verification donut and treemap | Economics: map and US = 100 index |
| --- | --- |
| ![Research charts](docs/screenshots/10-charts-research.png) | ![Economics map](docs/screenshots/11-charts-economics-map.png) |
| **Review: verdict heat map** | **Simulator: cash, customers, stacked costs** |
| ![Review heat map](docs/screenshots/12-charts-review-heatmap.png) | ![Simulator charts](docs/screenshots/13-charts-simulator.png) |

## What is real and what is not

| Item | Status |
| --- | --- |
| ClinicFlow, Shonar Budget, AuditBridge | Fictional ventures. Internal assumptions are simulated and labeled. |
| US and Bangladesh indicators (FX, PPP, GDP and GNI per capita, population, Internet use, account ownership) | Real. Pinned World Bank Indicators API snapshot with retrieval time, reporting period and SHA-256 digests. |
| Competitors | ClinicFlow compares NexHealth and Weave on online booking using linked official vendor pages. Booking observations are unverified because the page text could not be retained under the vendors' terms. The workflow price is Unknown for both. Shonar Budget and AuditBridge use mock archetypes. |
| Review rounds in the seed and public demo | Authored synthetic fixtures. No model produced them; they are labeled that way everywhere. |
| Live model reviews | Local mode with Ollama (and an optional opt-in hosted family). Not run in the public demo. |
| Forecast outcomes in the demo | Illustrative, never presented as observed evidence. |
| Success probability | Deliberately not computed. Forecast probabilities are labeled UNCALIBRATED. |

## Work on many ideas at once

The sidebar lists every venture you are working on, most recently opened first, like a chat history. **New venture** starts one from a name, an idea and markets; search, rename and delete are inline. Each venture keeps its own claims, sources, scenarios, reviews, forecasts and decisions, and switching keeps you in the same workspace.

## Two runtime modes, one UI

- **Local full mode**: Next.js (static export) in the browser talks to FastAPI on `127.0.0.1:8000`, backed by PostgreSQL, a durable research job worker, SSRF-hardened source ingestion, DuckDB analytical read models and optional Ollama or hosted reviewers.
- **Public demo**: the same UI built with `NEXT_PUBLIC_APP_MODE=demo`. It loads the pinned seed JSON, runs the same deterministic engines in TypeScript (parity-tested against Python), keeps changes in `localStorage`, and never contacts a backend or model.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Assumption Breakpoint Analysis

The Simulator finds the closest cash-viability boundary for price, variable cost, fixed costs, customer acquisition cost, new customers and churn. It keeps the other inputs fixed and reports adjacent values where the lowest month-end cash balance changes sign. Use **Claim evidence** to attach a venture claim and save the association in a new scenario version. Editing that input clears its association so you can review the claim against the new value.

Money moves in local-currency cents. Expected customers and the churn fraction move in increments of 0.0001. The search extends down toward zero and up to the greater of four times the current input or 10,000 for monetary inputs and 100 for new customers. Churn is bounded at 100%. The Simulator reports when no boundary is found in the searched range or the search reaches its work limit. Local API clients can opt in with `POST /api/v1/economics/compute?include_breakpoints=true`.

## Evidence Expiration Monitor

Open **Research Dossier → Evidence expiration** to inspect review deadlines and the claims and assumptions that depend on each record. The policy uses the cited snapshot's capture date, with 90 days for official vendor pages, 365 days for official datasets, and 180 days for other evidence. A deadline is due soon within 30 days and expired on its review date. Missing or unusable capture dates are Unknown. A replacement snapshot starts a new deadline for claims that cite it.

The **Decision Room** flags current and saved decisions whose supporting evidence has expired. It reports the share of tracked saved decisions with current supporting evidence. Earlier decisions without recorded freshness data appear separately. Original claims, recommendations, and forecast hashes are preserved. Markdown and JSON dossiers include the current expiration assessment. The demo checks its pinned evidence locally.

## Cross-Venture Research Budget Planner

Open **Validation & Forecasts → Plan research budget across ventures** (`/validation/budget/`). Pick up to five ventures; the planner suggests one candidate test per uncertain key assumption (critical, material, and not verified, or verified with expired evidence), reusing existing experiments where they test that assumption. Enter each test's cost, effort hours and a 0 to 100 information-value score, then one budget in a single currency (USD or BDT, never converted). The planner checks every combination of up to 15 eligible tests and recommends the set with the highest total score that fits both the cost and the effort limit, with at most one test per assumption. Ties break on lower cost, lower effort, more ventures covered, then test ID. Every excluded test states why (supported claim, invalid input, exceeds a limit alone, duplicate assumption, or the extra budget or hours it would need), and the plan reports remaining capacity and how many key assumptions are covered.

Saved plans are append-only (a PostgreSQL trigger in local mode, browser storage in the demo): a new budget creates a new plan and earlier plans, forecasts and decisions are never edited. Each selected test carries its claim, evidence, experiment and the venture's latest decision snapshot ID. Scores are the user's relative priorities, not calibrated returns. **Fill illustrative numbers** loads made-up, SIMULATED values for the fictional seed ventures.

![Research budget planner](docs/screenshots/16-research-budget-plan.png)

## Validation Dependency Planner

Each experiment can name prerequisite experiments in the same venture (**Define a new experiment → Prerequisites**, or **Edit prerequisites** in the planner). A prerequisite counts as satisfied only when the upstream experiment SUCCEEDED with a CONFIRMED outcome. Until then the downstream test cannot be started or given a result: the API answers 409 `PREREQUISITE_UNMET` and the demo refuses the same way, naming each missing upstream test. Planning ahead (PROPOSED or PLANNED) is always allowed.

The **Validation dependency planner** card in Validation & Forecasts shows:
- a deterministic execution order: every test after all of its prerequisites, ties broken by the experiment log (creation time, then ID), with stages (one more than the deepest prerequisite) and a layered dependency graph;
- each test's state: Ready, Waiting, Running, Satisfied, Awaiting confirmation (succeeded but not CONFIRMED), Closed (failed, inconclusive or abandoned) or Blocked (an upstream test closed without evidence);
- the next eligible research activity (a PLANNED test that is Ready, else any Ready test); the Decision Room's next experiment uses the same rule;
- the KPI: of the tests started since start checks were recorded, how many started with every prerequisite satisfied. Starts recorded before this feature are counted as unrecorded, not as satisfied.

Self links, duplicate or unknown IDs and circular dependencies are rejected on create and on edit (422 `INVALID_DEPENDENCY` with the exact loop, for example `circular dependency: cf-exp-0 -> cf-exp-1 -> cf-exp-0`), and nothing is stored. Link changes are written to the audit trail. Decisions, forecast versions and outcomes are never touched. ClinicFlow's seed now has two fictional upstream tests (front-desk time study, practice-suite integration check) that the paid pilot depends on. An existing local database keeps its experiments; use **Settings → Reset local workspace** (or **Reset demo data** in the demo) to load the new seed.

![Validation dependency planner](docs/screenshots/18-validation-dependency-plan.png)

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

Set `OLLAMA_MARKET_MODEL=qwen3:4b` (and optionally `OLLAMA_SKEPTIC_MODEL`) in `.env`, restart the API, and press **Start new review round** in the AI Review Board. Reviewers run sequentially to suit a 16 GB Mac. A second, genuinely different model family (for example an opt-in hosted reviewer) is required before the board can show `ALIGNED`; one family is shown as `LIMITED_INDEPENDENCE`. Any installed 3B to 4B model works; check its license before use.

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
| `cd apps/api && uv run pytest -q` | 145 tests: validation dependency fixtures, permutation oracle and cycle properties; research budget planner fixtures, brute-force oracle and properties; economics formulas and properties (Hypothesis), evidence verification, review audit and agreement, decision gate, forecast hash chain, SSRF guards, provider adapters, DuckDB analytics, API and PostgreSQL append-only triggers |
| `pnpm test` | Python/TypeScript parity on golden fixtures, OpenAPI contract coverage, formatting |
| `pnpm --filter web build:e2e` then `pnpm test:e2e` | 24 Playwright tests: every demo route, axe accessibility, mobile, keyboard, the budget and dependency planners, and the local golden walkthrough against FastAPI and PostgreSQL |
| `uv run --project apps/api python scripts/model_eval.py` | 20 synthetic review bundles; every scripted failure mode must be caught |
| `uv run --project apps/api python scripts/verify_fixture_sources.py` | Pinned snapshot digests and claim states reproduce |
| `python3 scripts/check_no_secrets.py . apps/web/out` | No credentials in the repo or the public bundle |

If Playwright's bundled browser is not installed, set `PLAYWRIGHT_CHROMIUM_PATH` to an existing Chromium.

## Repository layout

```
apps/api        FastAPI, SQLAlchemy, Alembic, research worker, providers, tests
apps/web        Next.js 16 App Router UI (static export), Playwright E2E
packages/domain Deterministic TypeScript engines (economics, evidence, review, decision, forecasts, export)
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
