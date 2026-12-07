"use client";

import { useEffect, useState } from "react";
import {
  assumptionBreakpoint, D, SENSITIVITY_DRIVERS, sortAssumptionBreakpoints,
  type AssumptionBreakpoint, type AssumptionDriver, type ScenarioInputs, type Venture,
} from "@vdos/domain";
import { fmtMoney, fmtPct } from "@/lib/format";
import { useDrawer } from "@/providers/app-providers";
import { Card, ClaimStatus } from "../ui";

const LABEL: Record<AssumptionDriver, string> = {
  price_per_customer_monthly: "Price per customer",
  variable_cost_per_customer_monthly: "Variable cost per customer",
  fixed_costs_monthly: "Fixed operating costs",
  monthly_churn_rate: "Monthly churn",
  cac_per_new_customer: "Customer acquisition cost",
  new_customers_per_month: "New customers per month",
};

function assumptionValue(driver: AssumptionDriver, value: string, currency: string) {
  if (driver === "monthly_churn_rate") return `${new D(value).times(100).toFixed()}%`;
  return driver === "new_customers_per_month" ? value : `${currency} ${value}`;
}

export function AssumptionBreakpoints({
  inputs, venture, onLink,
}: {
  inputs: ScenarioInputs;
  venture: Venture;
  onLink: (driver: AssumptionDriver, claimId: string) => void;
}) {
  const { open } = useDrawer();
  const key = JSON.stringify({ ...inputs, assumption_claim_ids: undefined });
  const [analysis, setAnalysis] = useState<{ key: string; rows: AssumptionBreakpoint[] | null }>();
  useEffect(() => {
    const numbers = JSON.parse(key) as ScenarioInputs;
    const rows: AssumptionBreakpoint[] = [];
    let timer: ReturnType<typeof setTimeout>;
    function next() {
      try {
        rows.push(assumptionBreakpoint(numbers, SENSITIVITY_DRIVERS[rows.length]));
      } catch {
        setAnalysis({ key, rows: null });
        return;
      }
      if (rows.length === SENSITIVITY_DRIVERS.length) {
        setAnalysis({ key, rows: sortAssumptionBreakpoints(rows) });
      } else {
        timer = setTimeout(next, 0);
      }
    }
    timer = setTimeout(next, 250);
    return () => clearTimeout(timer);
  }, [key]);
  const rows = analysis?.key === key ? analysis.rows : undefined;

  return (
    <Card title="Assumption Breakpoint Analysis">
      <p className="mb-3 text-sm text-muted">
        Change one assumption at a time. A scenario is viable here when month-end cash stays at or above zero throughout the projection.
        The smallest percentage change from your current inputs comes first.
      </p>
      {rows === undefined && <p role="status" className="text-sm text-muted">Calculating cash boundaries…</p>}
      {rows === null && <p role="status" className="text-sm text-muted">The cash boundaries could not be calculated for these inputs.</p>}
      {rows && (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Assumption breakpoints, scrollable">
          <table className="data-table">
            <caption>Adjacent inputs on either side of the cash boundary. Search increments are one cent for money and 0.0001 for customers and churn fraction.</caption>
            <thead><tr>{["Assumption", "Current", "Viable side", "Unviable side", "Distance", "Claim evidence"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => {
                const label = LABEL[row.driver];
                const format = (value: string) => assumptionValue(row.driver, value, inputs.currency);
                const claimId = inputs.assumption_claim_ids?.[row.driver] ?? "";
                const claim = venture.claims.find((c) => c.id === claimId);
                return (
                  <tr key={row.driver}>
                    <th scope="row" className="static! align-top">{label}</th>
                    <td>{format(row.baseline.value)}</td>
                    {row.viable && row.unviable ? [row.viable, row.unviable].map((point) => (
                      <td key={point.value} className="min-w-28">
                        {format(point.value)}
                        <p className="text-xs text-muted">{fmtMoney(point.minimum_cash, inputs.currency, 2)} cash in month {point.month}</p>
                      </td>
                    )) : (
                      <td colSpan={2} className="min-w-48 text-sm">
                        {row.status === "search_limit" ? "Search limit reached" : "No boundary in range"}
                        <p className="text-xs text-muted">{format(row.range.min)} to {format(row.range.max)}</p>
                      </td>
                    )}
                    <td>{row.relative_distance !== null ? fmtPct(row.relative_distance, 2) : "—"}</td>
                    <td className="min-w-48">
                      <select aria-label={`Claim for ${label}`} className="field w-44 text-xs!" value={claim?.id ?? ""} onChange={(event) => onLink(row.driver, event.target.value)}>
                        <option value="">No claim linked</option>
                        {venture.claims.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.text}</option>)}
                      </select>
                      {claim && (
                        <button className="mt-1 flex items-center gap-1 text-xs text-amber underline" type="button" aria-label={`Inspect ${label} claim`} onClick={() => open({ kind: "claim", id: claim.id, ventureId: venture.id })}>
                          {claim.id} <ClaimStatus state={claim.state} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
