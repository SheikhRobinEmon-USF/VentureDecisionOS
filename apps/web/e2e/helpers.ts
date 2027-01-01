import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const ROUTES = ["/", "/ideas/", "/ventures/", "/ventures/view/?venture=clinicflow", "/research/?venture=clinicflow", "/review/?venture=clinicflow", "/economics/?venture=auditbridge", "/simulator/?venture=shonar-budget", "/validation/?venture=clinicflow", "/validation/budget/", "/simulator/concentration/?venture=clinicflow", "/decision/?venture=auditbridge", "/settings/", "/methodology/", "/about/"];

export function watch(page: Page, allowedOrigin: string, extraAllowed: string[] = []) {
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message.slice(0, 40)}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${page.url()} :: ${m.text().slice(0, 50)}`); });
  page.on("request", (r) => { const u = new URL(r.url()); if (u.origin !== allowedOrigin && !extraAllowed.includes(u.origin) && !u.protocol.startsWith("data") && !u.protocol.startsWith("blob")) foreign.push(r.url()); });
  return { errors, foreign };
}

export async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}
