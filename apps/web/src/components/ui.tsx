"use client";
import { Ban, BadgeCheck, Calculator, CircleDashed, CircleHelp, CircleX, Cpu, CloudOff, Database, FlaskConical, Info, Lock, Sparkles, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { fmtDate, human } from "@/lib/format";
import type { Source, Evidence } from "@vdos/domain";
import { useDrawer } from "@/providers/app-providers";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

const STATE_STYLE: Record<string, { cls: string; icon: ReactNode; label: string; hint: string }> = {
  VERIFIED: { cls: "bg-verified-soft text-verified", icon: <BadgeCheck size={13} aria-hidden />, label: "Verified", hint: "Quote, number, period and geography checked against an immutable snapshot" },
  ESTIMATED: { cls: "bg-[color-mix(in_oklch,var(--state-estimated)_20%,transparent)] text-[var(--state-estimated)]", icon: <Calculator size={13} aria-hidden />, label: "Derived estimate", hint: "Deterministic calculation from verified inputs" },
  HYPOTHESIS: { cls: "bg-hypothesis-soft text-hypothesis", icon: <Sparkles size={13} aria-hidden />, label: "Hypothesis", hint: "Untested proposition; not evidence" },
  UNVERIFIED: { cls: "bg-unverified-soft text-unverified", icon: <CircleHelp size={13} aria-hidden />, label: "Unverified", hint: "Source missing, inaccessible or inadequate" },
  CONTRADICTED: { cls: "bg-contradicted-soft text-contradicted", icon: <CircleX size={13} aria-hidden />, label: "Contradicted", hint: "Incompatible with verified evidence" },
  MISSING: { cls: "bg-missing-soft text-missing", icon: <CircleDashed size={13} aria-hidden />, label: "Missing", hint: "No source linked" },
};

export function ClaimStatus({ state, compact }: { state: string; compact?: boolean }) {
  const s = STATE_STYLE[state] ?? STATE_STYLE.MISSING;
  return (
    <span title={s.hint} className={cx("inline-flex shrink-0 self-start items-center gap-1 rounded-full px-2 py-0.5 text-[0.72rem] font-semibold whitespace-nowrap", s.cls)}>
      {s.icon}
      {compact ? null : s.label}
      {compact ? <span className="sr-only">{s.label}</span> : null}
    </span>
  );
}

const LABELS: Record<string, string> = {
  SEEDED_FICTIONAL: "Seeded fictional", SOURCED: "Sourced", SIMULATED: "Simulated", DERIVED: "Derived", MISSING: "Missing source", MOCK_ARCHETYPE: "Mock archetype",
  AUTHORED_SYNTHETIC: "Authored synthetic", RECORDED: "Recorded model run", FIXTURE_RUN: "Fixture run", NO_REVIEWERS: "No reviewers available", USER_ENTERED: "User entered", USER_ENTERED_LOCAL: "Local (this browser)", HYPOTHESIS: "Hypothesis", CANDIDATE: "Candidate", LINKED: "Claim-linked", PROPOSED: "Proposed",
};
export function LabelTag({ label, className }: { label: string; className?: string }) {
  const tone = label === "SOURCED" || label === "LINKED" ? "border-verified/40 text-verified" : label === "MISSING" ? "border-unverified/40 text-unverified" : label === "RECORDED" ? "border-mineral/50 text-mineral" : "border-line-strong text-muted";
  return <span className={cx("inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[0.65rem] tracking-wide uppercase", tone, className)}>{LABELS[label] ?? human(label)}</span>;
}

export function SourceChip({ source, evidence }: { source?: Source; evidence?: Evidence }) {
  const { open } = useDrawer();
  if (!source && !evidence) return null;
  const year = evidence?.period ?? (source?.retrieved_at ? source.retrieved_at.slice(0, 4) : "n.d.");
  const pub = source?.publisher ?? "World Bank, WDI";
  return (
    <button type="button" onClick={() => open(evidence ? { kind: "evidence", id: evidence.id } : { kind: "source", id: source!.id })} className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-bg-2 px-1.5 py-0.5 text-left text-[0.72rem] text-ink-2 hover:border-amber">
      <Database size={12} aria-hidden className="shrink-0 text-mineral" />
      <span className="truncate">{pub.split(",")[0]}</span>
      <span className="font-mono text-muted">{year}</span>
      <span className="sr-only">Open citation details</span>
    </button>
  );
}

export function DatasetVintageTag({ period, updated, retrieved }: { period?: string | null; updated?: string | null; retrieved?: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 font-mono text-[0.68rem] text-muted">
      <span>period <b className="text-ink-2">{period ?? "missing"}</b></span>
      {updated ? <span>updated {updated}</span> : null}
      {retrieved ? <span>retrieved {fmtDate(retrieved)}</span> : null}
    </span>
  );
}

export function ModelRunBadge({ kind, family, model }: { kind: string; family?: string; model?: string }) {
  const map: Record<string, { cls: string; icon: ReactNode; text: string }> = {
    RECORDED: { cls: "text-mineral border-mineral/50", icon: <Cpu size={12} aria-hidden />, text: "Recorded model run" },
    AUTHORED_SYNTHETIC: { cls: "text-hypothesis border-hypothesis/50", icon: <FlaskConical size={12} aria-hidden />, text: "Authored synthetic fixture, no model ran" },
    FIXTURE_RUN: { cls: "text-hypothesis border-hypothesis/50", icon: <FlaskConical size={12} aria-hidden />, text: "Fixture provider, no live model" },
    NO_REVIEWERS: { cls: "text-unverified border-unverified/50", icon: <CloudOff size={12} aria-hidden />, text: "Model unavailable" },
  };
  const m = map[kind] ?? map.NO_REVIEWERS;
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.7rem] font-medium", m.cls)}>
      {m.icon}{m.text}{family ? <span className="font-mono text-muted"> ({family})</span> : null}{model ? <span className="sr-only"> model {model}</span> : null}
    </span>
  );
}

