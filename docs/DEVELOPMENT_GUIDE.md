# Venture Decision OS — End-to-End Development Guide

**Version:** 1.0 (2026-11-29)  
**Targets:** Codex and Claude Code, starting from an empty repository  
**Companion:** `01_PRODUCT_REQUIREMENTS_DOCUMENT.md`, `03_API_DATABASE_CONTRACTS.md`, `04_TEST_PLAN_ACCEPTANCE.md`, `05_RESEARCH_POLICY.md`

## 0. Operating instructions for the coding agent

1. Read **all** files in this build kit before writing code. PRD defines feature truth; API/contracts define interface truth; test plan defines completion truth.
2. Inspect the repository and preserve any existing work; do **not** overwrite unrelated applications. If repository is empty, scaffold as specified.
3. Record resolved version choices, architectural changes and implementation proof in `docs/DECISIONS.md` and `docs/PROJECT_STATUS.md`.
4. Implement one milestone at a time. For every milestone: code → tests → build → browser walkthrough → evidence/screenshots → docs → commit. Do not mark done without passing exit criteria.
5. Continue automatically to the next milestone when its tests pass; ask for input only when a genuinely blocked credential, legal permission, or incompatible existing artifact makes progress unsafe.
6. If a data provider, model, or search tool is unavailable, implement the interface, meaningful error UI, and pinned/clearly labeled fixture tests. **Never fabricate outputs to pass a gate.**
7. No fabricated market statistics, citations, model comparisons, quantitative forecasting accuracy or real-user data.
8. No real billing, surveys, customer outreach, or payment flows.
9. Never commit `.env`, model weights, provider tokens, database contents containing private information, or browser cache.
10. Keep all code authored by the user's repository identity; do not modify git author configuration without permission.

## 1. Reference architecture: one product, two runtime modes

```
                  ┌──────────────────────────────────┐
                  │ Next.js UI (shared page shell)   │
                  │ apps/web, packages/*             │
                  └──────────┬───────────────┬───────┘
                             │               │
                     LOCAL_FULL              STATIC_DEMO
                             │               │
              ┌──────────────▼──────┐   ┌────▼─────────────────┐
              │ HTTP DataGateway    │   │ Browser DemoGateway  │
              │ localhost FastAPI   │   │ versioned JSON assets│
              └──────────────┬──────┘   │ deterministic TS calc│
                             │          │ localStorage only    │
              ┌──────────────▼──────┐   └───────────────────────┘
              │ FastAPI             │
              │ Research jobs       │
              │ Evidence checks     │
              │ Review orchestration│
              │ Economics engine    │
              └──────┬──────┬───────┘
                     │      │
              PostgreSQL   DuckDB (analytical read models)
                     │      │
                Local Ollama / optional hosted provider adapters
                     │
          Official/permissioned source adapters + immutable snapshots
```

**Key decision:** Next.js is a static-export-friendly App Router client UI, not the production API server. In local mode, FastAPI supplies business logic. In demo mode, deterministic **TypeScript** formulas implement the same specified model for user-editable assumptions, and replayable JSON contains source snapshots and clearly labeled model review fixtures. Validate numeric parity between Python and TypeScript. Do not use Next.js server actions, runtime route handlers, middleware, image optimization requiring a server, or dynamic server routes in the public export build.

**Why:** GitHub Pages serves files, not Python, databases or LLM inference. Next.js documents static export restrictions. Build first against static-export constraints and test export every milestone.

## 2. Monorepo tree

