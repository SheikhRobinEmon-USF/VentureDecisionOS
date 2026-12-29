"use client";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Play, Plus, Square } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import type { Claim, Venture } from "@vdos/domain";
import { useEvidence, useVentureMutation } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import type { ResearchRun } from "@/lib/gateway";
import { useDrawer } from "@/providers/app-providers";
import { WithVenture } from "../page";
import { ClaimMixDonut, ClaimTreemap } from "../viz";
import { Card, ClaimStatus, EmptyState, Field, LabelTag, Notice, SectionHeader, SourceChip, Stat, cx } from "../ui";

import { EvidenceExpiration } from "./evidence-expiration";

const STATES = ["ALL", "VERIFIED", "ESTIMATED", "HYPOTHESIS", "UNVERIFIED", "CONTRADICTED", "MISSING"];

export function TabBar({ tabs }: { tabs: [string, string][] }) {
  return (
    <TabList aria-label="Sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-line" data-print-hide>
      {tabs.map(([id, label]) => (
        <Tab key={id} id={id} className={({ isSelected, isFocusVisible }) => cx("cursor-pointer border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap outline-none", isSelected ? "border-amber text-ink" : "border-transparent text-muted hover:text-ink-2", isFocusVisible && "ring-2 ring-[var(--focus)]")}>{label}</Tab>
      ))}
    </TabList>
  );
}

