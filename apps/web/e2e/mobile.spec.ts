import { expect, test } from "@playwright/test";

test("mobile: navigation drawer and no horizontal page scroll", async ({ page }) => {
  await page.goto("/research/?venture=shonar-budget");
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sw).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog", { name: "Navigation" }).getByRole("link", { name: "Decision Room" }).click();
  await expect(page).toHaveURL(/\/decision\/\?venture=shonar-budget/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The recommendation and its reasons");
  await expect(page.getByText("Recommendation for Shonar Budget")).toBeVisible();
});
