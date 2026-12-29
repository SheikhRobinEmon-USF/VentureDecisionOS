import { expect, test, type Page } from "@playwright/test";
import type { Venture } from "@vdos/domain";

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!sessionStorage.getItem("e2e-init")) { localStorage.clear(); sessionStorage.setItem("e2e-init", "1"); } }); });

async function newVenture(page: Page, name: string, idea: string, bd = false) {
  await page.getByRole("button", { name: "New venture" }).click();
  const d = page.getByRole("dialog", { name: "New venture" });
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByLabel("Idea in plain language").fill(idea);
  if (bd) await d.getByLabel("Bangladesh").check();
  await d.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
}

test("many ventures side by side: create, switch, isolate, search, rename, delete", async ({ page }) => {
  await page.goto("/research/?venture=clinicflow");
  const list = page.getByRole("list", { name: "Your ventures" });
  await expect(list.getByRole("listitem")).toHaveCount(3);

  await newVenture(page, "Ferry Freight", "Cargo booking for river ferries between district towns.", true);
  await newVenture(page, "Clinic Linen", "Linen subscription for small clinics in Dhaka.");
  await expect(list.getByRole("listitem")).toHaveCount(5);
  await expect(list.getByRole("listitem").first()).toContainText("Clinic Linen");
  await expect(page.getByRole("heading", { name: "Ventures (5)" })).toBeVisible();

  // Work on Clinic Linen only: add a hypothesis.
  await page.getByRole("tab", { name: "Add evidence" }).click();
  await page.getByLabel("Claim", { exact: true }).fill("Clinics outsource linen washing today");
  await page.getByLabel("Type").selectOption("HYPOTHESIS");
  await page.getByRole("button", { name: "Propose and verify" }).click();
  await expect(page.getByText("Saved as hypothesis")).toBeVisible();

  // Switching keeps the current workspace and shows the other venture's own data.
  await list.getByRole("link", { name: "Ferry Freight" }).click();
  await expect(page).toHaveURL(/\/research\/\?venture=v-local-/);
  await expect(page.getByRole("heading", { level: 2, name: "Ferry Freight", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Claims & evidence" }).click();
  await expect(page.getByText("Clinics outsource linen washing today")).toHaveCount(0);

  await page.goto("/simulator/");
  await list.getByRole("link", { name: "Clinic Linen" }).click();
  await expect(page).toHaveURL(/\/simulator\/\?venture=/);

  // Search, rename, delete.
  await page.getByLabel("Search ventures").fill("ferry");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Search ventures").fill("");
  await list.getByRole("button", { name: "Rename Ferry Freight" }).click();
  await page.getByLabel("New name for Ferry Freight").fill("River Freight");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(list.getByRole("link", { name: "River Freight" })).toBeVisible();
  await expect(list.getByRole("button", { name: "Delete ClinicFlow" })).toHaveCount(0);
  await list.getByRole("button", { name: "Delete River Freight" }).click();
  await list.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(4);

  // Everything persists across reload.
  await page.reload();
  await expect(list.getByRole("link", { name: "Clinic Linen" })).toBeVisible();
  await expect(list.getByRole("link", { name: "River Freight" })).toHaveCount(0);
});

test("the ClinicFlow comparison refresh keeps existing browser work", async ({ page }) => {
  await page.goto("/research/?venture=clinicflow");
  await newVenture(page, "Ferry Freight", "Cargo booking for river ferries between district towns.", true);
  await page.evaluate(() => {
    const key = "vdos.demo.state.v1";
    const saved = JSON.parse(localStorage.getItem(key)!) as { seed_sha: string; ventures: Venture[] };
    saved.seed_sha = "1e482c29eb0fa21a517d2a1c6709da9a7126cdc9f3a1eb9fd6775fd48885f709";
    const clinicflow = saved.ventures.find((venture) => venture.id === "clinicflow")!;
    clinicflow.name = "My clinic concept";
    clinicflow.competitors = [];
    clinicflow.claims = clinicflow.claims.filter((claim) => claim.label !== "VENDOR_DOCUMENTED");
    clinicflow.sources = clinicflow.sources.filter((source) => source.label !== "VENDOR_DOCUMENTED");
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.goto("/research/?venture=clinicflow");
  await expect(page.getByRole("heading", { level: 2, name: "My clinic concept", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ferry Freight" })).toBeVisible();
  await page.getByRole("tab", { name: "Competitors" }).click();
  await expect(page.getByRole("rowheader", { name: /NexHealth/ })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /Weave/ })).toBeVisible();
});