function ClaimsTable({ v }: { v: Venture }) {
  const [filter, setFilter] = useState("ALL");
  const { open } = useDrawer();
  const evidence = useEvidence();
  const rows = v.claims.filter((c) => filter === "ALL" || c.state === filter);
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by verification state">
        {STATES.map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)} className={cx("rounded-full border px-2.5 py-1 text-xs font-semibold", filter === s ? "border-amber bg-amber-soft text-amber" : "border-line text-muted hover:text-ink")}>
            {s === "ALL" ? `All (${v.claims.length})` : `${s.toLowerCase()} (${v.claims.filter((c) => c.state === s).length})`}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="data-table">
          <caption>Every factual or numerical claim with its verification state. Only verified or estimated claims count as supporting evidence.</caption>
          <thead><tr><th scope="col">State</th><th scope="col">Claim</th><th scope="col">Scope</th><th scope="col">Citation</th><th scope="col">Weight</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td><ClaimStatus state={c.state} /></td>
                <td className="min-w-[18rem]">
                  <p className="text-ink">{c.text}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[0.68rem] text-muted">{c.id} <LabelTag label={c.label ?? c.kind} /></p>
                  {c.state !== "VERIFIED" && c.state !== "ESTIMATED" && c.verification_reasons?.[0] ? <p className="mt-1 text-xs text-unverified">{c.verification_reasons[c.verification_reasons.length - 1]}</p> : null}
                </td>
                <td className="font-mono text-xs whitespace-nowrap">{c.geography ?? "n/a"}<br />{c.period ?? ""}</td>
                <td>
                  <div className="flex flex-col gap-1">
                    {c.evidence_ids.map((id) => <SourceChip key={id} evidence={evidence.data?.find((e) => e.id === id)} source={v.sources.find((s) => c.source_ids.includes(s.id))} />)}
                    {!c.evidence_ids.length ? <span className="text-xs text-muted">{c.source_ids.length ? "source not collected" : "none"}</span> : null}
                  </div>
                </td>
                <td className="text-xs whitespace-nowrap">{c.material ? <span className="font-semibold text-ink">material {String(c.weight)}</span> : <span className="text-muted">context</span>}{c.critical ? <><br /><span className="text-contradicted">critical</span></> : null}</td>
                <td><button type="button" className="btn px-2! py-1! text-xs!" onClick={() => open({ kind: "claim", id: c.id, ventureId: v.id })}>Inspect<span className="sr-only"> claim {c.id}</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProposeClaim({ v }: { v: Venture }) {
  const snapshots = useMemo(() => [...new Set(v.sources.map((s) => s.snapshot_id).filter(Boolean) as string[])], [v.sources]);
  const [result, setResult] = useState<Claim | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const m = useVentureMutation(v.id, (p: Parameters<ReturnType<typeof getGateway>["proposeClaim"]>[1]) => getGateway().proposeClaim(v.id, p));
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = String(f.get("text")).trim();
    if (text.length < 5) { setErr("Describe the claim in at least 5 characters."); return; }
    setErr(null);
    const kind = String(f.get("kind"));
    try {
      const c = await m.mutateAsync({ text, kind, quote: String(f.get("quote") || "") || undefined, snapshot_id: kind === "HYPOTHESIS" ? undefined : String(f.get("snapshot") || "") || undefined, metric_value: String(f.get("metric_value") || "") || undefined, metric_unit: String(f.get("metric_unit") || "") || undefined, period: String(f.get("period") || "") || undefined, geography: (String(f.get("geography") || "") || undefined) as "US" | "BD" | undefined, material: f.get("material") === "on", critical: f.get("critical") === "on", weight: 1 });
      setResult(c);
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };
  return (
    <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" aria-label="Propose a claim">
      <div className="md:col-span-2"><Field label="Claim" htmlFor="pc-text"><input id="pc-text" name="text" className="field" placeholder="e.g. Bangladesh's 2025 average official exchange rate was about 121.92 BDT per USD" /></Field></div>
      <Field label="Type" htmlFor="pc-kind"><select id="pc-kind" name="kind" className="field" defaultValue="OFFICIAL_STATISTIC"><option value="OFFICIAL_STATISTIC">Official statistic</option><option value="DOCUMENTED_FACT">Documented fact</option><option value="HYPOTHESIS">Hypothesis</option></select></Field>
      <Field label="Snapshot to verify against" htmlFor="pc-snap"><select id="pc-snap" name="snapshot" className="field">{snapshots.map((s) => <option key={s} value={s}>{s}</option>)}<option value="">No snapshot</option></select></Field>
      <div className="md:col-span-2"><Field label="Exact quotation from the snapshot" htmlFor="pc-quote" hint="Code checks that this passage exists in the immutable snapshot. Paraphrases fail."><textarea id="pc-quote" name="quote" rows={2} className="field font-mono text-xs!" /></Field></div>
      <div className="grid grid-cols-2 gap-3 md:col-span-2 md:grid-cols-4">
        <Field label="Value" htmlFor="pc-val"><input id="pc-val" name="metric_value" className="field" inputMode="decimal" /></Field>
        <Field label="Unit" htmlFor="pc-unit"><input id="pc-unit" name="metric_unit" className="field" /></Field>
        <Field label="Period" htmlFor="pc-period"><input id="pc-period" name="period" className="field" placeholder="2025" /></Field>
        <Field label="Geography" htmlFor="pc-geo"><select id="pc-geo" name="geography" className="field"><option value="">n/a</option><option>US</option><option>BD</option></select></Field>
      </div>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="material" defaultChecked className="h-4 w-4 accent-[var(--amber)]" />Material</label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="critical" className="h-4 w-4 accent-[var(--amber)]" />Critical</label>
        <button className="btn btn-primary" type="submit" disabled={m.isPending}><Plus size={15} aria-hidden />Propose and verify</button>
      </div>
      {err ? <div className="md:col-span-2"><Notice tone="bad" title="Not saved">{err}</Notice></div> : null}
      {result ? (
        <div className="md:col-span-2"><Notice tone={result.state === "VERIFIED" ? "info" : "warn"} title={`Saved as ${result.state.toLowerCase()}`}><ul className="list-disc pl-4">{(result.verification_reasons ?? []).map((r) => <li key={r}>{r}</li>)}</ul></Notice></div>
      ) : null}
    </form>
  );
}