```
VentureDecisionOS/
├── AGENTS.md                 # root Codex instructions
├── CLAUDE.md                # root Claude Code instructions
├── README.md
├── LICENSE
├── .env.example
├── .gitignore
├── compose.yaml
├── Makefile
├── package.json             # pnpm workspace scripts
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── pyproject.toml           # backend or root Python tooling
├── apps/
│   ├── web/
│   │   ├── app/              # only statically exportable pages
│   │   │   ├── page.tsx
│   │   │   ├── ideas/page.tsx
│   │   │   ├── ventures/page.tsx
│   │   │   ├── ventures/view/page.tsx
│   │   │   ├── research/page.tsx
│   │   │   ├── review/page.tsx
│   │   │   ├── economics/page.tsx
│   │   │   ├── simulator/page.tsx
│   │   │   ├── validation/page.tsx
│   │   │   ├── decision/page.tsx
│   │   │   ├── settings/page.tsx
│   │   │   ├── methodology/page.tsx
│   │   │   └── about/page.tsx
│   │   ├── src/components/
│   │   ├── src/providers/
│   │   ├── src/hooks/
│   │   ├── src/lib/
│   │   ├── public/demo-data/
│   │   ├── next.config.ts
│   │   └── package.json
│   └── api/
│       ├── src/venture_os/
│       │   ├── main.py
│       │   ├── config.py
│       │   ├── api/v1/
│       │   ├── db/
│       │   ├── models/
│       │   ├── schemas/
│       │   ├── services/
│       │   │   ├── ideas.py
│       │   │   ├── research.py
│       │   │   ├── evidence.py
│       │   │   ├── review.py
│       │   │   ├── economics.py
│       │   │   ├── forecasts.py
│       │   │   └── decision.py
│       │   ├── providers/
│       │   │   ├── ollama.py
│       │   │   ├── openrouter.py
│       │   │   ├── worldbank.py
│       │   │   ├── fred.py
│       │   │   └── url_ingestion.py
│       │   └── workers/research_worker.py
│       ├── alembic/
│       └── tests/
├── packages/
│   ├── ui/                  # portfolio design system only
│   ├── contracts/           # typed client + shared JSON schemas
│   ├── domain/              # deterministic TS economics and scoring for demo
│   ├── fixtures/            # pinned, clearly labeled public seed data
│   └── config/              # ESLint, Vitest, TS configs
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── THREAT_MODEL.md
│   ├── SOURCE_REGISTRY.md
│   ├── DECISIONS.md
│   ├── PROJECT_STATUS.md
│   ├── MODEL_EVAL.md
│   └── DEMO_LIMITATIONS.md
├── scripts/
│   ├── seed_data.py
│   ├── build_public_demo.py
│   ├── verify_fixture_sources.py
│   └── check_no_secrets.py
├── tests/
│   ├── e2e/
│   ├── parity/
│   └── fixtures/
└── .github/workflows/
    ├── ci.yml
    └── pages.yml
```

Choose stable dependency versions at scaffold time and pin them. Avoid unnecessary frameworks; do not implement Turborepo or Kubernetes unless justified. Use `pnpm` workspaces and `uv` (or pip with lock file) for Python. Use SQLAlchemy 2, Alembic, asyncpg or psycopg, Pydantic 2, httpx, pytest, Hypothesis, Polars/DuckDB; React Query/TanStack Query, ECharts, Motion, React Aria/Radix, Zod, React Hook Form, Vitest, Playwright.

## 3. Environments and configuration

### Local mode

- `NEXT_PUBLIC_APP_MODE=local`
- `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`
- FastAPI connects to locally started Postgres.
- Ollama runs on macOS host (`http://127.0.0.1:11434`), NOT automatically in Docker. If API runs in Docker, `OLLAMA_BASE_URL=http://host.docker.internal:11434` (verify connectivity on macOS); if directly on host use localhost.
- Hosted API provider is opt-in: `HOSTED_MODEL_ENABLED=false` until explicitly enabled plus key added. Environment variable and process only; never returned from server or client.
- Optional FRED API key; seed datasets cover mandatory flows without it.
- Use local disk or DB for source snapshots. Pinned digest and timestamp.

### Public demo mode

- `NEXT_PUBLIC_APP_MODE=demo`
- `output: 'export'` at build time; configure GitHub Pages `basePath` to `/VentureDecisionOS` **only if** that exact repo is deployed as a project site; allow overridable `NEXT_PUBLIC_BASE_PATH`.
- No `NEXT_PUBLIC_API_BASE_URL` pointing to local or private backend. DemoGateway selected with explicit factory, not fragile accidental fallback.
- Demo assets are generated from public seeded fixtures. Models do not run; provenance and sample status visibly labeled.
- Public demo has one-click Reset Demo Data, deterministic initial state and no server-issued IDs.
- No `.env` secrets are serialized into client bundle. CI scans generated `out` for key patterns.

### Sample `.env.example` to create in repo

```
APP_ENV=development
APP_MODE=local
DATABASE_URL=postgresql+psycopg://venture:venture@127.0.0.1:5432/venture_os
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MARKET_MODEL=
OLLAMA_SKEPTIC_MODEL=
HOSTED_MODEL_ENABLED=false
HOSTED_MODEL_PROVIDER=openrouter
HOSTED_MODEL_NAME=
OPENROUTER_API_KEY=
FRED_API_KEY=
ALLOWED_SOURCE_DOMAINS=api.worldbank.org,data.worldbank.org,fred.stlouisfed.org,bls.gov,census.gov,data.imf.org
NEXT_PUBLIC_APP_MODE=local
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
NEXT_PUBLIC_BASE_PATH=
```

