import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeConcentration, ConcentrationError, type ConcentrationRequest, DependencyError, planDependencies, type DependencyExperiment, BudgetError, planResearchBudget, type BudgetRequest, type PlannerContext, assumptionBreakpoints, decisionFreshnessHistory, dossierMarkdown, evaluateVenture, evidenceFreshness, lockVersion, runScenario, ScenarioError, verifyClaim, verifyChain, type SeedData, type ScenarioInputs } from "../src";

const root = new URL("../../../", import.meta.url);
const seed = JSON.parse(readFileSync(new URL("packages/fixtures/seed/ventures.json", root), "utf8")) as SeedData;
const captureDates = new Map(seed.snapshots.map((s) => [s.id, s.retrieved_at]));
const datedEvidence = seed.evidence.map((item) => ({ ...item, retrieved_at: captureDates.get(item.snapshot_id) }));
const evalSeed = (v: SeedData["ventures"][number]) => evaluateVenture(v, 2026, "2026-11-30", datedEvidence);
const golden = JSON.parse(readFileSync(new URL("tests/parity/golden.json", root), "utf8"));
const run = (inputs: ScenarioInputs) => { try { return { ok: runScenario(inputs) }; } catch (e) { if (e instanceof ScenarioError) return { error: e.message }; throw e; } };

describe("Python/TypeScript parity on golden fixtures", () => {
  it("exports the ClinicFlow Markdown dossier identically", () => {
    const v = seed.ventures.find(({ id }) => id === "clinicflow")!;
    expect(dossierMarkdown(v, evalSeed(v), seed.evidence, "demo")).toBe(golden.clinicflow_markdown);
  });
  for (const v of seed.ventures) {
    it(`venture evaluation ${v.id}`, () => expect(evalSeed(v)).toEqual(golden.ventures[v.id]));
    for (const s of v.scenarios) it(`scenario ${s.id}`, () => expect(run(s.inputs)).toEqual(golden.scenarios[s.id]));
    it(`forecast hash chain ${v.id}`, async () => {
      const f = v.forecasts[0]; const v1 = f.versions[0];
      const re = await lockVersion(f.event, [], { locked_at: v1.locked_at, created_by: v1.created_by, evidence_snapshot_id: v1.evidence_snapshot_id, assumptions: v1.assumptions, probability: v1.probability, confidence_label: v1.confidence_label, rationale: v1.rationale });
      expect(re.version_hash).toBe(v1.version_hash);
      expect((await verifyChain(f.versions)).valid).toBe(true);
    });
  }
  for (const [id, expected] of Object.entries(golden.assumption_breakpoints)) {
    it(`assumption breakpoints ${id} match Python and reproduce the cash boundary`, () => {
      const inputs = seed.ventures.flatMap((v) => v.scenarios).find((s) => s.id === id)!.inputs;
      const rows = assumptionBreakpoints(inputs);
      expect(rows).toEqual(expected);
      for (const { driver, viable, unviable } of rows) {
        if (!viable || !unviable) continue;
        for (const [point, expectedViability] of [[viable, true], [unviable, false]] as const) {
          const projection = runScenario({ ...inputs, [driver]: point.value }, { sensitivity: false });
          expect(projection.summary.cash_out_month === null).toBe(expectedViability);
          expect(projection.rows[point.month - 1].cash_end).toBe(point.minimum_cash);
        }
      }
    });
  }
  for (const e of golden.edge) it(`edge case: ${e.name}`, () => expect(run(e.inputs)).toEqual(e.result));
  for (const [i, c] of golden.verify.entries()) it(`claim verification #${i}`, () => expect(verifyClaim(c.claim, seed.snapshots[0])).toEqual(c.result));
});

describe("evidence expiration", () => {
  it("preserves the captured deadline, groups dependents, and leaves forecast hashes intact", async () => {
    const venture = structuredClone(seed.ventures[0]);
    const claim = venture.claims.find((item) => item.id === "cf-c02")!;
    const evidence = datedEvidence.find((item) => item.id === claim.evidence_ids[0])!;
    venture.claims.push({ ...claim, id: "synthetic-dependent", critical: true });
    const scenario = venture.scenarios.find((item) => item.name === "Base")!;
    scenario.inputs.assumption_claim_ids = { new_customers_per_month: "synthetic-dependent" };
    // A publisher was refreshed later, after these claims were frozen.
    const source = venture.sources.find((s) => s.id === evidence.source_id)!;
    source.snapshot_id = "newer-snapshot";
    source.retrieved_at = "2027-11-28T00:00:00Z";
    const before = JSON.stringify(venture.forecasts);
    const due = evidenceFreshness(venture, "2027-10-30", datedEvidence);
    const expiring = due.rows.find((row) => row.evidence_id === evidence.id);
    expect(expiring).toMatchObject({ status: "DUE_SOON", days_remaining: 30, expires_on: "2027-11-29" });
    const expired = evidenceFreshness(venture, "2027-11-29", datedEvidence);
    expect(expired.decision_status).toBe("REVALIDATION_REQUIRED");
    const row = expired.rows.find((item) => item.evidence_id === evidence.id);
    expect(row).toMatchObject({
      status: "EXPIRED", days_remaining: 0, claim_ids: ["cf-c02", "synthetic-dependent"],
      assumptions: [{ claim_id: "synthetic-dependent", label: "new_customers_per_month", scenario_id: scenario.id }],
    });
    expect(decisionFreshnessHistory([{ id: "archived", recommendation: "EXPERIMENT", report: due }], "2027-11-29").decisions[0])
      .toMatchObject({ status: "REVALIDATION_REQUIRED", expired_claim_ids: ["cf-c02", "synthetic-dependent"] });
    expect(evidenceFreshness(venture, "2027-11-29", []).rows.find((item) => item.evidence_id === evidence.id)?.status).toBe("UNKNOWN");
    expect(JSON.stringify(venture.forecasts)).toBe(before);
    expect((await verifyChain(venture.forecasts[0].versions)).valid).toBe(true);
  });
});