function RunResearch({ v }: { v: Venture }) {
  const [runId, setRunId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [urls, setUrls] = useState("");
  const run = useQuery({ queryKey: ["run", runId], queryFn: () => getGateway().researchRun(runId!), enabled: Boolean(runId), refetchInterval: (q) => (q.state.data && ["QUEUED", "RUNNING"].includes(q.state.data.status) ? 1200 : false) });
  if (APP_MODE === "demo") return <Notice tone="lock" title="Live research runs only in the local app">The demo shows recorded research, including World Bank snapshots and curated vendor page references. No live search or fetching happens here.</Notice>;
  const start = async () => {
    setErr(null);
    try {
      const r = await getGateway().startResearch({ venture_id: v.id, countries: v.countries, urls: urls.split("\n").map((u) => u.trim()).filter(Boolean), use_worldbank: true, extract_with_model: true });
      setRunId(r.id);
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };
  const data: ResearchRun | undefined = run.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Runs the World Bank adapter for {v.countries.join(" and ")} and ingests any permitted HTTPS URLs on the allowlist. There is no open-web search. Blocked or failed sources are shown, never replaced with invented evidence.</p>
      <Field label="Permitted source URLs (one per line, optional)" htmlFor="rr-urls" hint="Must be HTTPS on ALLOWED_SOURCE_DOMAINS. Private, loopback and metadata addresses are rejected."><textarea id="rr-urls" className="field font-mono text-xs!" rows={3} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://data.worldbank.org/indicator/IT.NET.USER.ZS?locations=BD" /></Field>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" onClick={start} disabled={Boolean(data && ["QUEUED", "RUNNING"].includes(data.status))}><Play size={15} aria-hidden />Start research run</button>
        {data && ["QUEUED", "RUNNING"].includes(data.status) ? <button type="button" className="btn" onClick={() => getGateway().cancelResearch(data.id).then(() => run.refetch())}><Square size={14} aria-hidden />Cancel</button> : null}
      </div>
      {err ? <Notice tone="bad" title="Could not start">{err}</Notice> : null}
      {data ? <RunTimeline run={data} /> : null}
    </div>
  );
}

function RunTimeline({ run }: { run: { id: string; status: string; steps: { name: string; status: string; detail?: string; at: string }[]; note?: string } }) {
  return (
    <div className="rounded-xl border border-line p-4" aria-live="polite">
      <div className="mb-3 flex items-center justify-between"><p className="font-mono text-xs text-muted">{run.id}</p><span className="font-mono text-xs font-semibold">{run.status}</span></div>
      <ol className="space-y-2">
        {run.steps.map((s, i) => (
          <li key={`${s.name}-${i}`} className="grid grid-cols-[6.5rem_1fr] gap-3 text-sm">
            <span className={cx("font-mono text-xs font-semibold", s.status === "DONE" ? "text-verified" : s.status === "BLOCKED" || s.status === "FAILED" ? "text-contradicted" : "text-unverified")}>{s.status}</span>
            <span><b className="text-ink">{s.name}</b>{s.detail ? <span className="text-ink-2"> {s.detail}</span> : null}</span>
          </li>
        ))}
      </ol>
      {run.note ? <p className="mt-3 text-xs text-muted">{run.note}</p> : null}
    </div>
  );
}

function Overview({ v }: { v: Venture }) {
  const by = (s: string) => v.claims.filter((c) => c.state === s).length;
  const material = v.claims.filter((c) => c.material);
  const supported = material.filter((c) => c.state === "VERIFIED" || c.state === "ESTIMATED");
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Claims" value={v.claims.length} />
        <Stat label="Verified" value={by("VERIFIED")} tone="mineral" />
        <Stat label="Hypotheses" value={by("HYPOTHESIS")} />
        <Stat label="Contradicted" value={by("CONTRADICTED")} tone={by("CONTRADICTED") ? "bad" : undefined} />
        <Stat label="Material supported" value={`${supported.length}/${material.length}`} tone="amber" sub="material claims verified or estimated" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <Card title="Verification mix" eyebrow="Donut"><ClaimMixDonut claims={v.claims} /></Card>
        <Card title="Where the weight sits" eyebrow="Treemap, area = materiality weight">
          <ClaimTreemap claims={v.claims} height={260} />
          <p className="mt-2 text-xs text-muted">Faded tiles are context claims (weight 1, not material). Hover a tile for the claim text; the Claims tab lists every claim.</p>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="What the evidence says" eyebrow="Verified or estimated">
          <ul className="space-y-2 text-sm">{v.claims.filter((c) => c.state === "VERIFIED" || c.state === "ESTIMATED").map((c) => <li key={c.id} className="flex gap-2"><ClaimStatus state={c.state} compact /><span>{c.text}</span></li>)}</ul>
        </Card>
        <Card title="What it does not say" eyebrow="Open, unverified or contradicted">
          <ul className="space-y-2 text-sm">{v.claims.filter((c) => !["VERIFIED", "ESTIMATED"].includes(c.state)).map((c) => <li key={c.id} className="flex gap-2"><ClaimStatus state={c.state} compact /><span>{c.text}{c.evidence_needed ? <span className="block text-xs text-muted">Needs: {c.evidence_needed}</span> : null}</span></li>)}</ul>
        </Card>
      </div>
      <Card title="Research runs" eyebrow="Lineage">
        {v.research_runs.length ? v.research_runs.map((r) => <RunTimeline key={r.id} run={{ ...r, steps: r.steps.map((s) => (typeof s === "string" ? { name: s, status: "DONE", at: r.finished_at } : s)) as { name: string; status: string; at: string }[] }} />) : <EmptyState title="No research runs yet" />}
      </Card>
    </div>
  );
}

