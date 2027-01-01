"use client";
import { SectionHeader, Card } from "../ui";
import { DIMENSIONS } from "@vdos/domain";

export function Methodology() {
  return (
    <div className="space-y-6">
      <SectionHeader title="Methodology">The rules behind each score, state and recommendation. Rules are versioned; weights are policy choices, not fitted probabilities.</SectionHeader>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Claim taxonomy">
          <dl className="space-y-2 text-sm">
            {[["OBSERVED", "Direct, verified user-provided outcome or reproducible primary observation."], ["OFFICIAL_STATISTIC", "Original statistical publisher with definition, scope and vintage."], ["DOCUMENTED_FACT", "Verifiable fact from a dated primary or secondary source."], ["DERIVED_ESTIMATE", "Deterministic calculation from auditable inputs. Stays a hypothesis if any input is unverified."], ["HYPOTHESIS", "Untested proposition, including AI idea suggestions."], ["CONTRADICTED", "Incompatible with current verified evidence on the same metric, period and geography."], ["UNVERIFIED", "Source missing, inaccessible or inadequate."]].map(([k, d]) => <div key={k}><dt className="font-mono text-xs font-semibold text-amber">{k}</dt><dd className="text-ink-2">{d}</dd></div>)}
          </dl>
        </Card>
        <Card title="Verification rules">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">
            <li>The quotation must exist in the immutable snapshot (whitespace-normalized).</li>
            <li>A numeric value must match a number in the quotation at the stated precision, and needs a unit.</li>
            <li>The claim period and geography must agree with the snapshot metadata.</li>
            <li>Causal language (because, drives, leads to) requires causal language in the source.</li>
            <li>A source that could not be retrieved verifies nothing, and does not disprove anything either.</li>
          </ul>
        </Card>
        <Card title="Economics (engine econ-1.0.0)">
          <ul className="space-y-1.5 font-mono text-xs text-ink-2">
            <li>revenue = paying customers x monthly price</li>
            <li>contribution = revenue - customers x variable cost</li>
            <li>operating result = contribution - fixed costs - capacity steps</li>
            <li>break-even customers = ceil(fixed / (price - variable)) if positive</li>
            <li>LTV = ARPA x contribution margin / monthly churn (rough heuristic)</li>
            <li>runway = cash / month-1 net burn, only when burning</li>
            <li>USD = local / (1 USD = X local), nominal dated FX only</li>
          </ul>
          <p className="mt-3 text-xs text-muted">Decimal arithmetic, 28 significant digits, half-even rounding to cents each month. Python and TypeScript implementations are checked against shared golden fixtures.</p>
        </Card>
        <Card title="Readiness rubric (readiness-1.0.0)">
          <table className="data-table"><caption>score = sum(weight x level / 4) over dimensions with verified or estimated evidence. Below 60% coverage the score is Not scorable.</caption><thead><tr><th scope="col">Dimension</th><th scope="col" className="num">Weight</th></tr></thead><tbody>{DIMENSIONS.map(([k, l, w]) => <tr key={k}><td>{l}</td><td className="num">{w}</td></tr>)}</tbody></table>
        </Card>
        <Card title="Model agreement">
          <p className="font-mono text-xs text-ink-2">agreement = agreed supported material weight / reviewed supported material weight</p>
          <p className="mt-1 font-mono text-xs text-ink-2">coverage = reviewed supported material weight / total material weight</p>
          <p className="mt-3 text-sm text-ink-2">ALIGNED requires two genuinely different model families, coverage of at least 80%, agreement of at least 90% and no critical dissent. A skeptic from a primary reviewer&apos;s family is not counted as a vote. After two rounds, unresolved disagreement is CONTESTED. Agreement is not correctness and not venture success odds.</p>
        </Card>
        <Card title="Decision gate (gate-1.0.0)">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
            <li>Critical legal or safety issue: hold and explain.</li>
            <li>Material evidence gaps: INSUFFICIENT_EVIDENCE, or EXPERIMENT if a viable test is defined.</li>
            <li>Fatal verified contradiction: STOP. Negative unit contribution: PIVOT.</li>
            <li>Open material hypotheses: EXPERIMENT.</li>
            <li>BUILD only if readiness meets the stage threshold, confidence is not LOW or UNKNOWN, the board is ALIGNED with no critical dissent, and an experiment has a CONFIRMED successful outcome.</li>
          </ol>
        </Card>
        <Card title="Research budget planner (research-budget-1.0.0)">
          <p className="text-sm text-ink-2">Across up to five ventures, choose the candidate tests with the highest total user-supplied information-value score (0 to 100) whose summed cost and effort fit both limits. Every combination of at most 15 eligible tests is checked, at most one test per assumption, in one currency with no conversion. Only uncertain key assumptions qualify (not verified, or verified with expired evidence). Ties: higher score, lower cost, lower effort, more ventures, then test ID. Scores are relative priorities, not calibrated returns. Saved plans are append-only.</p>
        </Card>
        <Card title="Validation dependency planner (validation-dependencies-1.0.0)">
          <p className="text-sm text-ink-2">Experiments may name prerequisite experiments in the same venture. A prerequisite is satisfied only by an upstream test that SUCCEEDED with a CONFIRMED outcome; until then the downstream test cannot start or record a result. Self, unknown, duplicate and circular links are refused with the exact loop. The execution order lists every test after its prerequisites, ties following the experiment log. The KPI counts recorded starts whose prerequisites were satisfied; earlier starts are shown as unrecorded.</p>
        </Card>
        <Card title="Customer concentration (concentration-1.0.0)">
          <p className="text-sm text-ink-2">Shares come from the entered monthly revenue of up to 25 customers or segments. HHI is the sum of squared percentage shares (0 to 10,000). Level uses the largest share: moderate from 10%, high from 25%; these are policy thresholds, not a standard. A loss removes the lost share of modeled revenue and variable cost, rounded to cents each month, from the chosen month to the end of the horizon; fixed, step and acquisition costs are unchanged. The saved scenario is read only, and each saved analysis is a new record.</p>
        </Card>
        <Card title="Forecasts">
          <p className="text-sm text-ink-2">Events are observable and date-bounded with a denominator and evidence standard. Versions are hash-chained (SHA-256 over canonical JSON) and append-only; PostgreSQL triggers reject UPDATE and DELETE. Outcomes are separate records. Probabilities are UNCALIBRATED. Brier score and log loss exist only as engineering checks on synthetic fixtures.</p>
        </Card>
        <Card title="Data sources">
          <p className="text-sm text-ink-2">World Bank Indicators API v2 (keyless, CC BY 4.0) for exchange rates, PPP conversion factors, income, population, Internet use and account ownership in the US and Bangladesh. The ICP benchmark cycle is 2021; later PPP years are extrapolations. Other adapters (FRED, Census, BLS, IMF, Bangladesh government data) are optional or not yet configured and are shown as missing rather than guessed.</p>
        </Card>
      </div>
    </div>
  );
}

