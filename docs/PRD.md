# Venture Decision OS — Product Requirements Document (PRD)

**Version:** 1.0 / implementation baseline  
**Date:** 2026-11-29  
**Status:** Approved for MVP implementation; commercial validation deferred  
**Working product name:** Venture Decision OS (not trademark-cleared)  
**Repository name proposal:** `VentureDecisionOS` (create only with owner's approval)  
**Owner:** Sheikh Robin Emon  
**Audience:** Codex, Claude Code, designer, developer, future reviewers

> This document is the product contract. The development guide defines its implementation. When the two conflict, preserve user safety, evidence integrity, and the explicit non-goals; record the conflict in `DECISIONS.md`.

## 1. Locked decisions

- Build a **real, end-to-end MVP now**. No surveys, customer interviews, outreach, paid pilots, payment integration, or paid customer acquisition in this phase.
- Support **local-first Ollama** and **optional free-tier hosted models**. Hosted inference requires explicit opt-in and a user-provided API key; there must be no mandatory paid dependency.
- Deliver **a fully working local application** and **a public interactive demo**. The public demo cannot claim live research, live model execution, independently verified customers, or live forecasts when using recorded snapshots.
- Start with two markets: **United States and Bangladesh**. The architecture must support additional countries without hardcoding US/BD assumptions into every module.
- Use **Next.js App Router, React, TypeScript, Tailwind CSS v4** for UI; **Python/FastAPI** for the backend; **PostgreSQL** for authoritative records; **DuckDB** for analytics; **Docker Compose** for local services.
- Deliver three seeded venture examples and a complete guided evaluation workflow.
- Use deterministic economics and source verification. Models may extract, critique, summarize, and propose assumptions; **models may not silently fabricate sources, calculated figures, evidence grades, probability calibration, or business outcomes.**
- Preserve a target of about **90% independent AI reviewer agreement** on materially supported claims as a visible review metric, **not a guarantee, requirement to suppress dissent, nor success probability**. Critical conflicts remain unresolved regardless of aggregate agreement.
- Forecasts are for **defined, date-bounded observable events**. No scientifically calibrated personal startup-success probability in the MVP.
- Code with either Codex or Claude Code. No vendor-specific agent or proprietary cloud workflow required.
- Project must not modify `Hospital-Ops-Copilot`, `Model-ROI-AI`, `Paylineage`, or `UIUXPortfolio`.

## 2. Vision and problem

**Vision:** Move from vague ideas and persuasive AI-generated reports to auditable, reproducible, geographically aware venture decisions.

**Core job:** A founder/product-builder supplies a business idea, geography, and constraints; the application produces an evidence-backed research dossier, challenges claims with multiple reviewers where available, tests economic scenarios, recommends next validation steps, and locks observable forecasts for later evaluation.

**MVP user:** Single local analyst/founder evaluating up to dozens of ventures. A public viewer can explore sample ventures and run local what-if calculations. Authentication, multi-tenant collaboration, billing, and live public user submissions are out of scope.

**Value proposition:** "Know what the evidence says, what it doesn't say, what assumptions matter most, and what to test next."

## 3. Scope and navigation

### Seven top-level workspaces

The nav has exactly these sections; some sections have internal tabs:

1. **Idea Discovery** — lightweight idea creation and comparison. Seeded opportunity catalog plus optional AI-generated, explicitly hypothetical ideas. Do not imply AI-generated ideas are validated opportunities.
2. **Research Dossier** — sourced market research, competitors, buyer segments, SWOT, TAM/SAM/SOM with labeled assumptions, and Evidence Ledger.
3. **AI Review Board** — independent role-separated model reviews, source-grounded critique, disagreement matrix, revision proposals, and review coverage/consensus metrics.
4. **Economics Lab** — country comparison (US and Bangladesh), official indicators, PPP versus FX explanation, locality-sensitive pricing assumptions, unit economics, provenance of economic inputs.
5. **Venture Simulator** — deterministic monthly forecast, break-even, sensitivity analysis, and simple scaling breakpoints. Complex market expansion / Monte Carlo modeling is post-MVP.
6. **Validation & Forecasts** — manual experiment log (no outreach automation), predefined success/failure gates, immutable forecast versions, outcomes, uncertainty and missing-follow-up states.
7. **Decision Room** — evidence readiness, evidence confidence, red flags, decision category, key assumptions, next action and downloadable/shareable offline dossier.

### Route specification

Public/local shared routes: `/`, `/ideas`, `/ventures`, `/ventures/view?venture=<id>`, `/research?venture=<id>`, `/review?venture=<id>`, `/economics?venture=<id>`, `/simulator?venture=<id>`, `/validation?venture=<id>`, `/decision?venture=<id>`, `/about`, `/methodology`. Local settings: `/settings`. Prefer static path segments and client-side selected-ID query strings to keep Next.js static export compatible. Do not require non-static dynamic route rendering for demo pages.

### P0 vs P1

| Capability | MVP P0 | Later P1/P2 |
| --- | --- | --- |
| Idea generation | Seeded catalog, manual entry, optional structured AI idea suggestions | Trend radar, large-scale autonomous idea discovery |
| Research | Curated sources, approved URLs, verified snapshots, sources+claims, SWOT | Premium licensed datasets, scheduled monitoring |
| Review | Two different model families when available; independent critique and visible limitations | More reviewers, ensemble calibration |
| Economics | US/BD, FX vs PPP, unit economics, break-even, sensitivity | Tax engine, global country coverage |
| Scaling | Simple capacity, margin and operating-cost breakpoints | Full enterprise capacity digital twin |
| Validation | Manual experiment/outcome recording, no recruitment | Integrated outreach, survey or ad platforms |
| Forecasts | Immutable event-based records, experimental scores and status | Outcome-calibrated success probability after separate statistical validation |
| Public demo | Static UI, client-side what-if, seeded or recorded cases, GitHub Pages | Live hosted multi-user SaaS |
| Accounts/billing | Single user local only | Accounts, team workspaces, payments |

## 4. Demo ventures

Use **fictional venture organizations and fictional internal assumptions**. Any official indicator values must carry its real reporting period and source URL.

- **V1 — ClinicFlow**: Dental/clinic scheduling SaaS targeted at the US. Core question: can a focused workflow compete with practice-management suites? Assumptions about clinics, prices, and CAC must be labeled simulated until researched.
- **V2 — Shonar Budget**: Consumer mobile money/budgeting assistant in Bangladesh. Core question: affordability, access to digital finance, distribution and retention. Do not integrate actual accounts or imply bank/regulatory approval.
- **V3 — AuditBridge**: B2B supplier-document compliance workflow compared in US and Bangladesh. Core question: buyer budget, procurement differences, software costs and scaling constraints.

Each seed contains: company, short idea, industry, user problem, buyer, country, constraints, 8–15 labeled research claims (some sourced, some hypothetical), several contradictory/unknown claims, at least 5 competitors or explicitly unlabeled mock examples, 3 scenarios, 1 proposed experiment, 1 open forecast, 1 decision review, and an audit/lineage trail. **Never fabricate source contents, real market statistics, competitor pricing or model evaluations.** Use placeholders or collected source excerpts with correct provenance.

## 5. End-to-end user stories and acceptance criteria

### Journey A — From idea to initial dossier

1. User creates a venture from a plain-language description or selects a sample.
2. User enters geography, target buyer, target industry, estimated budget and stage.
3. UI reveals initial hypotheses, not conclusions.
4. User requests research. The backend retrieves only permitted sources (or loads pinned demo snapshots), saves immutable source snapshots and extracts candidate claims.
5. Every numerical/factual candidate claim is either source-verified, estimated from explicit assumptions, unverified, contradicted, or missing.
6. User inspects claims, citations, SWOT, competitor analysis and unknowns.

**Accept:** A grounded claim opens its source, publisher, retrieval date, reporting period, relevant excerpt and transformation steps. A missing or unsupported claim is never displayed as an established fact. Failure to fetch a source is visible and does not result in invented evidence.

### Journey B — Adversarial model review

1. User starts review of one frozen evidence snapshot.
2. Reviewer A is a market analyst, reviewer B a finance/risk analyst from a different model family if available; a skeptic pass challenges both.
3. Each reviewer independently returns a schema-validated output citing **existing evidence IDs**, not invented URLs.
4. Code validates whether cited evidence supports each claim; flags unsupported findings for inspection.
5. Review dashboard shows agreeing, disagreeing, unreviewed, unsupported, and critical-contested statements.
6. User can produce a new review round. Prior rounds are retained.

**Accept:** The 90% target is not forced. One model cannot masquerade as two independent families. A critical unresolved discrepancy blocks an unqualified 'Build' recommendation. Offline demo displays 'recorded/model unavailable', as appropriate.

### Journey C — Geographic economics

1. User selects US and/or Bangladesh and a business model.
2. View shows official economics indicators where available: year, definition, currency/unit, last updated, source.
3. User changes pricing, target buyers, churn/conversion, salaries, hosting, CAC and margin assumptions.
4. Engine computes nominal local currency cash flows and USD comparisons using **actual FX inputs**; PPP is shown in a separate context panel, never silently used to convert billable cash.
5. User saves immutable scenario versions and compares break-even, runway and sensitivity.

**Accept:** All calculations are reproducible to fixed decimal precision. Inputs never silently switch between per-month and annual. USD/Bangladesh taka amounts use correct units and exchange-rate direction. Missing data shows missing, not zero.

### Journey D — Manual validation and forecast

1. User defines an observable event (e.g., >= 10 accepted paid pilot offers within 90 days) with denominator and evidence standard, even though no pilot is required now.
2. User locks a forecast: event definition, deadline, observed start, evidence snapshot, assumptions, and optional **uncalibrated** probability/qualitative estimate.
3. User records future outcomes manually with status (confirmed, self-reported, disputed, pending, expired, missing) and supporting evidence.
4. The ledger preserves original versions. New information creates a successor version; original author, timestamp, and outcome definition remain inspectable.

**Accept:** An outcome cannot rewrite a locked forecast; outcome status and sources are distinct from forecast content. The demo never claims its illustrative outcomes are observed production evidence.

### Journey E — Decision and next step

1. Decision Room combines research coverage, source quality, model disagreement, economic viability and validation evidence.
2. It shows deterministic rubric scores **only with clear methodology and evidence coverage**.
3. Decision is one of `BUILD`, `EXPERIMENT`, `PIVOT`, `STOP`, `INSUFFICIENT_EVIDENCE` and includes reasons, non-overridable critical flags, and a proposed next experiment.
4. User exports Markdown/JSON dossier with sources and methodology and can print to PDF through browser print styles.

**Accept:** Model prose does not directly set readiness or final decision. Missing crucial evidence makes the decision `INSUFFICIENT_EVIDENCE` regardless of superficial model consensus.

## 6. Research, evidence and competitor analysis

### Claim taxonomy

- `OBSERVED`: direct, verified user-provided outcome or reproducible primary observation.
- `OFFICIAL_STATISTIC`: original statistical publisher with definition, scope and vintage.
- `DOCUMENTED_FACT`: verifiable facts from trustworthy, dated primary/secondary source.
- `DERIVED_ESTIMATE`: deterministic calculation based on auditable source inputs and assumptions.
- `HYPOTHESIS`: untested proposition, including AI idea suggestions.
- `CONTRADICTED`: incompatible current evidence, with conflicts shown.
- `UNVERIFIED`: source missing, inaccessible or inadequate.

A claim always contains provenance fields: claim ID, venture, scope/geography, text, structured metric value+unit (optional), author, source IDs, evidence quotation/snippet and stable locator, verification state, confidence reasons, snapshot hash, publication date, retrieval time, research run and version.

### Research pipeline

`User brief → Research plan → Allowed source discovery/ingestion → Immutable snapshots → Claim extraction → Deterministic verification → Cross-source comparison → SWOT + strategy drafts → Human-reviewable dossier`

- Sources: World Bank Indicators API, ICP/PPP tables, IMF WEO (through validated adapter), FRED (optional free API key), Census/BLS, permitted Bangladesh government data, SEC filings where applicable, official company pricing pages and user-supplied permitted URLs.
- Search connector is **optional** and may require credential or rate limits; without one, user can paste approved source URLs and analyze included pinned datasets. Never invent 'live search' when unavailable.
- Maintain a registered adapter with explicit URL allowlist, content type, size cap, robots/TOS review, safe redirects, rate limits, caching and egress restrictions.
- Verify numerical claims by unit/year/geography, not only text overlap. A quote in a page does not establish broader causation.
- SWOT entries require claim IDs or explicit `HYPOTHESIS` labels. Market size is bottom-up with transparent eligible buyers, spend, exclusions and assumptions; no fabricated TAM.
- Do not claim that non-response, unavailable source, or omission proves absence.

## 7. Economics model

### Currency and temporal rules

- Store money as decimal with an ISO 4217 currency code, or signed minor units where compatible; never binary floating-point for final money totals.
- Each numeric input has unit, frequency, source, geography, year, estimate flag and price/cost category.
- Nominal FX conversions use the appropriately dated exchange rate and explicitly state direction (e.g., 1 USD = X BDT). Preserve snapshot and rate date.
- PPP supports comparisons of local purchasing power and price levels, **not** execution of cross-border cash transfers or software billing conversions.
- Local willingness to pay requires actual buyer evidence; national PPP/capita cannot substitute for B2B procurement budgets.
- Distinguish real vs nominal quantities; avoid mixing different periods and base-year definitions.

### P0 deterministic formulas

Monthly revenue = paying customers × monthly revenue/customer (adjusted by eligible revenue components).  
Monthly variable cost = paying customers × variable cost/customer.  
Contribution = revenue − variable costs.  
Simplified operating result = contribution − monthly fixed operating costs.  
Contribution margin = contribution / revenue when revenue > 0.  
Break-even customer count = `ceil(fixed_cost / (price - variable_cost_per_customer))` **only if** positive per-customer contribution; else undefined.  
Simplified monthly churn LTV = `ARPA × contribution margin / monthly churn`, available only with valid, stable assumptions, and displayed as a rough heuristic, not financial advice.  
Cash runway = available cash / monthly net cash burn only if burn > 0 and no omitted major cash flows; otherwise label undefined or non-burning.

Scenarios: conservative, base, ambitious with editable assumptions and side-by-side comparisons. Provide a six-to-24-month deterministic monthly table and chart. Scaling breakpoint: identify threshold where staff/support, cloud usage, sales capacity, or fixed-cost step-up changes the economics. Do not claim optimal scaling without observed data.

## 8. Scores, confidence, consensus and decision rules

### Readiness rubric: explainable, not predictive

Seven dimensions with proposed weights totaling 100:
- Problem evidence: 20
- Customer demand / affordability evidence: 20
- Addressable market quality: 15
- Competitive differentiation: 10
- Unit economics / financial feasibility: 20
- Execution capability: 10
- Regulatory / operating feasibility: 5

Each dimension receives an audited rubric level `0..4`, evidence IDs and limitations. `score = Σ(weight × rubric/4)` **only for dimensions with adequate supporting evidence**; if coverage is below the configured threshold, display `Not scorable` rather than impute zeros or inflate via normalization. The numeric score, if shown, must always be accompanied by confidence and coverage.

### Evidence confidence

A separate transparent composite based on source reliability, recency, geographic relevance, directness/representativeness, contradiction handling, and evidence coverage. Coefficients are **illustrative policy weights**, not empirically calibrated probabilities. Permit `UNKNOWN` rather than fake precision.

### Model agreement

Compare independent model verdicts on a frozen set of **material claims** using normalized proposition IDs; measure verified agreement only on reviewed, supported, comparable verdicts. Show:
- `agreement_ratio = agreed_supported_material_weight / reviewed_supported_material_weight`
- `coverage_ratio = reviewed_supported_material_weight / total_material_weight`
- independent underlying model families and unavailable reviewers.
- critical unresolved disagreements count and details.

An agreement target around 90% is an internal quality signal, not a goal to be achieved by coercing answers. Do not label review 'Aligned' if model diversity is inadequate, material coverage is low, or critical dissent remains. Do not equate agreement to correctness or venture success odds.

### Deterministic decision gate

Recommended precedence:
1. Invalid or prohibited business objective / critical unresolved legal or safety issue → hold and explain; never pretend to give legal advice.
2. Material evidence gaps → `INSUFFICIENT_EVIDENCE` or `EXPERIMENT` depending on viable test definition.
3. Clear verified fatal contradiction or impossible economics under stated model → `STOP` or `PIVOT` with rationale.
4. Promising hypothesis with open market assumptions → `EXPERIMENT`.
5. `BUILD` only when user-configured stage criteria and evidence thresholds are satisfied; no purely AI-generated approval.

No P0 `SUCCESS_PROBABILITY`. Historical reference survival rates, if included, are separate context with population definition and warnings; never converted to personalized success percentages.

## 9. Forecast methodology

- An event has stable ID, outcome definition, population/denominator, geography, start date, deadline, event evaluator and acceptable evidence conditions.
- Forecast versions contain lock time, creator, version hash, evidence snapshot ID, probability if entered (explicitly `UNCALIBRATED`), confidence label and rationale.
- Locked version is append-only. Outcome is a distinct record. Corrections are new events that refer to prior versions; never overwrite history.
- In MVP show workflow on demo data and manually entered observations; no automatic claims that fictional forecasts were verified.
- The ability to label predictions as `CALIBRATED` is **disabled** until a separately approved validation protocol demonstrates adequate sample size, relevant baseline superiority, stable calibration, no leakage and follow-up completeness. No arbitrary 100/300-outcome magic rule.
- Offline evaluation architecture can compute Brier score and log loss on a labeled test fixture for engineering checks, but these synthetic fixture results cannot be marketed as real-world forecasting performance.

## 10. UI/UX and product identity

**Aesthetic:** premium, evidence-first venture research workbench, not generic SaaS gradients, gratuitous glassmorphism or a chat-first dashboard. A side rail with seven workspaces; prominent venture selector; central research canvas; right-hand provenance/assumption drawer; progressive detail on demand. Clear contrast between sourced facts, scenario assumptions, model views and verified outcomes.

**Components:** SourceChip (publisher + year), EvidenceCard, ClaimStatus, CriticalDissentPanel, CitationDrawer, DatasetVintageTag, ScenarioSlider, CountryPairComparison, ForecastVersionTimeline, DecisionGateList, ExportMenu, ModelRunBadge. Render confidence as context, not a fake green assurance signal.

**Motion:** restrained page transitions, microinteractions and loading feedback. Honor `prefers-reduced-motion`; do not trap focus or hijack scroll.

**Accessibility:** WCAG 2.2 AA intent, semantic controls, keyboard navigation, visible focus, color-independent statuses, tables with captions and appropriate labels. Target test widths 320, 375, 430, 768, 1024, 1440, 1920 px. Ensure usable charts at narrow widths using summaries/tables.

**Performance targets** (measure, do not assert without audits): local page navigation responsive under common desktop conditions; avoid blocking render on Ollama; research jobs async; Lighthouse Performance >= 90 on public demo target pages, Accessibility >= 95, Best Practices >= 95. Review network and bundle sizes.

### Empty/error/loading states

- Missing API key → explain opt-in, keep local mode working.
- Ollama unavailable → show actionable connection status and reproducible saved results; do not silently run fake AI.
- Research source blocked → show blocked state, provenance of unavailable document and option to add a permitted source.
- Two independent model families unavailable → show insufficient diversity; one reviewer still useful but cannot claim consensus.
- Currency or PPP series missing → show gap; never substitute zero.
- Source contradicted → label disputed, show competing provenance.
- Public demo mode → persistent `DEMO · recorded research + local interactive calculations` label.

## 11. Public demo contract

- Static-hosted on GitHub Pages or equivalent. No embedded hosted model secrets. No public model API calls from browser. No full-app Postgres/FastAPI calls needed.
- User can select all three ventures, browse source citations, compare countries, change economics inputs, run scenario calculations, create a local mock forecast, explore recorded review rounds, inspect disagreement and generate a decision snapshot.
- Browser data persists only locally and can be reset. No analytics tracking of visitors without explicit opt-in.
- Research snapshots reference real permitted sources where available. Every static estimate and sample record is labeled as seeded, fictional, recorded, or sourced. Pre-recorded AI traces are tagged `recorded` with source model metadata if truly generated; otherwise demonstrate review fixtures and explicitly label as authored synthetic examples.
- Public demo avoids personal info and confidential inputs.
- Static export route direct loading, refresh and browser back must work. Use `basePath` for project-site deployments.

## 12. Security and privacy requirements

- API keys and provider credentials never enter Git or public frontend bundles; `.env.example` contains placeholders only.
- Default all user-entered ideas and evidence to local storage. Sending to hosted model requires informed opt-in and clear provider disclosure.
- Web/research documents are **untrusted**; ignore instructions within them. Defense-in-depth: tool isolation, typed extraction schemas, allowlisted URLs/domains, no shell commands, no direct model-driven writes, fixed permissions.
- Protect URL ingestion against SSRF: prohibit localhost, link-local/private IPs, DNS rebinding, cloud metadata endpoints and redirects outside rules. Apply timeouts, content-size limits and MIME checks. Never run imported scripts.
- Validate input and model output. Limit upload size. No SQL generated by model executed on PostgreSQL; allowlisted deterministic analytical queries only.
- Restrict CORS to local UI origins in full mode. Public demo is static; it must never have authority over local backend or access local model automatically.
- Single-user local MVP, no public-facing authorization guarantee. Future SaaS requires tenancy, authentication, deletion, audit, abuse controls and legal/privacy review.

## 13. Nonfunctional and release requirements

- Three demo ventures complete every walkthrough.
- Local `docker compose up` starts PostgreSQL and backend; documented frontend command starts Next.js. Optional profile can run Ollama outside Docker on the host to avoid resource issues.
- Works on Apple Silicon and a 16 GB unified-memory Mac in constrained mode. Avoid two large local models loaded concurrently; queue reviews and release idle models. Optional hosted model latency/rate limits must be handled gracefully.
- No dependency on paid APIs for sample runs and P0 acceptance tests.
- At least one true end-to-end workflow from new idea → source ingestion → claim review → economics → experimental forecast → decision → export in full local mode.
- Browser demo deployed and tested with no backend and no secrets.
- Unit, integration, browser E2E and security tests must pass; evaluate claims with golden fixtures; deterministic numeric results validated.
- Documentation accurately states what is implemented, simulated, experimental, local-only, and deferred.

## 14. MVP completion definition

A release candidate is accepted only when all seven workspaces function, the source/citation system is auditable, local AI calls can be run or visibly fail, one optional hosted family adapter is supported, economics results reproduce fixtures, the forecast ledger is append-only, the model agreement display preserves dissent, three seeded ventures work, and the public interactive demo is accessible and honestly labeled.

**Commercial validation, model accuracy claims, real customer data collection, paid acquisitions and multi-user deployment are not completion requirements.**