Do not ship default real model names as mandatory if the models are not installed. Document how to choose an actual installed 3B–4B model and the optional family-separated reviewer. Verify specific Ollama models and licenses during setup. For a 16 GB Mac, run local reviewer models sequentially, bound context and output tokens, use low memory defaults and show per-model availability.

## 4. Commands for a clean clone

Implement scripts with these names, and verify they work. Example intended flow (adjust as versions require):

```bash
# prerequisites: Docker Desktop or equivalent, Python 3.12+, Node.js LTS, pnpm, Ollama (optional for tests)
cp .env.example .env
pnpm install --frozen-lockfile
# Python dependencies through uv or documented pip environment
uv sync --project apps/api

docker compose up -d db
uv run --project apps/api alembic upgrade head
uv run --project apps/api python scripts/seed_data.py

# separate terminals
uv run --project apps/api uvicorn venture_os.main:app --app-dir apps/api/src --host 127.0.0.1 --port 8000 --reload
pnpm --filter web dev

# test suite and public demo
pnpm test
uv run --project apps/api pytest
pnpm test:e2e
NEXT_PUBLIC_APP_MODE=demo pnpm --filter web build
# verify apps/web/out directory and serve it locally; refresh every route
```

> Note: These are a **target command contract**, not commands already executed. The agent must adjust package scripts if required and update README with commands tested on a clean setup. For simpler local development, supply `make bootstrap`, `make dev`, `make seed`, `make test`, `make demo`, `make doctor` as friendly wrappers.

`/healthz` should expose service readiness without disclosing credentials. `/api/v1/capabilities` returns Ollama availability, installed configured models, hosted adapter configured/disabled, available source adapters and demo/local mode.

## 5. Data ownership and deterministic domain layer

- PostgreSQL is the source of truth for ventures, sources, claims, research reviews, experiments, immutable forecasts and decisions. Use migrations; never create schema implicitly on import in production code.
- DuckDB reads exported/read-only analytical views or bounded data copies for scenario calculations and trend analysis. Do **not** use DuckDB as the operational store. Ensure no two writers update the same DuckDB file concurrently.
- Store source raw text only when licensing permits. Otherwise store metadata, quotation/locator in allowed limits, retrieval hash and link; avoid redistributing entire copyrighted reports.
- Use stable record IDs (UUIDs), UTC timestamps, country ISO2 codes, ISO4217 currencies and source vintage.
- Keep deterministic formula engine in Python with JSON fixture parity tests against TypeScript demo implementation. **Do not hand-maintain different formulas without parity tests.**

## 6. API contract

See `03_API_DATABASE_CONTRACTS.md` for exact endpoints, request/response schemas, status codes, and relational tables. Generate OpenAPI from FastAPI and validate the TS client types from that schema. Do not separately hand-author incompatible endpoint definitions.

Primary logical resources:

- Venture + idea suggestions
- Source registry, ingestion and snapshots
- Research jobs, claims, SWOT and market model
- AI review rounds and claim verdicts
- Economics observations and scenario versions
- Experiments, forecast definitions, locked versions and outcomes
- Deterministic decision reviews
- Export (JSON/Markdown)

Use research job polling (`POST /research-runs`, `GET /research-runs/{id}`), not a single HTTP request that times out after a model investigation. Postgres-backed job table worker is sufficient for MVP; do not require Redis/Celery initially. Worker must support bounded retry, lease expiry, cancellation, durable status, restart recovery, and idempotent deduplication by input fingerprint. Timeout/failure is shown to user.

## 7. Source ingestion and research methodology

