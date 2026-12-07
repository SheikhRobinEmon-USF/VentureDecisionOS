import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assumptionBreakpoints, dossierMarkdown, evaluateVenture, lockVersion, runScenario, ScenarioError, verifyClaim, verifyChain, type SeedData, type ScenarioInputs } from "../src";

const root = new URL("../../../", import.meta.url);
const seed = JSON.parse(readFileSync(new URL("packages/fixtures/seed/ventures.json", root), "utf8")) as SeedData;
const golden = JSON.parse(readFileSync(new URL("tests/parity/golden.json", root), "utf8"));
const run = (inputs: ScenarioInputs) => { try { return { ok: runScenario(inputs) }; } catch (e) { if (e instanceof ScenarioError) return { error: e.message }; throw e; } };

describe("Python/TypeScript parity on golden fixtures", () => {
  it("exports the ClinicFlow Markdown dossier identically", () => {
    const v = seed.ventures.find(({ id }) => id === "clinicflow")!;
    expect(dossierMarkdown(v, evaluateVenture(v), seed.evidence, "demo")).toBe(golden.clinicflow_markdown);
  });
  for (const v of seed.ventures) {
    it(`venture evaluation ${v.id}`, () => expect(evaluateVenture(v)).toEqual(golden.ventures[v.id]));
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
