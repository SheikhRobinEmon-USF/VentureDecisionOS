# Decisions

Each entry: decision, reason, consequence. Conflicts between documents are resolved in favour of user safety, evidence integrity and the PRD's non-goals.

1. **Companion documents 03, 04 and 05 were not provided.** The API and table contracts, test plan and research policy were derived from the PRD and development guide. The generated OpenAPI (`packages/contracts/openapi.json`) is the interface truth.
2. **Versions pinned at scaffold time (2026-11-29)** with a 7-day supply-chain cooldown (`minimumReleaseAge`, `uv exclude-newer`): Next.js 16.4.6, React 19.3.1, Tailwind CSS 4.3.5, Motion 14.14.0, ECharts 6.1.0, React Aria Components 1.22.1, TanStack Query 5.108.2, Zod 4.6.7, decimal.js 10.6.0, TypeScript 6.0.3, Vitest 5.1.1, Playwright 1.65.1; FastAPI, SQLAlchemy 2.0, Alembic, psycopg 3, Pydantic 2, httpx, DuckDB, Hypothesis via `uv.lock`. Same stack family as the owner's portfolio projects.
3. **Static export for both modes.** The local UI is also a static export calling FastAPI from the browser, so local and demo share one build path and every milestone exercises export constraints.
4. **SQLAlchemy Core with synchronous psycopg** instead of async ORM: simpler transactions for append-only writes; FastAPI runs sync handlers in its threadpool.
5. **JSONB aggregates.** Venture, claim, scenario and round payloads are stored as JSONB in the seed shape, with indexed scalar columns for state, material and status. Keeps API, demo and export one shape.
6. **Expected (fractional) customers.** The deterministic model keeps customer counts at 4 dp and money at 2 dp per month, half-even, in both languages.
7. **Capacity step costs** add one step per full block of `every_customers` beyond the first block. Break-even customers use base fixed costs only and say so.
8. **Decision gate precedence 1 (legal or safety)** returns `INSUFFICIENT_EVIDENCE` with `hold: true`, because the PRD's decision set has no HOLD value.
9. **Derived estimates built on unverified inputs stay HYPOTHESIS.** Only derivations whose inputs are verified count as ESTIMATED support.
10. **Claim numbers may be rounded either way** (claim 121.92 against source 121.9208, or the reverse) at the stated precision; anything else fails.
11. **Evidence confidence weights** (reliability .25, recency .15, geography .15, directness .20, contradiction handling .10, coverage .15) are illustrative policy weights.
12. **Agreement thresholds:** 0.90 agreement target, 0.80 minimum coverage, 2 rounds max, then CONTESTED.
13. **Seed review rounds are authored synthetic fixtures** labeled `AUTHORED_SYNTHETIC`. Live rounds are labeled `RECORDED` (live model) or `FIXTURE_RUN`/`NO_REVIEWERS`.
14. **Competitors are unnamed archetypes** because competitor pages could not be snapshotted under clear terms.
15. **World Bank was added to this build environment's network allowlist** to pin real data; `data.worldbank.org` URLs are cited for humans. URL ingestion fails closed where local DNS is unavailable.
16. **Ollama could not be installed in the build sandbox** (its hosts are not reachable). The adapter is tested against a protocol-faithful mock; a real Ollama run is a manual acceptance step on the owner's machine.
17. **UI components live in `apps/web`** rather than a separate `packages/ui`: there is one consumer and the design system is a token file plus primitives. `packages/config` was not needed.
18. **Data-driven workspaces render after mount** to keep static HTML and hydration identical; the landing page, methodology and about pages prerender fully.
19. **Workspace reset and venture deletion** are the only operations allowed to remove append-only rows, by explicit user action in one transaction.
20. **Commits are authored by Sheikh Robin Emon only**, with no co-author trailers, at the owner's request.
21. **Data visualization layer (ECharts 6, SVG renderer, loaded on demand).** Charts: claim-mix donut and materiality treemap (Research), ventures × claim-state heat map (Ideas), verdict heat map and agreement/coverage meters (Review), world map with US and Bangladesh plus a US = 100 index bar and an FX vs PPP bar (Economics), cash area, customers flow and stacked cost charts plus the sensitivity tornado (Simulator), uncalibrated probability step line (Validation), readiness radar and confidence factor bars (Decision). Every chart has one value axis (no dual axes), a descriptive `aria-label`, and an adjacent table or text with the same numbers.
22. **Chart colors are validated tokens** (`--state-*`, `--series-*`, `--seq-*` in `globals.css`), checked with the dataviz palette validator against both surfaces (`#121927` dark, `#fefdfb` light). The five claim-state hues pass lightness, chroma, CVD and normal-vision gates in both modes. MISSING is an intentional neutral gray ("no data"); where it borders red in dark mode it relies on direct labels and 2px gaps. Red and green are never the only distinction (customer flows use blue and orange).
23. **The donut is kept because it was requested**, limited to at most six labeled parts with the total in the centre; comparisons between parts use bars or the treemap.
24. **Map geometry** is Natural Earth 110m via `world-atlas` (ISC), copied to `public/geo` at build and fetched only by the Economics Lab. Antarctica and antimeridian-wrapping fragments are dropped for display. Only the US and Bangladesh carry values; every other country is shown as no data.
