"use client";
import { ArrowRight, Database, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEvaluation, useVenture, useVentureList } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate } from "@/lib/format";
import { WORKSPACES } from "../shell";
import { ClaimStatus, LabelTag } from "../ui";
import { DecisionBadge } from "./decision-parts";
import { useMounted } from "../page";

const HOW_IT_WORKS = [
  ["Claims are checked against saved sources", "A factual claim counts as verified only when its exact wording is found in a stored copy of the source. Anything else is marked as a hypothesis, unverified, contradicted or missing."],
  ["Reviews are audited", "Reviewers must cite evidence from the venture's record. Citations to anything else are rejected, and agreement is calculated from the verdicts that remain."],
  ["Currency and PPP are kept apart", "Prices convert at a dated exchange rate. Purchasing power parity is shown for comparison and is not used to convert prices."],
  ["Forecasts keep their history", "Each forecast version stores a hash of the one before it, so earlier versions cannot be changed. Probabilities are marked uncalibrated."],
];

export function Landing() {
  const mounted = useMounted();
  const list = useVentureList();
  const featured = list.data?.find((v) => v.id === "clinicflow") ?? list.data?.[0];
  const v = useVenture(featured?.id ?? null);
  const ev = useEvaluation(featured?.id ?? null);
  const wdi = v.data?.sources.find((s) => s.kind === "OFFICIAL_API");
  const counts = (v.data?.claims ?? []).reduce<Record<string, number>>((a, c) => ((a[c.state] = (a[c.state] ?? 0) + 1), a), {});
  const q = mounted && featured ? `?venture=${featured.id}` : "";
  return (
    <div className="space-y-16">
      <section className="grid gap-10 pt-4 lg:grid-cols-[1.25fr_1fr] lg:items-end">
        <div>
          <p className="eyebrow mb-4">{APP_MODE === "demo" ? "Public demo" : "Local workspace"}</p>
          <h1 className="font-display text-[2.6rem] leading-[1.02] font-semibold tracking-tight text-ink md:text-[4.2rem]">
            Evaluate venture ideas against <em className="text-amber not-italic">sourced evidence.</em>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-2">
            Venture Decision OS keeps sourced facts apart from assumptions, records where reviewers disagree, models unit economics for the United States and Bangladesh, and stores forecasts so they can be scored later.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={`/research/${q}`} className="btn btn-primary px-5! py-2.5!">Open the sample dossier <ArrowRight size={16} aria-hidden /></Link>
            <Link href="/ideas/" className="btn px-5! py-2.5!">Start a new venture</Link>
          </div>
        </div>
        <div className="card relative overflow-hidden p-6">
          <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-amber/10 blur-3xl" />
          <div className="flex items-center justify-between gap-3">
            <p className="eyebrow">Sample venture</p>
            {mounted && featured ? <LabelTag label={featured.label} /> : null}
          </div>
          <h2 className="mt-2 font-display text-2xl font-semibold">{mounted ? featured?.name ?? "Loading" : "Loading"}</h2>
          <p className="mt-1 min-h-10 text-sm text-ink-2">{mounted ? featured?.idea : null}</p>
          <div className="mt-5 flex min-h-[1.8rem] flex-wrap gap-1.5">{(mounted ? Object.entries(counts) : []).map(([s, n]) => <span key={s} className="inline-flex items-center gap-1"><ClaimStatus state={s} /><span className="font-mono text-xs text-muted">{n}</span></span>)}</div>
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
            <div>
              <p className="eyebrow">Recommendation</p>
              <div className="mt-1">{mounted && ev.data ? <DecisionBadge d={ev.data.decision.recommendation} /> : <span className="text-sm text-muted">computing</span>}</div>
            </div>
            <Link href={`/decision/${q}`} className="btn">See reasons <ArrowRight size={14} aria-hidden /></Link>
          </div>
          {/* Space is reserved so the card does not grow when the snapshot line arrives. */}
          <p className="mt-4 flex min-h-8 items-start gap-2 text-xs text-muted">{mounted && wdi ? <><Database size={13} aria-hidden className="mt-0.5 text-mineral" />
              Indicators from {wdi.publisher}, retrieved {fmtDate(wdi.retrieved_at)}.</> : null}</p>
        </div>
      </section>

      <section aria-labelledby="ws-title">
        <div className="mb-6 flex items-end justify-between gap-4"><h2 id="ws-title" className="font-display text-2xl font-semibold">Workspaces</h2><span className="text-sm text-muted">{mounted ? list.data?.length ?? 0 : 0} ventures</span></div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACES.map((w) => {
            const Icon = w.icon;
            return (
              <li key={w.href}>
                <Link href={`${w.href}/${q}`} className="card group flex h-full flex-col gap-3 p-5 transition-colors hover:border-amber/60">
                  <Icon size={20} aria-hidden className="text-amber" />
                  <h3 className="font-semibold text-ink">{w.label}</h3>
                  <p className="text-sm text-muted">{w.blurb}</p>
                  <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-amber opacity-80 group-hover:opacity-100">Open <ArrowRight size={12} aria-hidden /></span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="how-title">
        <h2 id="how-title" className="mb-6 font-display text-2xl font-semibold">How it works</h2>
        <div className="grid gap-4 md:grid-cols-2">
        {HOW_IT_WORKS.map(([t, d]) => (
          <div key={t} className="flex gap-4 rounded-2xl border border-line p-5">
            <ShieldCheck size={20} aria-hidden className="mt-0.5 shrink-0 text-mineral" />
            <div><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm leading-relaxed text-ink-2">{d}</p></div>
          </div>
        ))}
        </div>
      </section>
    </div>
  );
}
