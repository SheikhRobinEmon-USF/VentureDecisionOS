import { defineConfig, devices } from "@playwright/test";

/**
 * Two targets:
 *  - demo:  the static export (out-demo) served like GitHub Pages, no backend.
 *  - local: the local-mode export (out-local) on :3000 against FastAPI on :8000 with a test database.
 * Build both first with `pnpm build:e2e`. Select with E2E_TARGETS=demo,local (default both).
 */
const targets = (process.env.E2E_TARGETS ?? "demo,local").split(",");
const root = "../..";
const servers = [];
if (targets.includes("demo")) servers.push({ command: `node ${root}/scripts/serve_static.mjs out-demo 4173`, url: "http://127.0.0.1:4173/", reuseExistingServer: true });
if (targets.includes("local")) {
  servers.push({ command: `node ${root}/scripts/serve_static.mjs out-local 3000`, url: "http://127.0.0.1:3000/", reuseExistingServer: true });
  servers.push({
    command: `uv run --project ${root}/apps/api python ${root}/scripts/e2e_api.py`,
    url: "http://127.0.0.1:8000/healthz",
    reuseExistingServer: true,
    timeout: 60_000,
  });
}

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  // PLAYWRIGHT_CHROMIUM_PATH lets CI or sandboxes reuse a preinstalled Chromium build.
  use: { trace: "off", screenshot: "only-on-failure", launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {} },
  projects: [
    ...(targets.includes("demo") ? [{ name: "demo", testMatch: /demo\..*spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4173" } }, { name: "demo-mobile", testMatch: /mobile\.spec\.ts/, use: { ...devices["Pixel 7"], baseURL: "http://127.0.0.1:4173" } }] : []),
    ...(targets.includes("local") ? [{ name: "local", testMatch: /local\..*spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:3000" } }] : []),
  ],
  webServer: servers,
});
