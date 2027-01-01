import { expect, test } from "@playwright/test";
import { axe, watch } from "./helpers";

const API = "http://127.0.0.1:8000";

test.describe.configure({ mode: "serial" });

test("local: health, capabilities and honest model availability", async ({ page }) => {
  const w = watch(page, "http://127.0.0.1:3000", [API]);
  await page.goto("/settings/");
  await expect(page.getByText("LOCAL", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Health:/)).toContainText("ok");
  await page.goto("/review/?venture=clinicflow");
  await expect(page.getByText("Only one model family available")).toBeVisible();
  await axe(page);
  expect(w.foreign).toEqual([]);
  expect(w.errors).toEqual([]);
});

test("local golden walkthrough: venture, evidence, research, review, economics, forecast, decision, export", async ({ page, request }) => {
  await page.goto("/ideas/");
  await page.getByLabel("Venture name").fill("E2E Venture");
  await page.getByLabel("Plain-language idea").fill("A workflow tool tested end to end in local mode.");
  await page.getByLabel("Bangladesh").check();
  await page.getByRole("button", { name: "Create venture" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Venture" })).toBeVisible();
  const vid = new URL(page.url()).searchParams.get("venture")!;

  // Evidence: a verified claim against the pinned snapshot, and a rejected paraphrase.
  await page.goto(`/research/?venture=${vid}`);
  await page.getByRole("tab", { name: "Add evidence" }).click();
  await page.getByLabel("Claim", { exact: true }).fill("Bangladesh internet use 2024");
  await page.getByLabel("Exact quotation from the snapshot").fill("Bangladesh (BGD) 2024: Individuals using the Internet (% of population) = 53.42171316");
  await page.getByLabel("Value").fill("53.4");
  await page.getByLabel("Unit").fill("% of population");
  await page.getByLabel("Period").fill("2024");
  await page.getByLabel("Geography").selectOption("BD");
  await page.getByRole("button", { name: "Propose and verify" }).click();
  await expect(page.getByText("Saved as verified")).toBeVisible();

  // Research run: a blocked URL is shown as blocked, nothing invented.
  await page.getByLabel(/Permitted source URLs/).fill("https://169.254.169.254/latest/meta-data");
  const runReq = page.waitForResponse((r) => r.url().includes("/research-runs") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Start research run" }).click();
  await runReq;
  await expect(page.getByText(/FORBIDDEN_HOST|IP_LITERAL/)).toBeVisible({ timeout: 30_000 });

  // Review without configured models: saved honestly as unavailable.
  await page.goto(`/review/?venture=${vid}`);
  await page.getByRole("button", { name: "Start new review round" }).click();
  await expect(page.getByText("Model unavailable")).toBeVisible();
  await expect(page.getByText("Limited independence").first()).toBeVisible();

  // Economics: save a scenario through the API engine, then simulate and save a version.
  const created = await request.post(`${API}/api/v1/ventures/${vid}/scenarios`, { data: { name: "Base", inputs: { currency: "BDT", months: 12, starting_customers: "0", new_customers_per_month: "50", monthly_churn_rate: "0.05", price_per_customer_monthly: "199", variable_cost_per_customer_monthly: "40", fixed_costs_monthly: "90000", cac_per_new_customer: "300", starting_cash: "1500000", fx: { usd_to_local: "121.920836605034", rate_date: "2025 annual average", source_id: "ev-wdi-PA.NUS.FCRF-BD" } } } });
  expect(created.status()).toBe(201);
  await page.goto(`/simulator/?venture=${vid}`);
  await page.getByLabel("Fixed operating costs / month exact value").fill("100000");
  await page.getByRole("button", { name: /Save as v2/ }).click();
  await expect(page.getByText("Saved Base v2. The previous version is unchanged.")).toBeVisible();

  // Forecast: define, lock, attempt to mutate (409), successor, outcome.
  await page.goto(`/validation/?venture=${vid}`);
  await page.getByLabel("Observation start").fill("2027-01-01");
  await page.getByLabel("Deadline").fill("2027-03-31");
  await page.getByRole("button", { name: "Define event" }).click();
  await page.getByText("Lock a successor version", { exact: true }).click();
  await page.getByLabel("Rationale").fill("first lock");
  await page.getByRole("button", { name: "Lock version 1" }).click();
  await expect(page.getByText(/Hash chain verified in your browser \(1 version\)/)).toBeVisible();
  await page.getByRole("button", { name: "Try to edit version 1" }).click();
  await expect(page.getByText("Rejected: locked versions are append-only")).toBeVisible();
  await page.getByRole("button", { name: "Lock version 2" }).click();
  await expect(page.getByText(/Hash chain verified in your browser \(2 versions\)/)).toBeVisible();
  await page.getByText("Record an outcome", { exact: true }).click();
  await page.getByRole("button", { name: "Record outcome" }).click();
  await expect(page.getByText("Outcome recorded", { exact: true }).first()).toBeVisible();

  // Decision and export.
  await page.goto(`/decision/?venture=${vid}`);
  await expect(page.getByText("Decision gates")).toBeVisible();
  const [md] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Markdown" }).click()]);
  const text = await (await md.createReadStream()).toArray().then((c) => Buffer.concat(c).toString());
  expect(text).toContain("# E2E Venture: research dossier");
  expect(text).toContain("Bangladesh internet use 2024");
});

test("local: several ventures are independent records in PostgreSQL", async ({ page, request }) => {
  await page.goto("/research/?venture=clinicflow");
  for (const [name, idea] of [["Local One", "First idea created from the sidebar in local mode."], ["Local Two", "Second idea created from the sidebar in local mode."]]) {
    await page.getByRole("button", { name: "New venture" }).click();
    const d = page.getByRole("dialog", { name: "New venture" });
    await d.getByLabel("Name", { exact: true }).fill(name);
    await d.getByLabel("Idea in plain language").fill(idea);
    await d.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  const all = await (await request.get(`${API}/api/v1/ventures`)).json();
  const names = all.map((v: { name: string }) => v.name);
  expect(names).toEqual(expect.arrayContaining(["Local One", "Local Two", "ClinicFlow"]));
  const two = all.find((v: { name: string }) => v.name === "Local Two");
  await page.getByRole("list", { name: "Your ventures" }).getByRole("button", { name: "Rename Local Two" }).click();
  await page.getByLabel("New name for Local Two").fill("Local Two Renamed");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect.poll(async () => (await (await request.get(`${API}/api/v1/ventures/${two.id}`)).json()).name).toBe("Local Two Renamed");
});

test("local: research budget plans are computed by the API and saved append-only", async ({ page, request }) => {
  const before = (await (await request.get(`${API}/api/v1/research-budget/plans`)).json()).length;
  await page.goto("/validation/budget/");
  await page.getByRole("button", { name: "Fill illustrative numbers" }).click();
  await expect(page.locator("p.eyebrow", { hasText: "Total value score" }).locator("xpath=following-sibling::p[1]")).toHaveText("285.00");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText(/Saved "USD 1500.00 \/ 50.00 h"/)).toBeVisible();
  const plans = await (await request.get(`${API}/api/v1/research-budget/plans`)).json();
  expect(plans.length).toBe(before + 1);
  expect(plans[0].result.selected.map((s: { id: string }) => s.id).sort()).toEqual(["ab-c06", "ab-c07", "cf-c04", "sb-c07"]);
  expect(plans[0].result.totals.cost).toBe("1500.00");
});

test("local: the API refuses to start a test before its prerequisites have confirmed evidence", async ({ page, request }) => {
  const plan = await (await request.get(`${API}/api/v1/ventures/clinicflow/validation-plan`)).json();
  const pilot = plan.items.find((i: { id: string }) => i.id === "cf-exp-1");
  test.skip(pilot.state !== "WAITING", "pilot already unlocked by an earlier test in this database");
  await page.goto("/validation/?venture=clinicflow");
  await expect(page.getByRole("table", { name: /listed after its prerequisites/ }).locator("tbody tr")).toHaveCount(plan.items.length);
  await page.getByLabel("Status for Concierge pilot offer test", { exact: true }).selectOption("RUNNING");
  await expect(page.getByText(/cannot start cf-exp-1: prerequisite evidence missing/)).toBeVisible();
  const after = await (await request.get(`${API}/api/v1/ventures/clinicflow`)).json();
  expect(after.experiments.find((e: { id: string }) => e.id === "cf-exp-1").status).toBe("PLANNED");
});

test("local: concentration analyses are computed by the API and saved append-only", async ({ page, request }) => {
  const url = `${API}/api/v1/ventures/clinicflow/concentration-analyses`;
  const before = (await (await request.get(url)).json()).length;
  await page.goto("/simulator/concentration/?venture=clinicflow");
  for (const [i, [name, amount]] of ([["Anchor clinic group", "400"], ["Second practice", "300"], ["Everyone else", "300"]] as const).entries()) {
    await page.getByRole("button", { name: "Add customer" }).click();
    await page.getByLabel(`Name, row ${i + 1}`).fill(name);
    await page.getByLabel(`Monthly revenue, row ${i + 1}`).fill(amount);
  }
  await page.getByLabel("Lose Anchor clinic group").check();
  await page.getByLabel("Loss starts in month").selectOption("4");
  const shown = await page.locator("p.eyebrow", { hasText: "Revenue lost" }).locator("xpath=following-sibling::p[1]").textContent();
  await page.getByRole("button", { name: "Save analysis" }).click();
  await expect(page.getByText(/Saved "Base v1, largest share 40.0%"/)).toBeVisible();
  const list = await (await request.get(url)).json();
  expect(list.length).toBe(before + 1);
  const saved = list[0].result;
  expect(saved.concentration.hhi).toBe("3400.00");
  expect(saved.loss.month).toBe(4);
  // The browser preview and the API agree to the dollar shown.
  expect(shown).toBe(`$${Math.round(Number(saved.loss.lost_revenue)).toLocaleString("en-US")}`);
});
