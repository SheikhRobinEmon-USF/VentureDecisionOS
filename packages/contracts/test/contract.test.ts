import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENDPOINTS, path } from "../src";

const spec = JSON.parse(readFileSync(new URL("../openapi.json", import.meta.url), "utf8")) as { paths: Record<string, Record<string, unknown>> };

describe("web client endpoints exist in the FastAPI OpenAPI schema", () => {
  for (const [name, [m, p]] of Object.entries(ENDPOINTS)) {
    it(`${name}: ${m.toUpperCase()} ${p}`, () => {
      expect(spec.paths[p], `path ${p} missing from openapi.json`).toBeDefined();
      expect(Object.keys(spec.paths[p])).toContain(m);
    });
  }
  it("encodes path parameters", () => {
    expect(path("getVenture", { vid: "a/b" })).toBe("/api/v1/ventures/a%2Fb");
    expect(() => path("getVenture")).toThrow(/missing path parameter vid/);
    expect(path("indicators", {}, { countries: "US,BD" })).toBe("/api/v1/economics/indicators?countries=US%2CBD");
  });
});