1. User creates `ResearchPlan` with specified countries, segment, hypotheses and queries.
2. Source discovery is **limited to configured connectors and submitted permitted URLs**. Do not claim comprehensive open-web search without an actual authorized search API. Pinned seed evidence is always available for demo.
3. Source adapter retrieves content with a user agent, size cap, timeout and allowed mime types. Reject private IPs, localhost, redirects to disallowed hosts and unlicensed sources.
4. Snapshot includes origin URL, retrieval date, publish date (if available), country, reporting period, license/reuse notes, SHA-256 content digest and text locator.
5. Extraction uses model structured output to propose typed claims with evidence ID and quoted passage, then validates passage existence and cross-checks units/time/geography.
6. Verify number parser, data period and expected metric label before `VERIFIED`. If verification fails, status is `UNVERIFIED` with reason. A quotation that matches text but asserts unsupported causality cannot be marked verified.
7. Run bounded contradiction detection on comparable claims (same metric/period/population). Different years or definitions must not be called genuine contradictions without explanation.
8. Market-size calculations are code: `eligible buyers × annual relevant spend × bounded adoption scenario`; source assumptions. Never use AI's unsupported TAM.
9. SWOT and PESTEL documents reference claim IDs. Unverified analyses marked `HYPOTHESIS`.
10. Report citations show publisher/date and open exact source links. Provide source freshness warning.

**Datasets:** World Bank API is initial keyless official source; its ICP PPP benchmark cycle is 2021, with later extrapolations as indicated by source. US Census/BLS public datasets require adapter-specific definitions. FRED REST requires an API key (user can get a free one) and is optional; IMF WEO requires checked API/SDMX compatibility and revision-aware metadata, not a guessed endpoint. Bangladesh Bureau of Statistics government publication data must be verified and reusable before inclusion.

## 8. Model-provider interface and reviews

### Python abstraction

```python
from typing import Protocol
from pydantic import BaseModel

class StructuredLLM(Protocol):
    async def generate_structured(
        self, *, task: str, schema: type[BaseModel],
        evidence_bundle: list[dict], system_role: str,
        max_tokens: int, temperature: float
    ) -> BaseModel: ...
```

Provider implementations: `OllamaProvider` through its HTTP structured-output `format` JSON Schema, `HostedProvider` behind explicit user opt-in, `FixtureProvider` for tests and recorded evaluation demos. Provider metadata contains family, exact model ID, version/digest if available, runtime, temperature, context limit, cost estimate, prompt hash, evidence bundle hash, latency, schema errors and failure reason.

### Independence and 90% target

- Reviewers A (market), B (finance), C (skeptic). Require **at least two genuinely different underlying families** for the `cross-family-reviewed` label. A and C may share a family only if clearly labeled and not counted as independent votes.
- Ask reviewers separately on same frozen evidence bundle. The skeptic must look for contradictions and unverified assumptions, not simply repeat market review.
- Evidence audit code validates every evidence ID and claim ID; model outputs cannot create external facts by themselves.
- A `ReviewRound` saves all raw/validated reviewer outputs and differences. Never overwrite.
- Compute weighted agreement only among supported material claims that both reviewers actually evaluated. Show coverage and unresolved critical dissent. A single hosted model missing means the review board remains useful but in `LIMITED_INDEPENDENCE` status.
- If alignment <90%, display the disagreements and one structured challenge round. **No coercion to 90%**; max 2 rounds in MVP, then status `CONTESTED`.
- Bounded retries for output validation and provider timeout. No fallback that secretly substitutes the same model and preserves a falsely independent label.

### Model evaluation

Create a frozen evaluation set of at least 20 **clearly synthetic or independently sourced** venture evidence bundles spanning US/BD, contradictory sources, missing data, unsafe prompt injections, stale PPP, and unsupported pricing. Test: correct claim linking, hallucinated citation rejection, factual contradiction discovery, malformed JSON resilience, model availability, reviewer independence, and bounded latency. Never label synthetic performance as real-market business accuracy.

## 9. Scoring and decision function

Implement deterministic `ReadinessRubric` and `EvidenceConfidenceRubric` from PRD. No backend model directly sets score or final gate. Keep the rubric and version in every decision snapshot. Distinguish "not enough evidence to score" from score 0.

Input for decision engine: verified/unknown/contradicted material claims; evidence coverage; economic viability; legality concerns where documented; experiment statuses; reviewer dissent; rubric answers. Output: one of `BUILD|EXPERIMENT|PIVOT|STOP|INSUFFICIENT_EVIDENCE`, explanatory reasons referencing IDs, material unresolved flags, next suggested experiment.

Allow user to manually choose a final decision **as user judgment** while preserving system recommendation and rationale. Never claim a human's manual override was an AI-validated conclusion.

## 10. UX implementation details

### Navigation and layout

Shared shell: side navigation + venture picker + country selector + run-status bar. Each page contains: primary canvas, supporting contextual rail, consistent source drawer. Persistent mode indicator. Navigable without the mouse.

