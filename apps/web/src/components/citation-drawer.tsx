"use client";
import { ExternalLink, Quote, X } from "lucide-react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import type { Claim, Evidence, Source } from "@vdos/domain";
import { useEvidence, useVenture, useVentureId } from "@/hooks/data";
import { fmtDate } from "@/lib/format";
import { useDrawer } from "@/providers/app-providers";
import { ClaimStatus, DatasetVintageTag, LabelTag, Notice } from "./ui";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 border-b border-line/60 py-2 text-sm">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 break-words text-ink-2">{v ?? <span className="text-muted">missing</span>}</dd>
    </div>
  );
}

function SourceBlock({ s }: { s: Source }) {
  return (
    <dl>
      {s.kind === "OFFICIAL_VENDOR_PAGE" ? <Row k="Context" v="Official vendor page" /> : null}
      <Row k="Publisher" v={s.publisher} />
      <Row k="Title" v={s.title} />
      {s.locator ? <Row k="Locator" v={s.locator} /> : null}
      <Row k="Status" v={<span className="font-mono">{s.status}</span>} />
      {s.status_reason ? <Row k="Why" v={s.status_reason} /> : null}
      <Row k="Link" v={s.url ? <a className="inline-flex items-center gap-1 text-amber underline" href={s.url} target="_blank" rel="noreferrer noopener">{s.url}<ExternalLink size={12} aria-hidden /></a> : "none"} />
      <Row k="License" v={s.license ?? "unknown"} />
      <Row k="Retrieved" v={fmtDate(s.retrieved_at)} />
      {s.snapshot_id ? <Row k="Snapshot" v={<span className="font-mono text-xs">{s.snapshot_id}</span>} /> : null}
      {s.text_sha256 ? <Row k="Text SHA-256" v={<span className="font-mono text-[0.68rem]">{s.text_sha256}</span>} /> : null}
      {s.transformation?.length ? <Row k="Transformation" v={<ol className="list-decimal space-y-1 pl-4">{s.transformation.map((t) => <li key={t}>{t}</li>)}</ol>} /> : null}
    </dl>
  );
}

function EvidenceBlock({ e, source }: { e: Evidence; source?: Source }) {
  return (
    <div className="space-y-4">
      <figure className="rounded-xl border border-line bg-bg-2 p-3">
        <Quote size={14} aria-hidden className="mb-1 text-amber" />
        <blockquote className="font-mono text-[0.8rem] leading-relaxed text-ink">{e.excerpt}</blockquote>
        {source?.kind !== "OFFICIAL_VENDOR_PAGE" ? <figcaption className="mt-2"><DatasetVintageTag period={e.period} updated={e.source_last_updated} /></figcaption> : null}
      </figure>
      <dl>
        <Row k="Evidence ID" v={<span className="font-mono text-xs">{e.id}</span>} />
        <Row k="Locator" v={<span className="font-mono text-xs">{e.locator}</span>} />
        {e.indicator_name ? <Row k="Definition" v={e.indicator_name} /> : null}
        {e.unit ? <Row k="Unit" v={e.unit} /> : null}
        {e.geography ? <Row k="Geography" v={e.geography} /> : null}
        {source?.kind !== "OFFICIAL_VENDOR_PAGE" ? <Row k="API request" v={e.url ? <a className="break-all text-amber underline" href={e.url} target="_blank" rel="noreferrer noopener">{e.url}</a> : "none"} /> : null}
        {e.human_url ? <Row k="Source page" v={<a className="inline-flex items-center gap-1 text-amber underline" href={e.human_url} target="_blank" rel="noreferrer noopener">Open on publisher site<ExternalLink size={12} aria-hidden /></a>} /> : null}
      </dl>
      {source ? <div><p className="eyebrow mb-2">Source</p><SourceBlock s={source} /></div> : null}
    </div>
  );
}