export function About() {
  return (
    <div className="max-w-3xl space-y-6">
      <SectionHeader title="About">Venture Decision OS helps founders and product teams evaluate venture ideas for the United States and Bangladesh against sourced evidence.</SectionHeader>
      <Card title="What is real and what is not">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">
          <li>The three sample ventures (ClinicFlow, Shonar Budget, AuditBridge) are fictional. Their internal assumptions are simulated.</li>
          <li>Official indicators come from a real World Bank API snapshot with its retrieval date, period and SHA-256 digest.</li>
          <li>Competitors are unnamed mock archetypes without pricing.</li>
          <li>Review rounds in the demo were written by hand. No model generated them.</li>
          <li>Forecast outcomes in the demo are illustrative examples.</li>
          <li>There are no surveys, outreach, payments, accounts or analytics.</li>
        </ul>
      </Card>
      <Card title="Two runtime modes">
        <p className="text-sm text-ink-2">Local full mode runs Next.js against a FastAPI backend with PostgreSQL, a durable research job worker, SSRF-hardened source ingestion and optional Ollama or opt-in hosted reviewers. The public demo is a static export that runs the same deterministic engines in TypeScript and keeps changes in browser storage.</p>
      </Card>
      <p className="text-xs text-muted">Not financial, legal or investment advice. Working product name; not trademark-cleared.</p>
    </div>
  );
}
