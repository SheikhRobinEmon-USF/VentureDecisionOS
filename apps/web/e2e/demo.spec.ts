import { expect, test } from "@playwright/test";
import type { Claim, Source } from "@vdos/domain";
import { axe, ROUTES, watch } from "./helpers";

const ORIGIN = "http://127.0.0.1:4173";
const VENDOR_RETRIEVED = "2026-11-30";
const CLINICFLOW_VENDORS = [
  {
    id: "cf-comp-nexhealth",
    name: "NexHealth",
    claimId: "cf-nexhealth-online-booking",
    url: "https://www.nexhealth.com/features/nexhealth-online-booking",
  },
  {
    id: "cf-comp-weave",
    name: "Weave",
    claimId: "cf-weave-online-booking",
    url: "https://www.getweave.com/weave-scheduling/",
  },
];

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem("e2e-init")) { localStorage.clear(); sessionStorage.setItem("e2e-init", "1"); } }); });

test("every route loads directly, shows the demo label, and makes no off-origin requests", async ({ page }) => {
  const w = watch(page, ORIGIN);
  for (const r of ROUTES) {
    await page.goto(r);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("DEMO · recorded research + local interactive calculations")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  expect(w.errors).toEqual([]);
  expect(w.foreign).toEqual([]);
});

test("accessibility: no serious or critical axe violations on any workspace", async ({ page }) => {
  for (const r of ROUTES) {
    await page.goto(r);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(300);
    await axe(page);
  }
});

test("research: a grounded claim opens its source, period, excerpt and transformation", async ({ page }) => {
  await page.goto("/research/?venture=clinicflow");
  await page.getByRole("tab", { name: "Claims & evidence" }).click();
  await page.getByRole("button", { name: /Inspect claim cf-c02/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("United States (USA) 2024: Individuals using the Internet (% of population) = 94.69380188")).toBeVisible();
  await expect(dialog.getByText("World Bank, World Development Indicators").first()).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Open on publisher site/ })).toHaveAttribute("href", /data\.worldbank\.org\/indicator\/IT\.NET\.USER\.ZS/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: /Inspect claim cf-c08/ }).click();
  await expect(page.getByRole("dialog").getByText("Not established fact")).toBeVisible();
});