- Landing: compelling editorial overview, featured demo venture, source status; no fake social proof.
- Idea Discovery: industries, budget, problem, countries; cards with "Hypothesis" labels; button Create Venture, optional Generate ideas.
- Research Dossier: overview, claims table, competition table, SWOT matrix, research job timeline, source inspector, user assumptions.
- AI Review Board: model availability chips, side-by-side reviewers, support matrix, dissent list, second-pass details and captured inputs.
- Economics Lab: US/BD linked comparison, macro indicators with source vintage, local pricing assumptions, FX vs PPP difference explanation, unit economics.
- Simulator: sliders, scenario selector, 24-month tables and plots, break-even and capacity threshold banner, compare versions.
- Validation & Forecasts: manual experiment log, create event form, locked forecast timeline, outcome evidence, status legend.
- Decision Room: transparent score components, evidence gaps, priority risks, documented recommendation, reversible assumption comparison, export.

Do not render fake buttons. Every primary affordance must connect to a real local or client-side action. Use loading/error/retry/empty states. Validate form inputs with Zod frontend and Pydantic backend. Disallow negative customers where nonsensical, 0 divisions, inconsistent currencies/frequencies and unknown metric series.

### Design and assets

Distinct visual style: deep ink/navy, restrained mineral or amber accents, editorial typography, crisp dense data tables, subtle motion, source tags. Avoid copied proprietary site artwork. Support accessible contrast, reduced motion, mobile layouts, table alternatives for charts, keyboard source drawer.

The design is **not** a clone of the user's cinematic UIUXPortfolio project, which remains separate.

## 11. Public deployment workflow

1. Implement local UI via static-export-compatible Next.js pages from day one.
2. Build `packages/domain` for browser economic calculations and deterministic score display. Test against Python golden JSON fixtures.
3. Generate permitted `public/demo-data/*.json` from seed scripts. Freeze research source metadata and flags; strip all keys, local paths and confidential content.
4. DemoGateway supports full interactive scenario editing, new scenario versions in browser, local hypothetical ideas, local decision calculation, and mock forecast edits; it **never calls hosted AI**. Review panels use recorded fixtures explicitly marked such.
5. CI builds with `NEXT_PUBLIC_APP_MODE=demo` and `output:'export'`, validates no server-only runtime dependencies, scans output for secrets, runs Playwright on a static HTTP server.
6. Deploy `apps/web/out` via GitHub Actions to GitHub Pages. Configure `basePath` for repo name or empty for custom domain. Verify direct URL refresh, navigation, asset paths, scroll/focus behavior and responsive layouts.
7. Publish separate `docs/DEMO_LIMITATIONS.md` and visible in-app source/model transparency labels.

**No browser-to-localhost calls, ever, in demo mode.** A public viewer must not need Ollama, Docker, API credentials or a paid account.

## 12. Security hardening checklist

- URL ingestion: safe DNS resolution both before and after redirect, prevent redirects to private/link-local address ranges; max redirect count, response byte limit, MIME allowlist, no rendered JS execution, sandbox HTML sanitization.
- LLM prompt injection: untrusted source text cannot execute commands, issue new tool calls, modify source allowlist, rewrite scoring or mark itself trusted; use typed tool outputs and stable prompts.
- SQL: parameterized queries and fixed query builders; separate analytics read paths.
- Keys: never in client/browser build, logs, screenshots, fixtures or CI output.
- Sensitive ideas: local persistence, explicit hosted-provider consent, no telemetry by default, user-controlled delete workspace.
- CORS: only `http://localhost:3000` and `http://127.0.0.1:3000` for local; cross-origin disabled otherwise unless documented.
- Reproducibility: pin Python/JS dependencies and model metadata; record source snapshot digests, scoring rubric and FX rate vintage.
- Licensing: exclude unlicensed competitor pages and paywalled content; short source excerpts with links and attribution.

## 13. Milestone schedule and go/no-go gates

The milestones are **ordered delivery gates**, not promised dates. Implement them in this order and do not skip verification. A milestone is complete only when all its tests and visible functionality pass.

