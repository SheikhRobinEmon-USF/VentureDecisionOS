import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoGateway } from "./demo-gateway";

const raw = readFileSync(path.resolve(import.meta.dirname, "../../../../packages/fixtures/seed/ventures.json"), "utf8");

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal("fetch", async (url: string) => new Response(url.endsWith("manifest.json") ? JSON.stringify({ sha256: "test" }) : raw, { status: 200 }));
});

describe("demo gateway experiment updates", () => {
  it("keeps every patched field, not only status and gates", async () => {
    const g = new DemoGateway();
    const x = await g.updateExperiment("clinicflow", "cf-exp-0", { result_note: "Observed 12 days", method: "Revised method text" } as never);
    expect(x).toMatchObject({ result_note: "Observed 12 days", method: "Revised method text", status: "PLANNED", prerequisite_ids: [] });
    const again = (await g.getVenture("clinicflow")).experiments.find((e) => e.id === "cf-exp-0");
    expect(again).toMatchObject({ result_note: "Observed 12 days" });
  });

  it("refuses a start before upstream evidence and records a start check after it", async () => {
    const g = new DemoGateway();
    await expect(g.updateExperiment("clinicflow", "cf-exp-1", { status: "RUNNING" })).rejects.toMatchObject({ code: "PREREQUISITE_UNMET", status: 409 });
    for (const id of ["cf-exp-0", "cf-exp-2"]) {
      await g.updateExperiment("clinicflow", id, { status: "RUNNING" });
      await g.updateExperiment("clinicflow", id, { status: "SUCCEEDED", outcome_status: "CONFIRMED" });
    }
    const started = await g.updateExperiment("clinicflow", "cf-exp-1", { status: "RUNNING" });
    expect(started.start_check).toMatchObject({ prerequisite_ids: ["cf-exp-0", "cf-exp-2"], prerequisites_satisfied: true });
    expect((await g.validationPlan("clinicflow")).kpi).toEqual({ executed: 3, recorded: 3, with_prerequisites_satisfied: 3, unrecorded: 0, ratio: "1.0000" });
  });

  it("rejects a cycle and stores nothing", async () => {
    const g = new DemoGateway();
    await expect(g.updateExperiment("clinicflow", "cf-exp-0", { prerequisite_ids: ["cf-exp-1"] })).rejects.toMatchObject({ code: "INVALID_DEPENDENCY", message: "circular dependency: cf-exp-0 -> cf-exp-1 -> cf-exp-0" });
    expect((await g.getVenture("clinicflow")).experiments.find((e) => e.id === "cf-exp-0")?.prerequisite_ids).toEqual([]);
  });
});