function Sources({ v }: { v: Venture }) {
  const { open } = useDrawer();
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="data-table">
        <caption>Source registry for this venture. A missing or blocked source is listed as a gap, not as evidence.</caption>
        <thead><tr><th scope="col">Publisher</th><th scope="col">Status</th><th scope="col">Retrieved</th><th scope="col">License</th><th scope="col">Digest</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {v.sources.map((s) => (
            <tr key={s.id}>
              <td><p className="font-semibold">{s.publisher}</p><p className="text-xs text-muted">{s.title}</p></td>
              <td><span className={cx("font-mono text-xs font-semibold", s.status === "OK" ? "text-verified" : "text-unverified")}>{s.status}</span>{s.status_reason ? <p className="mt-1 max-w-xs text-xs text-muted">{s.status_reason}</p> : null}</td>
              <td className="font-mono text-xs">{fmtDate(s.retrieved_at)}</td>
              <td className="max-w-[14rem] text-xs text-ink-2">{s.license ?? "unknown"}</td>
              <td className="font-mono text-[0.68rem] text-muted">{s.text_sha256 ? s.text_sha256.slice(0, 16) : "none"}</td>
              <td><button type="button" className="btn px-2! py-1! text-xs!" onClick={() => open({ kind: "source", id: s.id, ventureId: v.id })}>Inspect</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Competitors({ v }: { v: Venture }) {
  const { open } = useDrawer();
  const vendors = v.competitors.filter((c) => c.label === "VENDOR_DOCUMENTED");
  if (vendors.length) {
    return (
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable competitor comparison">
        <table className="data-table">
          <caption>Online booking for US dental practices, as described in vendor documentation.</caption>
          <thead><tr><th scope="col">Vendor</th><th scope="col">Online booking</th><th scope="col">Price</th></tr></thead>
          <tbody>
            {vendors.map((c) => {
              const claim = v.claims.find((item) => c.claim_ids.includes(item.id));
              const source = v.sources.find((item) => claim?.source_ids.includes(item.id));
              const reviewed = source?.retrieved_at ?? claim?.retrieved_at;
              return (
                <tr key={c.id}>
                  <th scope="row" className="static! align-top">
                    <p className="mb-1 text-sm font-semibold normal-case tracking-normal text-ink">{c.name}</p>
                    <LabelTag label={c.label} />
                  </th>
                  <td className="min-w-[14rem]">
                    <ClaimStatus state={claim?.state ?? "MISSING"} />
                    {claim ? (
                      <>
                        <p className="mt-1 text-ink">{claim.text}</p>
                        {source ? (
                          <p className="my-1 text-xs text-muted">
                            Official vendor page · {source.publisher}{reviewed ? ` · Retrieved ${fmtDate(reviewed)}` : ""}
                          </p>
                        ) : null}
                        <button type="button" className="btn px-2! py-1! text-xs!" aria-label={`Inspect ${c.name} online booking evidence`} onClick={() => open({ kind: "claim", id: claim.id, ventureId: v.id })}>
                          Inspect citation
                        </button>
                      </>
                    ) : <p className="mt-1 text-sm text-muted">No booking claim recorded.</p>}
                  </td>
                  <td>{c.pricing}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Notice tone="info" title="Mock archetypes, not real companies">These examples illustrate possible competitors.</Notice>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="data-table">
          <caption>Competitive landscape archetypes</caption>
          <thead><tr><th scope="col">Archetype</th><th scope="col">Positioning</th><th scope="col">Strength</th><th scope="col">Weakness</th><th scope="col">Pricing</th></tr></thead>
          <tbody>{v.competitors.map((c) => <tr key={c.id}><td><p className="font-semibold">{c.name}</p><LabelTag label={c.label} /></td><td className="text-ink-2">{c.positioning}</td><td>{c.strengths}</td><td>{c.weaknesses}</td><td className="max-w-[14rem] text-xs text-muted">{c.pricing}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function Swot({ v }: { v: Venture }) {
  const { open } = useDrawer();
  const quad: [keyof Venture["swot"], string][] = [["strengths", "Strengths"], ["weaknesses", "Weaknesses"], ["opportunities", "Opportunities"], ["threats", "Threats"]];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {quad.map(([k, label]) => (
          <div key={k} className="rounded-xl border border-line bg-bg-2 p-4">
            <h3 className="eyebrow mb-3">{label}</h3>
            <ul className="space-y-3">
              {(v.swot[k] ?? []).map((s) => (
                <li key={s.text} className="text-sm">
                  <p className="text-ink">{s.text}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {s.claim_ids.length ? s.claim_ids.map((id) => { const c = v.claims.find((x) => x.id === id); return <button key={id} type="button" onClick={() => open({ kind: "claim", id, ventureId: v.id })} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 font-mono text-[0.68rem] hover:border-amber">{c ? <ClaimStatus state={c.state} compact /> : null}{id}</button>; }) : <LabelTag label="HYPOTHESIS" />}
                  </div>
                </li>
              ))}
              {!(v.swot[k] ?? []).length ? <li className="text-xs text-muted">Nothing recorded.</li> : null}
            </ul>
          </div>
        ))}
      </div>
      <Card title="Buyer segments" eyebrow="Hypotheses">
        <ul className="grid gap-2 md:grid-cols-2">{v.segments.map((s) => <li key={s.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"><span>{s.name}</span><span className="font-mono text-xs text-muted">{s.claim_ids.join(", ") || "no claims"}</span></li>)}</ul>
      </Card>
    </div>
  );
}

function MarketModel({ v }: { v: Venture }) {
  const m = v.market_model;
  return (
    <div className="space-y-4">
      <Notice tone={m.status === "ESTABLISHED" ? "info" : "warn"} title={m.status === "ESTABLISHED" ? "Bottom-up market model" : "No market size is asserted"}>{m.note}</Notice>
      <p className="font-mono text-sm text-ink">{m.formula}</p>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="data-table">
          <caption>Market-sizing inputs. Missing inputs block the calculation and are never zero-filled.</caption>
          <thead><tr><th scope="col">Input</th><th scope="col" className="num">Value</th><th scope="col">State</th><th scope="col">Claim</th></tr></thead>
          <tbody>{m.inputs.map((i) => <tr key={i.label}><td>{i.label}{i.note ? <p className="text-xs text-muted">{i.note}</p> : null}</td><td className="num">{i.value ?? <span className="text-unverified">missing</span>}</td><td><ClaimStatus state={i.state} /></td><td className="font-mono text-xs">{i.claim_id ?? "none"}</td></tr>)}</tbody>
        </table>
      </div>
      {m.adoption_scenarios.length ? <p className="text-sm text-ink-2">Adoption scenarios (assumptions): <span className="font-mono">{m.adoption_scenarios.join(", ")}</span></p> : null}
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function ResearchHeader() {
  return (
    <SectionHeader eyebrow="02 Research Dossier" title="What is known, and how we know it">
      Every claim shows its verification state and the sources and evidence behind it. Unverified means shown as unverified.
    </SectionHeader>
  );
}

export function ResearchWorkspace() {
  const initialTab = useSearchParams().get("tab") === "expiration" ? "expiration" : "overview";
  return (
    <WithVenture>
      {(v) => (
        <div>
          <section aria-labelledby="dossier-venture" className="mb-6 max-w-3xl">
            <h2 id="dossier-venture" className="font-display text-2xl font-semibold text-ink">{v.name}</h2>
            <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-2">{v.idea}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2"><LabelTag label={v.label} /><span className="text-xs text-muted">{v.fictional_note}</span></p>
          </section>
          <Tabs key={initialTab} defaultSelectedKey={initialTab}>
            <TabBar tabs={[["overview", "Overview"], ["claims", "Claims & evidence"], ["sources", "Sources"], ["expiration", "Evidence expiration"], ["competitors", "Competitors"], ["swot", "SWOT & segments"], ["market", "Market model"], ["add", "Add evidence"]]} />
            <TabPanel id="overview"><Overview v={v} /></TabPanel>
            <TabPanel id="claims"><Card><ClaimsTable v={v} /></Card></TabPanel>
            <TabPanel id="sources"><Card><Sources v={v} /></Card></TabPanel>
            <TabPanel id="expiration"><Card title="Evidence Expiration Monitor"><EvidenceExpiration venture={v} /></Card></TabPanel>
            <TabPanel id="competitors"><Card><Competitors v={v} /></Card></TabPanel>
            <TabPanel id="swot"><Swot v={v} /></TabPanel>
            <TabPanel id="market"><Card><MarketModel v={v} /></Card></TabPanel>
            <TabPanel id="add">
              <div className="grid gap-6 xl:grid-cols-2">
                <Card title="Propose a claim" eyebrow="Verified by code, not by assertion"><ProposeClaim v={v} /></Card>
                <Card title="Research run" eyebrow="Async job"><RunResearch v={v} /></Card>
              </div>
            </TabPanel>
          </Tabs>
        </div>
      )}
    </WithVenture>
  );
}