| Milestone | Deliverables | Exit gate |
| --- | --- | --- |
| **M0 Foundation & feasibility** | Repo, locked stack, monorepo, design tokens, contracts, Docker Postgres, FastAPI, static Next export POC, pytest/Vitest/Playwright, fixture source model | A local health endpoint, working static demo export on a local server, clean CI, no secrets, typed contracts |
| **M1 Venture & Ideas** | Venture CRUD, sample ventures, light idea discovery, navigation, storage, reset | Create/select/edit venture and revisit after reload; three demo ventures available |
| **M2 Sources & Evidence** | Source registry, World Bank adapter, safe manual URL import, source snapshots, claim table, claim validation, research job worker | Cite/inspect official source, reject unsupported claim, handle API failure without fabrication, stable provenance |
| **M3 Research Dossier** | Competitors, buyer segments, SWOT, PESTEL optional, market-sizing assumptions, report export draft | Every SWOT/market claim links to evidence or hypothesis, no invented TAM, full dossier renders for seeds |
| **M4 Forecast & Validation** | Event schemas, append-only forecast versions, experiment records, outcome statuses, lineage timeline | Frozen original cannot be changed; revisions create new records; test deadlines and missing outcomes |
| **M5 Economics & Simulator** | Official indicators, PPP/FX separation, country comparison, scenario versions, 24-month engine, break-even | Python+TS parity across golden fixtures, USD/BDT direction verified, missing observations handled honestly |
| **M6 AI Review Board** | Ollama adapter, optional hosted free adapter, schema validation, independent review, skeptic pass, disagreement UI, agreed-material ratio | Real Ollama review when configured; no false independent label; unsupported citations rejected; contested results visible |
| **M7 Decision Room** | Readiness/confidence methodology, deterministic gates, critical flags, next experiments, finished export | Decision reproducible from versioned inputs, no score for inadequate evidence, override labeled |
| **M8 Premium UI & Public Demo** | Motion, accessibility, responsive views, static exports, seeded replay, public GitHub Pages, documentation | Zero public secrets, all seven workspaces work, no live-inference claims, direct-route refresh and demo reset |
| **M9 Release QA & handoff** | End-to-end tests, security audit, clean-clone setup, architecture, source registry, recorded walkthrough/screenshots, case study | Tests/builds pass, documented limitations, reproducible setup, known defects triaged, public demo link validated |

### Mandatory milestone report

At each gate, update `docs/PROJECT_STATUS.md` with: completed functionality, changed files, commands run with pass/fail, screenshots/recordings paths, coverage and limitations, open blockers, next milestone. Commit and push only to permitted repo; do not assert deployed until GitHub Pages URL is verified. If some tests cannot run in current tool environment, state exactly which and why.

## 14. Golden acceptance walkthrough

A tester should be able to execute this **without developer intervention**:

1. Clone and follow README; launch Postgres, API and Next UI; health check visible.
2. Select `ClinicFlow` sample and inspect research source metadata and unsupported hypotheses.
3. Create a new venture, add a permitted URL, ingest an actual snapshot, inspect extracted claims and provenance.
4. Run a local Ollama review against that snapshot (if Ollama available) and observe both a valid evidence reference and a rejected unsupported citation.
5. Switch to Economics Lab, compare US vs Bangladesh for a business model, adjust actual FX assumption vs PPP context and save scenario.
6. Change a cost input; see break-even and 24-month projection update deterministically.
7. Create a demand-validation event, lock a forecast, attempt to mutate it (must reject), create a successor and record illustrative pending outcome.
8. Open Decision Room, inspect evidence coverage, confidence, material dissent and suggested experiment. Export Markdown/JSON.
9. Run static demo separately with Docker and Ollama **off**; perform steps on seeded ventures, save/reset local scenario and open every research source link. Display recorded labels throughout.
10. Complete keyboard-only and mobile flows; run CI, tests and static export without secrets.

## 15. Out of scope and safe extension points

**Out of MVP:** calibrated survival probabilities, real-money financial services, legal/tax decisions, automated paid marketing campaigns, customer surveys/interviews, real user tracking, tenant access controls, subscription billing, enterprise SSO, automatic business incorporation, portfolio fund performance, unlimited source crawling or scraped paid directories.

**Extension points:** country adapters and tax modeling, licensed research providers, synthetic vs empirical forecast evaluation, public optional API, customer interview integrations, advanced scaling Monte Carlo, multi-tenant workspace and opt-in scheduled research jobs.

## 16. Definition of finish

Finished means a **functional** local full-stack product plus an **actually accessible** public demo, not merely screen designs. Every user-visible primary interaction works or clearly explains an unavailable optional service. All calculated data are reproducible and supported claims are traceable. Evaluation truthfulness takes priority over decorative completeness.

If a milestone hits a blocker, implement a safe, working alternative consistent with the contracts, record the trade-off and continue the remaining independent work. Never silently drop a core module.
