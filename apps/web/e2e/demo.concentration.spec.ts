import { expect, test, type Page } from "@playwright/test";
import { axe } from "./helpers";

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem("e2e-init")) { localStorage.clear(); sessionStorage.setItem("e2e-init", "1"); } }); });

const stat = (page: Page, label: string) => page.locator("p.eyebrow", { hasText: label }).locator("xpath=following-sibling::p[1]");

async function enterMix(page: Page) {
  const mix: [string, string][] = [["Anchor clinic group", "400"], ["Second practice", "300"], ["Third practice", "200"], ["Everyone else", "100"]];
  for (const [i, [name, amount]] of mix.entries()) {
    await page.getByRole("button", { name: i === 3 ? "Add segment" : "Add customer" }).click();
    await page.getByLabel(`Name, row ${i + 1}`).fill(name);
    await page.getByLabel(`Monthly revenue, row ${i + 1}`).fill(amount);
  }
}

test("customer concentration: metrics, loss test, sensitivity and append-only history", async ({ page }) => {
  await page.goto("/simulator/?venture=clinicflow");
  await page.getByRole("link", { name: "Customer concentration" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Customer concentration");
  await expect(page.getByRole("link", { name: "Venture Simulator" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No revenue mix yet")).toBeVisible();

  await enterMix(page);
  // Worked by hand: shares 40/30/20/10, HHI 1600 + 900 + 400 + 100.
  await expect(stat(page, "Largest share")).toHaveText("40.0%");
  await expect(stat(page, "Top three")).toHaveText("90.0%");
  await expect(stat(page, "HHI")).toHaveText("3,000");
  await expect(page.getByText("2 of 4 entries make up half")).toBeVisible();
  await expect(page.getByText("Tick one or more entries")).toBeVisible();

  const sens = page.getByRole("table", { name: /Effect of losing each entry/ });
  await expect(sens.locator("tbody tr")).toHaveCount(4);
  await expect(sens.locator("tbody tr").first()).toContainText("Anchor clinic group");

  await page.getByLabel("Lose Anchor clinic group").check();
  await page.getByLabel("Loss starts in month").selectOption("6");
  await expect(page.getByText("Losing Anchor clinic group from month 6.")).toBeVisible();
  await expect(stat(page, "Revenue lost")).not.toHaveText("$0");
  await expect(page.getByRole("img", { name: /Month-end cash in USD/ })).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: "Save analysis" }).click();
  await expect(page.getByText('Saved "Base v1, largest share 40.0%". The scenario is unchanged.')).toBeVisible();
  await page.getByLabel("Lose Anchor clinic group").uncheck();
  await page.getByLabel("Label (optional)").fill("No loss");
  await page.getByRole("button", { name: "Save analysis" }).click();
  const saved = page.locator("li", { has: page.getByRole("button", { name: "Load" }) });
  await expect(saved).toHaveCount(2);
  await expect(saved.first()).toContainText("No loss");
  await expect(saved.nth(1)).toContainText("Base v1, largest share 40.0%");
  await expect(saved.nth(1)).toContainText("loss changes ending cash by");

  // Saved analyses survive a reload and can be loaded back; the scenario keeps a single version.
  await page.reload();
  await expect(saved).toHaveCount(2);
  await saved.nth(1).getByRole("button", { name: "Load" }).click();
  await expect(page.getByLabel("Lose Anchor clinic group")).toBeChecked();
  await expect(page.getByLabel("Loss starts in month")).toHaveValue("6");
  await page.goto("/simulator/?venture=clinicflow");
  await expect(page.getByLabel("Scenario version").locator("option", { hasText: "Base v2" })).toHaveCount(0);
});

test("customer concentration: invalid amounts are refused, example rows are labeled", async ({ page }) => {
  await page.goto("/simulator/concentration/?venture=shonar-budget");
  await page.getByRole("button", { name: "Add customer" }).click();
  await page.getByLabel("Name, row 1").fill("Partner");
  await page.getByLabel("Monthly revenue, row 1").fill("12.345");
  await expect(page.getByText("Partner: enter monthly revenue as a number with up to 2 decimals.")).toBeVisible();
  await page.getByRole("button", { name: "Fill example mix" }).click();
  await expect(page.getByLabel("Name, row 1")).toHaveValue("Largest account (example)");
  await expect(page.getByText("SIMULATED")).toBeVisible();
  await expect(stat(page, "Largest share")).toHaveText("38.0%");
  await expect(page.getByText(/Losing Largest account \(example\) from month 7/)).toBeVisible();
});