test("research: ClinicFlow vendor documentation is inspectable and scoped to ClinicFlow", async ({ page }) => {
  const w = watch(page, ORIGIN);
  await page.goto("/research/?venture=clinicflow");
  await expect(page.getByText(/ClinicFlow is a fictional venture/)).toBeVisible();
  const tab = page.getByRole("tab", { name: "Competitors" });
  await tab.click();
  const panel = page.getByRole("tabpanel", { name: "Competitors" });
  const table = panel.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Online booking" })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(CLINICFLOW_VENDORS.length + 1);
  for (const vendor of CLINICFLOW_VENDORS) {
    const row = table.getByRole("row").filter({ hasText: vendor.name });
    await expect(row.getByRole("cell", { name: "Unknown", exact: true })).toBeVisible();
    await expect(row.getByText(VENDOR_RETRIEVED, { exact: false })).toBeVisible();
    await expect(row.getByText("Unverified", { exact: true })).toBeVisible();
    await expect(row.getByText("Verified", { exact: true })).toHaveCount(0);
    await row.getByRole("button", { name: `Inspect ${vendor.name} online booking evidence` }).click();
    const dialog = page.getByRole("dialog", { name: "Claim provenance" });
    await expect(dialog.getByText(vendor.claimId, { exact: true })).toBeVisible();
    await expect(dialog.getByText(vendor.name, { exact: true })).toBeVisible();
    await expect(dialog.getByText(/official vendor page/i)).toBeVisible();
    await expect(dialog.getByText(VENDOR_RETRIEVED, { exact: true })).toBeVisible();
    await expect(dialog.getByRole("link", { name: vendor.url })).toHaveAttribute("href", vendor.url);
    await expect(dialog.getByText("Not established fact")).toBeVisible();
    await expect(dialog.locator("blockquote")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close provenance drawer" }).click();
    await expect(dialog).toBeHidden();
  }
  const picker = page.getByRole("combobox", { name: "Venture" });
  for (const [id, name] of [["auditbridge", "AuditBridge"], ["shonar-budget", "Shonar Budget"]]) {
    await picker.selectOption(id);
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
    await tab.click();
    await expect(panel.getByText("Mock archetypes, not real companies", { exact: true })).toBeVisible();
    await expect(panel.getByText(/NexHealth|Weave/)).toHaveCount(0);
  }
  expect(w.errors).toEqual([]);
  expect(w.foreign).toEqual([]);
});

test("evidence expiration flags a saved decision and preserves forecast history", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-11-28T15:00:00Z"));
  await page.goto("/decision/?venture=clinicflow");
  await page.getByRole("button", { name: "Save decision snapshot" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Decision snapshot saved" })).toBeVisible();
  await expect(page.getByText(/of 1 tracked saved decisions/)).toBeVisible();

  await page.clock.setFixedTime(new Date("2027-11-29T15:00:00Z"));
  await page.reload();
  await expect(page.getByText("1 expired record supporting the current decision.")).toBeVisible();
  await expect(page.getByText(/Revalidation required.*cf-c02/)).toBeVisible();
  await page.getByRole("link", { name: "Review evidence deadlines" }).click();
  const panel = page.getByRole("tabpanel", { name: "Evidence expiration" });
  const row = panel.getByRole("row").filter({ hasText: "ev-wdi-IT.NET.USER.ZS-US" });
  await expect(row.getByText("Expired", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "cf-c02", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Claim provenance" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/validation/?venture=clinicflow");
  await expect(page.getByText(/Hash chain verified in your browser/)).toBeVisible();
});

test("research: a paraphrased quote is rejected, an exact quote verifies", async ({ page }) => {
  await page.goto("/research/?venture=auditbridge");
  await page.getByRole("tab", { name: "Add evidence" }).click();
  await page.getByLabel("Claim", { exact: true }).fill("BD FX invented");
  await page.getByLabel("Exact quotation from the snapshot").fill("the taka is worth about 120 per dollar");
  await page.getByRole("button", { name: "Propose and verify" }).click();
  await expect(page.getByText("Saved as unverified")).toBeVisible();
  await expect(page.getByText("quotation not found in snapshot")).toBeVisible();
  await page.getByLabel("Claim", { exact: true }).fill("Bangladesh 2025 FX");
  await page.getByLabel("Exact quotation from the snapshot").fill("Bangladesh (BGD) 2025: Official exchange rate (LCU per US$, period average) = 121.920836605034");
  await page.getByLabel("Value").fill("121.92");
  await page.getByLabel("Unit").fill("BDT per USD");
  await page.getByLabel("Period").fill("2025");
  await page.getByLabel("Geography").selectOption("BD");
  await page.getByRole("button", { name: "Propose and verify" }).click();
  await expect(page.getByText("Saved as verified")).toBeVisible();
});

test("review: authored fixtures are labeled and an invented citation is rejected", async ({ page }) => {
  await page.goto("/review/?venture=clinicflow");
  await expect(page.getByText("Authored synthetic fixture, no model ran")).toBeVisible();
  await expect(page.getByText(/cites evidence not in frozen bundle: ev-invented-pricing-survey/)).toBeVisible();
  await expect(page.getByText("Insufficient coverage")).toBeVisible();
  await page.getByRole("combobox", { name: "Venture" }).selectOption("shonar-budget");
  await expect(page.getByText("Limited independence").first()).toBeVisible();
});

test("simulator: inputs move the plan deterministically; versions save, persist and reset", async ({ page }) => {
  await page.goto("/simulator/?venture=clinicflow");
  const cash = page.locator("p.eyebrow", { hasText: "Ending cash" }).locator("xpath=following-sibling::p[1]");
  const before = await cash.textContent();
  await page.getByLabel("Fixed operating costs / month exact value").fill("9000");
  await expect(cash).not.toHaveText(before!);
  const after = await cash.textContent();
  await page.getByLabel("Fixed operating costs / month exact value").fill("6500");
  await expect(cash).toHaveText(before!);
  await page.getByLabel("Fixed operating costs / month exact value").fill("9000");
  await expect(cash).toHaveText(after!);
  await page.getByRole("button", { name: /Save as v2/ }).click();
  await expect(page.getByText("Saved Base v2. The previous version is unchanged.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Scenario version")).toContainText("Base v2");
  await page.getByLabel("Monthly churn exact value").fill("1.5");
  await expect(page.getByText("Invalid inputs")).toBeVisible();
  await page.goto("/settings/");
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  await expect(page.getByText("Demo data reset to the deterministic initial state.")).toBeVisible();
  await page.goto("/simulator/?venture=clinicflow");
  await expect(page.getByLabel("Scenario version")).not.toContainText("Base v2");
});

test("simulator ranks cash boundaries and saves an evidence link with a scenario version", async ({ page }) => {
  await page.goto("/simulator/?venture=clinicflow");
  const region = page.getByRole("region", { name: "Assumption breakpoints, scrollable" });
  const scenario = page.getByLabel("Scenario version");
  await scenario.selectOption({ label: "Base v1 (USD)" });
  const rows = region.getByRole("row");
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(1)).toContainText("Price per customer");
  await expect(rows.nth(1)).toContainText("USD 222.45");
  const claim = region.getByLabel("Claim for Price per customer", { exact: true });
  await claim.selectOption("cf-c06");
  await region.getByRole("button", { name: "Inspect Price per customer claim" }).click();
  await expect(page.getByRole("dialog")).toContainText("Clinics would pay USD 149");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save as v2" }).click();
  await expect(scenario).toHaveValue(/s-local-/);
  await page.reload();
  await scenario.selectOption({ label: "Base v2 (USD)" });
  await expect(claim).toHaveValue("cf-c06");
  await page.getByLabel("Price per customer / month exact value").fill("150");
  await expect(claim).toHaveValue("");
});

test("economics: FX converts billing, PPP is context only", async ({ page }) => {
  await page.goto("/economics/?venture=auditbridge");
  await expect(page.getByText("Billing conversion (nominal FX)")).toBeVisible();
  await expect(page.getByText("Context only. Never used to convert billable cash.")).toBeVisible();
  await page.getByLabel("Price in USD per month").fill("49");
  await expect(page.getByText("৳5,974.12")).toBeVisible();
  await page.getByLabel("Actual FX assumption (1 USD = X BDT)").fill("120");
  await expect(page.getByText("৳5,880.00")).toBeVisible();
});

test("validation: locked forecasts reject edits; successors chain; outcomes are separate", async ({ page }) => {
  await page.goto("/validation/?venture=clinicflow");
  await expect(page.getByText(/Hash chain verified in your browser \(1 version\)/)).toBeVisible();
  await page.getByRole("button", { name: "Try to edit version 1" }).click();
  await expect(page.getByText("Rejected: locked versions are append-only")).toBeVisible();
  await page.getByText("Lock a successor version", { exact: true }).click();
  await page.getByLabel("Probability (optional, UNCALIBRATED)").fill("0.3");
  await page.getByLabel("Rationale").fill("New information after design review");
  await page.getByRole("button", { name: "Lock version 2" }).click();
  await expect(page.getByText(/Hash chain verified in your browser \(2 versions\)/)).toBeVisible();
  await page.getByText("Record an outcome", { exact: true }).click();
  await page.getByRole("button", { name: "Record outcome" }).click();
  await expect(page.getByText("Outcome recorded", { exact: true }).first()).toBeVisible();
  await expect(page.locator("li", { hasText: "Illustrative entry on fictional data." }).getByText("Simulated")).toBeVisible();
});

test("decision: gates, not-scorable readiness, labeled override and exports", async ({ page }) => {
  await page.goto("/decision/?venture=clinicflow");
  await expect(page.getByText("MATERIAL_GAPS")).toBeVisible();
  await expect(page.getByText("Not scorable").first()).toBeVisible();
  await expect(page.getByText("not computed", { exact: true })).toBeVisible();
  const [md] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Markdown" }).click()]);
  const text = await (await md.createReadStream()).toArray().then((c) => Buffer.concat(c).toString());
  expect(text).toContain("# ClinicFlow: research dossier");
  expect(text).toContain("UNCALIBRATED");
  const comparison = text.split("## Competitor comparison\n")[1]?.split("\n## ")[0] ?? "";
  expect(comparison).toContain("| Vendor | Online booking | Claim IDs | Source | Price |");
  for (const vendor of CLINICFLOW_VENDORS) {
    const row = comparison.split("\n").find((line) => line.startsWith(`| ${vendor.name} |`));
    expect(row).toContain("UNVERIFIED");
    expect(row).toContain(vendor.claimId);
    expect(row).toContain(vendor.url);
    expect(row).toContain(VENDOR_RETRIEVED);
    expect(row).toMatch(/\| Unknown \|$/);
  }
  const [js] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "JSON" }).click()]);
  const json = JSON.parse(await (await js.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()));
  expect(json.evaluation.decision.model_prose_used).toBe(false);
  expect(json.evaluation.decision.success_probability).toBeNull();
  expect(json.competitors).toHaveLength(CLINICFLOW_VENDORS.length);
  for (const vendor of CLINICFLOW_VENDORS) {
    expect(json.competitors).toContainEqual(expect.objectContaining({
      id: vendor.id,
      name: vendor.name,
      claim_ids: [vendor.claimId],
      pricing: "Unknown",
    }));
    const claim = json.claims.find((candidate: Claim) => candidate.id === vendor.claimId);
    expect(claim).toMatchObject({ state: "UNVERIFIED", evidence_ids: [], material: false, critical: false });
    const source = json.sources.find((candidate: Source) => claim.source_ids.includes(candidate.id) && candidate.url === vendor.url);
    expect(source).toMatchObject({ publisher: vendor.name, retrieved_at: expect.stringMatching(VENDOR_RETRIEVED) });
  }
  await page.getByLabel("Your decision").selectOption("BUILD");
  await page.getByLabel("Rationale").fill("Founder conviction");
  await page.getByRole("button", { name: "Record judgment" }).click();
  await expect(page.getByText(/Not an AI-validated conclusion. System recommendation remains/)).toBeVisible();
});

test("ideas: create a venture locally and see hypotheses, not conclusions", async ({ page }) => {
  await page.goto("/ideas/");
  await page.getByRole("button", { name: "Create venture" }).click();
  await expect(page.getByText("Name needs at least 2 characters")).toBeVisible();
  await page.getByLabel("Venture name").fill("Ferry Freight");
  await page.getByLabel("Plain-language idea").fill("Booking and tracking for river-ferry cargo between district towns.");
  await page.getByLabel("Bangladesh").check();
  await page.getByRole("button", { name: "Create venture" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ferry Freight" })).toBeVisible();
  await expect(page.getByText("Initial hypotheses, not conclusions")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Ideas are hypotheses");
});

test("keyboard: skip link and navigation work without a mouse", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});
