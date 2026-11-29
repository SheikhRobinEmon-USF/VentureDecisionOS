"use client";
import { ArrowRight, Database, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEvaluation, useVenture, useVentureList } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate } from "@/lib/format";
import { WORKSPACES } from "../shell";
import { ClaimStatus, LabelTag, Pill } from "../ui";
import { DecisionBadge } from "./decision-parts";
import { useMounted } from "../page";

const PRINCIPLES = [
  ["Evidence before prose", "Every factual claim is verified against an immutable snapshot, or labeled hypothesis, unverified, contradicted or missing."],
  ["Models critique, code decides", "Reviewers cite existing evidence IDs. Code audits citations, computes agreement and sets the decision gate."],
  ["Money in the right units", "Nominal FX converts cash. PPP is context only. Missing data stays missing, never zero."],
  ["Forecasts you cannot rewrite", "Event forecasts are hash-chained and append-only. Probabilities are labeled UNCALIBRATED."],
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
          <p className="eyebrow mb-4">Venture research workbench {APP_MODE === "demo" ? "(public demo)" : "(local)"}</p>
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="font-display text-[2.6rem] leading-[1.02] font-semibold tracking-tight text-ink md:text-[4.2rem]">
            Know what the evidence says, <em className="text-amber not-italic">and what it doesn&apos;t.</em>
          </motion.h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-2">
            Move from persuasive AI reports to auditable decisions. Venture Decision OS separates sourced facts from assumptions, lets independent reviewers disagree in the open, runs deterministic US and Bangladesh economics, and locks forecasts you can score later.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={`/research/${q}`} className="btn btn-primary px-5! py-2.5!">Open the sample dossier <ArrowRight size={16} aria-hidden /></Link>
            <Link href="/ideas/" className="btn px-5! py-2.5!">Start a new venture</Link>
          </div>
        </div>
        <div className="card relative overflow-hidden p-6">
          <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-amber/10 blur-3xl" />
          <div className="flex items-center justify-between gap-3">
            <p className="eyebrow">Featured venture</p>
            {mounted && featured ? <LabelTag label={featured.label} /> : null}
          </div>
          <h2 className="mt-2 font-display text-2xl font-semibold">{mounted ? featured?.name ?? "Loading" : "Loading"}</h2>
          <p className="mt-1 text-sm text-ink-2">{mounted ? featured?.idea : null}</p>
          <div className="mt-5 flex flex-wrap gap-1.5">{(mounted ? Object.entries(counts) : []).map(([s, n]) => <span key={s} className="inline-flex items-center gap-1"><ClaimStatus state={s} /><span className="font-mono text-xs text-muted">{n}</span></span>)}</div>
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
            <div>
              <p className="eyebrow">System recommendation</p>
              <div className="mt-1">{mounted && ev.data ? <DecisionBadge d={ev.data.decision.recommendation} /> : <span className="text-sm text-muted">computing</span>}</div>
            </div>
            <Link href={`/decision/${q}`} className="btn">Why <ArrowRight size={14} aria-hidden /></Link>
          </div>
          {mounted && wdi ? (
            <p className="mt-4 flex items-start gap-2 text-xs text-muted"><Database size={13} aria-hidden className="mt-0.5 text-mineral" />
              Official indicators: {wdi.publisher}, snapshot retrieved {fmtDate(wdi.retrieved_at)} (SHA-256 {wdi.text_sha256?.slice(0, 12)}).</p>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="ws-title">
        <div className="mb-6 flex items-end justify-between gap-4"><h2 id="ws-title" className="font-display text-2xl font-semibold">Seven workspaces, one evidence trail</h2><Pill tone="amber">{mounted ? list.data?.length ?? 0 : 0} ventures loaded</Pill></div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACES.map((w, i) => {
            const Icon = w.icon;
            return (
              <li key={w.href}>
                <Link href={`${w.href}/${q}`} className="card group flex h-full flex-col gap-3 p-5 transition-colors hover:border-amber/60">
                  <div className="flex items-center justify-between"><Icon size={20} aria-hidden className="text-amber" /><span className="font-mono text-xs text-faint">{String(i + 1).padStart(2, "0")}</span></div>
                  <h3 className="font-semibold text-ink">{w.label}</h3>
                  <p className="text-sm text-muted">{w.blurb}</p>
                  <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-amber opacity-80 group-hover:opacity-100">Open <ArrowRight size={12} aria-hidden /></span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="grid gap-4 md:grid-cols-2" aria-label="Principles">
        {PRINCIPLES.map(([t, d]) => (
          <div key={t} className="flex gap-4 rounded-2xl border border-line p-5">
            <ShieldCheck size={20} aria-hidden className="mt-0.5 shrink-0 text-mineral" />
            <div><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm leading-relaxed text-ink-2">{d}</p></div>
          </div>
        ))}
      </section>
    </div>
  );
}