export function SectionHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="max-w-3xl">
        {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
        <h1 className="font-display text-3xl leading-tight font-semibold tracking-tight text-ink md:text-[2.4rem]">{title}</h1>
        {children ? <div className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2" data-print-hide>{actions}</div> : null}
    </header>
  );
}

export function Card({ title, eyebrow, children, className, actions, id }: { title?: ReactNode; eyebrow?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode; id?: string }) {
  return (
    <section id={id} className={cx("card p-5", className)} aria-labelledby={id && title ? `${id}-title` : undefined}>
      {title || eyebrow || actions ? (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
            {title ? <h2 id={id ? `${id}-title` : undefined} className="font-display text-lg font-semibold text-ink">{title}</h2> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "amber" | "mineral" | "warn" | "bad" }) {
  const t = tone === "amber" ? "text-amber" : tone === "mineral" ? "text-mineral" : tone === "warn" ? "text-unverified" : tone === "bad" ? "text-contradicted" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-bg-2 p-3.5">
      <p className="eyebrow">{label}</p>
      <p className={cx("mt-1 font-mono text-xl font-semibold tabular-nums", t)}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "warn" | "bad" | "lock"; title: string; children?: ReactNode }) {
  const map = { info: ["border-mineral/40 bg-mineral-soft/40", <Info key="i" size={16} aria-hidden className="text-mineral" />], warn: ["border-unverified/40 bg-unverified-soft/40", <TriangleAlert key="w" size={16} aria-hidden className="text-unverified" />], bad: ["border-contradicted/50 bg-contradicted-soft/40", <Ban key="b" size={16} aria-hidden className="text-contradicted" />], lock: ["border-line-strong bg-surface-2", <Lock key="l" size={16} aria-hidden className="text-amber" />] } as const;
  const [cls, icon] = map[tone];
  return (
    <div role={tone === "bad" ? "alert" : "note"} className={cx("flex gap-3 rounded-xl border p-3.5 text-sm", cls)}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div><p className="font-semibold text-ink">{title}</p>{children ? <div className="mt-1 text-ink-2">{children}</div> : null}</div>
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 p-6 text-sm text-muted">
      <span className="h-2 w-2 animate-pulse rounded-full bg-amber" aria-hidden />
      {label}…
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <Notice tone="bad" title="Could not load this view">
      <p>{msg}</p>
      {retry ? <button type="button" className="btn mt-2" onClick={retry}>Retry</button> : null}
    </Notice>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong p-6 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1 text-sm text-muted">{children}</div> : null}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-semibold text-ink-2">{label}</label>
      {children}
      {hint ? <p className="text-[0.72rem] text-muted">{hint}</p> : null}
    </div>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "amber" | "good" | "bad" | "warn" }) {
  const t = { neutral: "bg-surface-3 text-ink-2", amber: "bg-amber-soft text-amber", good: "bg-verified-soft text-verified", bad: "bg-contradicted-soft text-contradicted", warn: "bg-unverified-soft text-unverified" }[tone];
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.72rem] font-semibold", t)}>{children}</span>;
}