function ClaimBlock({ c, evidence, sources }: { c: Claim; evidence: Evidence[]; sources: Source[] }) {
  const ev = evidence.filter((e) => c.evidence_ids.includes(e.id));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><ClaimStatus state={c.state} /><LabelTag label={c.label ?? c.kind} /><span className="font-mono text-xs text-muted">{c.kind}</span></div>
      <p className="text-[0.95rem] leading-relaxed text-ink">{c.text}</p>
      {c.state !== "VERIFIED" && c.state !== "ESTIMATED" ? <Notice tone="warn" title="Not established fact">This claim is shown for inspection. It is not used as supporting evidence.</Notice> : null}
      <dl>
        <Row k="Claim ID" v={<span className="font-mono text-xs">{c.id}</span>} />
        <Row k="Geography" v={c.geography} />
        <Row k="Period" v={c.period} />
        {c.metric_value ? <Row k="Metric" v={<span className="font-mono">{c.metric_value} {c.metric_unit}</span>} /> : null}
        <Row k="Material" v={`${c.material ? "yes" : "no"}${c.critical ? ", critical" : ""} (weight ${c.weight})`} />
        <Row k="Author" v={c.author} />
        <Row k="Research run" v={c.research_run} />
        <Row k="Snapshot hash" v={c.snapshot_hash ? <span className="font-mono text-[0.68rem]">{c.snapshot_hash}</span> : null} />
        <Row k="Verification" v={<ul className="list-disc space-y-1 pl-4">{(c.verification_reasons ?? []).map((r) => <li key={r}>{r}</li>)}</ul>} />
        {c.evidence_needed ? <Row k="Evidence needed" v={c.evidence_needed} /> : null}
        {c.conflicts?.length ? <Row k="Conflicts" v={c.conflicts.map((x) => <p key={x.claim_id}><span className="font-mono text-xs">{x.claim_id}</span>: {x.explanation}</p>)} /> : null}
        {c.derivation ? <Row k="Derivation" v={<div><p className="font-mono text-xs">{c.derivation.formula}</p><ul className="mt-1 list-disc pl-4">{c.derivation.inputs.map((i) => <li key={i.label}>{i.label}: <span className="font-mono">{i.value ?? "missing"}</span> ({i.state ?? "unknown"})</li>)}</ul></div>} /> : null}
      </dl>
      {ev.map((e) => <EvidenceBlock key={e.id} e={e} source={sources.find((s) => s.id === e.source_id)} />)}
      {!ev.length && c.source_ids.length ? sources.filter((s) => c.source_ids.includes(s.id)).map((s) => <SourceBlock key={s.id} s={s} />) : null}
    </div>
  );
}

export function CitationDrawer() {
  const { item, close } = useDrawer();
  const vid = useVentureId();
  const venture = useVenture(item?.ventureId ?? vid);
  const evidence = useEvidence();
  const v = venture.data;
  const ev = evidence.data ?? [];
  let title = "Provenance";
  let body: React.ReactNode = <p className="text-sm text-muted">Loading…</p>;
  if (item && v) {
    if (item.kind === "claim") {
      const c = v.claims.find((x) => x.id === item.id);
      title = "Claim provenance";
      body = c ? <ClaimBlock c={c} evidence={ev} sources={v.sources} /> : <p>Claim not found.</p>;
    } else if (item.kind === "evidence") {
      const e = ev.find((x) => x.id === item.id);
      title = "Evidence";
      body = e ? <EvidenceBlock e={e} source={v.sources.find((s) => s.id === e.source_id)} /> : <p>Evidence not found in this workspace.</p>;
    } else if (item.kind === "source") {
      const s = v.sources.find((x) => x.id === item.id);
      title = "Source";
      body = s ? <SourceBlock s={s} /> : <p>Source not found.</p>;
    }
  }
  return (
    <ModalOverlay isOpen={Boolean(item)} onOpenChange={(o) => !o && close()} isDismissable className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]">
      <Modal className="fixed inset-y-0 right-0 w-full max-w-[34rem] overflow-y-auto border-l border-line bg-surface shadow-2xl outline-none">
        <Dialog className="p-6 outline-none" aria-label={title}>
          <div className="mb-5 flex items-center justify-between gap-3">
            <Heading slot="title" className="font-display text-xl font-semibold">{title}</Heading>
            <button type="button" className="btn px-2!" onClick={close} aria-label="Close provenance drawer"><X size={16} /></button>
          </div>
          {body}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
