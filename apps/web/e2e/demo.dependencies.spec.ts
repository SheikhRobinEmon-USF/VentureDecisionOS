import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem("e2e-init")) { localStorage.clear(); sessionStorage.setItem("e2e-init", "1"); } }); });

test("validation dependency planner: order, refusal before evidence, cycle rejection, next activity", async ({ page }) => {
  await page.goto("/validation/?venture=clinicflow");
  const planner = page.locator("section", { has: page.getByRole("heading", { name: "Validation dependency planner" }) });
  const order = planner.getByRole("table", { name: /Execution order/ });
  await expect(order.locator("tbody tr")).toHaveCount(3);
  await expect(order.locator("tbody tr").nth(0)).toContainText("cf-exp-0");
  await expect(order.locator("tbody tr").nth(1)).toContainText("cf-exp-2");
  await expect(order.locator("tbody tr").nth(2)).toContainText("waiting for cf-exp-0, cf-exp-2");
  await expect(planner.getByText("Front-desk time study").first()).toBeVisible();
  await expect(planner.getByRole("img", { name: /cf-exp-0 before cf-exp-1; cf-exp-2 before cf-exp-1/ })).toBeVisible();

  // The paid pilot cannot start before its upstream tests have confirmed evidence.
  await page.getByLabel("Status for Concierge pilot offer test", { exact: true }).selectOption("RUNNING");
  await expect(page.getByText(/cannot start cf-exp-1: prerequisite evidence missing \(cf-exp-0 is PLANNED, cf-exp-2 is PLANNED\)/)).toBeVisible();
  await expect(page.getByLabel("Status for Concierge pilot offer test", { exact: true })).toHaveValue("PLANNED");

  // A link back from an upstream test would close a loop: refused, nothing saved.
  const first = order.locator("tbody tr").nth(0);
  await first.getByText("Edit prerequisites").click();
  await first.getByRole("checkbox", { name: /cf-exp-1/ }).check();
  await first.getByRole("button", { name: "Save prerequisites" }).click();
  await expect(first.getByRole("alert")).toHaveText("Not saved: circular dependency: cf-exp-0 -> cf-exp-1 -> cf-exp-0");
  await expect(first).toContainText("none");

  // Confirmed evidence on both upstream tests makes the pilot the next eligible activity.
  for (const title of ["Front-desk time study", "Practice-suite integration check"]) {
    await page.getByLabel(`Status for ${title}`, { exact: true }).selectOption("RUNNING");
    await page.getByLabel(`Status for ${title}`, { exact: true }).selectOption("SUCCEEDED");
    await page.getByLabel(`Outcome status for ${title}`).selectOption("CONFIRMED");
  }
  await expect(order.locator("tbody tr").nth(2)).toContainText("all prerequisites satisfied");
  await expect(planner.locator("p.eyebrow", { hasText: "Next eligible activity" }).locator("xpath=following-sibling::p[1]")).toContainText("Concierge pilot offer test");
  await page.getByLabel("Status for Concierge pilot offer test", { exact: true }).selectOption("RUNNING");
  await expect(page.getByLabel("Status for Concierge pilot offer test", { exact: true })).toHaveValue("RUNNING");
  await expect(planner.getByText("3 of 3")).toBeVisible();

  // Decisions and forecasts are untouched: the forecast card still shows one locked version.
  await expect(page.getByText("Paid pilot acceptance")).toBeVisible();
  await page.getByRole("link", { name: "Decision Room" }).click();
  await expect(page.getByText("Prerequisites satisfied; chosen by the validation dependency planner.")).toBeVisible();
});
