import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem("e2e-init")) { localStorage.clear(); sessionStorage.setItem("e2e-init", "1"); } }); });

const stat = (page: import("@playwright/test").Page, label: string) => page.locator("p.eyebrow", { hasText: label }).locator("xpath=following-sibling::p[1]");

test("research budget planner: best feasible set, reasons, append-only history", async ({ page }) => {
  await page.goto("/validation/?venture=clinicflow");
  await page.getByRole("link", { name: "Plan research budget across ventures" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Where should the next research hours go?");
  await expect(page.getByRole("link", { name: "Validation & Forecasts" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("9 priced", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Set a cost and an effort limit to see the plan")).toBeVisible();

  await page.getByRole("button", { name: "Fill illustrative numbers" }).click();
  await expect(page.getByText("Illustrative costs, hours and scores: not estimates of real research costs.")).toBeVisible();
  // Hand-checked against the brute-force oracle: ab-c06 + ab-c07 + cf-c04 + sb-c07.
  await expect(stat(page, "Total value score")).toHaveText("285.00");
  await expect(stat(page, "Cost used")).toHaveText("$1,500.00");
  await expect(stat(page, "Effort used")).toHaveText("49.00 h");
  await expect(stat(page, "Key assumptions covered")).toHaveText("4 of 9");
  const selected = page.getByRole("table", { name: /Tests that fit both limits/ });
  await expect(selected.locator("tbody tr")).toHaveCount(4);
  for (const id of ["ab-c06", "ab-c07", "cf-c04", "sb-c07"]) await expect(selected.locator("tbody tr", { hasText: id })).toHaveCount(1);
  await expect(page.getByText("adding it to the selection would need 800.00 USD more budget and 19.00 more hours")).toBeVisible();
  await expect(page.getByText(/Every combination of the 9 eligible tests was checked \(512 combinations/)).toBeVisible();

  // An alternative test for an assumption already selected is a duplicate, never a second count.
  await page.getByRole("button", { name: "Add alternative test for ab-c07" }).click();
  await page.getByLabel("Cost for ab-c07-alt2").fill("1");
  await page.getByLabel("Hours for ab-c07-alt2").fill("1");
  await page.getByLabel("Score for ab-c07-alt2").fill("10");
  await expect(page.getByText("assumption already covered by selected test ab-c07")).toBeVisible();
  await expect(stat(page, "Total value score")).toHaveText("285.00");

  // Invalid input is refused, not guessed.
  await page.getByLabel("Cost limit").fill("12.345");
  await expect(page.getByText("The plan cannot be computed")).toBeVisible();
  await page.getByLabel("Cost limit").fill("1500");

  await page.getByLabel("Plan name (optional)").fill("Q1 discovery");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText(/Saved "Q1 discovery"/)).toBeVisible();
  await page.getByLabel("Cost limit").fill("3000");
  await page.getByLabel("Effort limit (hours)").fill("100");
  await expect(stat(page, "Total value score")).not.toHaveText("285.00");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText(/Saved "USD 3000.00 \/ 100.00 h"/)).toBeVisible();

  await page.reload();
  const history = page.getByRole("listitem").filter({ hasText: "Load into planner" });
  await expect(history).toHaveCount(2);
  await expect(history.nth(1)).toContainText("Q1 discovery");
  await expect(history.nth(1)).toContainText("$1,500.00 of $1,500.00");
  await history.nth(1).getByRole("button", { name: "Load into planner" }).click();
  await expect(stat(page, "Total value score")).toHaveText("285.00");

  // Removing a venture from the plan removes its tests and its key assumptions.
  await page.getByRole("checkbox", { name: "Shonar Budget" }).uncheck();
  await expect(stat(page, "Key assumptions covered")).toContainText("of 6");
});
