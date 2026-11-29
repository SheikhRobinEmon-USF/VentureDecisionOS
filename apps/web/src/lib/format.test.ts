import { describe, expect, it } from "vitest";
import { fmtMoney, fmtNum, fmtPct } from "./format";

describe("formatting never invents values", () => {
  it("missing stays missing", () => { expect(fmtNum(null)).toBe("missing"); expect(fmtMoney(undefined, "USD")).toBe("missing"); });
  it("groups and rounds half-even", () => { expect(fmtNum("1234567.125", 2)).toBe("1,234,567.12"); expect(fmtMoney("-5000", "BDT")).toBe("-৳5,000"); });
  it("percent", () => { expect(fmtPct("0.8400")).toBe("84.0%"); expect(fmtPct(null)).toBe("n/a"); });
});
