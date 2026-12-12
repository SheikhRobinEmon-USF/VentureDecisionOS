"use client";

import { useState } from "react";
import { type FreshnessStatus, type Venture } from "@vdos/domain";
import { useEvaluation } from "@/hooks/data";
import { human } from "@/lib/format";
import { useDrawer } from "@/providers/app-providers";
import { ClaimStatus, ErrorState, Loading, Pill } from "../ui";

const STATUS: Record<FreshnessStatus, { label: string; tone: "bad" | "warn" | "neutral" | "good" }> = {
  EXPIRED: { label: "Expired", tone: "bad" },
  DUE_SOON: { label: "Due soon", tone: "warn" },
  UNKNOWN: { label: "Unknown", tone: "neutral" },
  CURRENT: { label: "Current", tone: "good" },
};

export function EvidenceExpiration({ venture }: { venture: Venture }) {
  const { open } = useDrawer();
  const [filter, setFilter] = useState("review");
  const evaluation = useEvaluation(venture.id);
  if (evaluation.isError) return <ErrorState error={evaluation.error} retry={() => evaluation.refetch()} />;
  if (!evaluation.data) return <Loading label="Checking evidence deadlines" />;
  const report = evaluation.data.evidence_freshness;
  const claims = new Map(venture.claims.map((claim) => [claim.id, claim]));
  const scenarios = new Map(venture.scenarios.map((scenario) => [scenario.id, scenario]));
  const rows = report.rows.filter((row) => filter === "all" || (filter === "review" ? row.status !== "CURRENT" : row.status === filter));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Review deadlines use the date of the cited snapshot. Vendor pages are due after 90 days, official data after 365 days, and other evidence after 180 days.
        Due soon means within {report.warning_days} days. Records without a usable snapshot date are Unknown. Recheck the publisher and capture any replacement through Add evidence.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">Freshness status
          <select className="field w-auto" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="review">Needs review</option><option value="all">All tracked records</option>
            {Object.entries(STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p role="status" className="text-xs text-muted">{rows.length} of {report.rows.length} tracked records as of {report.as_of} UTC</p>
      </div>
      {rows.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Evidence expiration table">
          <table className="data-table">
            <thead><tr>{["Evidence", "Freshness", "Captured", "Review by", "Dependent claims and assumptions"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{rows.map((row) => {
              const status = STATUS[row.status];
              return (
                <tr key={row.evidence_id ?? row.claim_ids[0]}>
                  <td className="max-w-48 break-words">
                    {row.evidence_id && row.snapshot_id ? (
                      <button type="button" className="text-left text-amber underline" onClick={() => open({ kind: "evidence", id: row.evidence_id!, ventureId: venture.id })}>{row.evidence_id}</button>
                    ) : <span className="text-muted">{row.snapshot_id ?? "Capture unavailable"}</span>}
                  </td>
                  <td><Pill tone={status.tone}>{status.label}</Pill></td>
                  <td className="whitespace-nowrap">{row.captured_on ?? "Unknown"}</td>
                  <td className="whitespace-nowrap">{row.expires_on ?? "Unknown"}</td>
                  <td className="min-w-48">
                    <ul className="space-y-2">
                      {row.claim_ids.map((id) => {
                        const claim = claims.get(id);
                        return (
                          <li key={id}>
                            <button type="button" className="text-left text-amber underline" onClick={() => open({ kind: "claim", id, ventureId: venture.id })}>{id}</button>
                            {claim && <div className="mt-1 flex items-start gap-2"><ClaimStatus state={claim.state} compact />{claim.text}</div>}
                          </li>
                        );
                      })}
                    </ul>
                    {row.assumptions.length ? <ul className="mt-2 text-xs text-muted">
                      {row.assumptions.map((a, index) => {
                        const scenario = a.scenario_id ? scenarios.get(a.scenario_id) : null;
                        return <li key={index}>{scenario ? `${scenario.name} v${scenario.version} · ${human(a.label)}` : a.label}{row.status === "EXPIRED" ? " · Revalidation required" : ""}</li>;
                      })}
                    </ul> : null}
                    {row.status === "EXPIRED" && row.supports_decision ? <p className="mt-2 text-xs text-contradicted">Current decision requires revalidation.</p> : null}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <p className="text-sm text-muted">No evidence records match this filter.</p>}
    </div>
  );
}