describe("forecast ledger", () => {
  it("successor versions chain and tampering is detected", async () => {
    const f = seed.ventures[0].forecasts[0];
    const v2 = await lockVersion(f.event, f.versions, { locked_at: "2027-01-10T00:00:00+00:00", created_by: "test", probability: "0.3" });
    expect(v2.version_number).toBe(2);
    expect(v2.previous_version_hash).toBe(f.versions[0].version_hash);
    expect(Object.isFrozen(v2)).toBe(true);
    expect((await verifyChain([...f.versions, v2])).valid).toBe(true);
    const tampered = { ...f.versions[0], probability: "0.9" };
    expect((await verifyChain([tampered, v2])).broken_at).toBe(1);
  });
  it("rejects calibrated labels and out-of-range probabilities", async () => {
    const f = seed.ventures[0].forecasts[0];
    await expect(lockVersion(f.event, [], { locked_at: "x", created_by: "t", calibration: "CALIBRATED" })).rejects.toThrow(/UNCALIBRATED/);
    await expect(lockVersion(f.event, [], { locked_at: "x", created_by: "t", probability: "1.2" })).rejects.toThrow(/between 0 and 1/);
  });
});

describe("economics invariants", () => {
  it("rejects binary floats", () => {
    const base = seed.ventures[0].scenarios[1].inputs;
    expect(() => runScenario({ ...base, price_per_customer_monthly: 149 as unknown as string })).toThrow(/binary float/);
  });
  it("USD scenario reports unit direction", () => {
    const r = runScenario(seed.ventures[1].scenarios[1].inputs, { sensitivity: false });
    expect(r.summary.usd?.direction).toMatch(/^1 USD = 121\.92\d* BDT$/);
  });
});

describe("research budget planner parity", () => {
  const budget = JSON.parse(readFileSync(new URL("tests/fixtures/research_budget_fixtures.json", root), "utf8")) as { context: PlannerContext; cases: { name: string; request: BudgetRequest }[]; errors: { name: string; request: BudgetRequest }[] };
  const plan = (r: BudgetRequest) => { try { return { ok: planResearchBudget(r, budget.context) }; } catch (e) { if (e instanceof BudgetError) return { error: e.message }; throw e; } };
  for (const c of [...budget.cases, ...budget.errors]) it(`plan: ${c.name}`, () => expect(plan(c.request)).toEqual(golden.research_budget[c.name]));
  it("is independent of candidate order", () => {
    const c = budget.cases[3];
    expect(plan({ ...c.request, candidates: [...c.request.candidates].reverse() })).toEqual(golden.research_budget[c.name]);
  });
});

describe("validation dependency planner parity", () => {
  const deps = JSON.parse(readFileSync(new URL("tests/fixtures/validation_dependency_fixtures.json", root), "utf8")) as { valid: { name: string; experiments: DependencyExperiment[] }[]; rejected: { name: string; experiments: DependencyExperiment[] }[] };
  const plan = (x: DependencyExperiment[]) => { try { return { ok: planDependencies(x) }; } catch (e) { if (e instanceof DependencyError) return { error: e.message }; throw e; } };
  for (const c of [...deps.valid, ...deps.rejected]) it(`dependencies: ${c.name}`, () => expect(plan(c.experiments)).toEqual(golden.validation_dependencies[c.name]));
});

describe("customer concentration parity", () => {
  const conc = JSON.parse(readFileSync(new URL("tests/fixtures/concentration_fixtures.json", root), "utf8")) as { cases: { name: string; request: ConcentrationRequest }[]; errors: { name: string; request: ConcentrationRequest }[] };
  const run = (r: ConcentrationRequest) => { try { return { ok: analyzeConcentration(r) }; } catch (e) { if (e instanceof ConcentrationError) return { error: e.message }; throw e; } };
  for (const c of [...conc.cases, ...conc.errors]) it(`concentration: ${c.name}`, () => expect(run(c.request)).toEqual(golden.concentration[c.name]));
  it("is independent of account order", () => {
    const c = conc.cases[13];
    expect(run({ ...c.request, accounts: [...c.request.accounts].reverse() })).toEqual(golden.concentration[c.name]);
  });
});
