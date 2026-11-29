"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, History, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Venture } from "@vdos/domain";
import { useVentureList, useVentureMutation } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { fmtDate } from "@/lib/format";
import { getGateway } from "@/lib/gateway-factory";
import { WithVenture } from "../page";
import { Card, ClaimStatus, Field, LabelTag, Loading, Notice, SectionHeader } from "../ui";

export function VenturesWorkspace() {
  const list = useVentureList();
  return (
    <div>
      <SectionHeader eyebrow="Workspace" title="All ventures" actions={<Link href="/ideas/#create" className="btn btn-primary">New venture</Link>}>
        Seeded ventures are fictional organizations. Ventures you create are stored {APP_MODE === "demo" ? "only in this browser" : "in your local PostgreSQL"}.
      </SectionHeader>
      {list.isLoading ? <Loading /> : null}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.data?.map((v) => (
          <li key={v.id} className="card flex flex-col p-5">
            <div className="flex items-start justify-between gap-2"><h2 className="font-display text-xl font-semibold">{v.name}</h2><LabelTag label={v.label} /></div>
            <p className="mt-2 flex-1 text-sm text-ink-2">{v.idea}</p>
            <p className="mt-3 font-mono text-xs text-muted">{v.industry} / {v.countries.join(" + ")} / {v.stage}</p>
            <div className="mt-4 flex gap-2">
              <Link className="btn" href={`/ventures/view/?venture=${v.id}`}>Profile</Link>
              <Link className="btn btn-primary" href={`/research/?venture=${v.id}`}>Dossier <ArrowRight size={14} aria-hidden /></Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EditForm({ v }: { v: Venture & { revision?: number } }) {
  const [msg, setMsg] = useState<{ tone: "info" | "bad"; text: string } | null>(null);
  const save = useVentureMutation(v.id, (patch: Partial<Venture> & { expected_revision?: number }) => getGateway().updateVenture(v.id, patch));
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const countries = f.getAll("countries") as ("US" | "BD")[];
    if (!countries.length) { setMsg({ tone: "bad", text: "Pick at least one market." }); return; }
    const name = String(f.get("name")).trim();
    if (name.length < 2) { setMsg({ tone: "bad", text: "Name needs at least 2 characters." }); return; }
    try {
      await save.mutateAsync({ expected_revision: v.revision, name, idea: String(f.get("idea")), problem: String(f.get("problem")), buyer: String(f.get("buyer")), industry: String(f.get("industry")), stage: String(f.get("stage")), countries, primary_country: countries[0], constraints: String(f.get("constraints")).split("\n").map((s) => s.trim()).filter(Boolean) });
      setMsg({ tone: "info", text: "Saved. The change is recorded in the audit trail." });
    } catch (err) { setMsg({ tone: "bad", text: err instanceof Error ? err.message : String(err) }); }
  };
  return (
    <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2" aria-label="Edit venture">
      <Field label="Name" htmlFor="v-name"><input id="v-name" name="name" className="field" defaultValue={v.name} /></Field>
      <Field label="Industry" htmlFor="v-industry"><input id="v-industry" name="industry" className="field" defaultValue={v.industry} /></Field>
      <div className="md:col-span-2"><Field label="Idea" htmlFor="v-idea"><textarea id="v-idea" name="idea" rows={2} className="field" defaultValue={v.idea} /></Field></div>
      <Field label="Problem" htmlFor="v-problem"><textarea id="v-problem" name="problem" rows={3} className="field" defaultValue={v.problem} /></Field>
      <Field label="Buyer" htmlFor="v-buyer"><textarea id="v-buyer" name="buyer" rows={3} className="field" defaultValue={v.buyer} /></Field>
      <fieldset><legend className="mb-1.5 text-xs font-semibold text-ink-2">Markets</legend>
        <div className="flex gap-4">{(["US", "BD"] as const).map((c) => <label key={c} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="countries" value={c} defaultChecked={v.countries.includes(c)} className="h-4 w-4 accent-[var(--amber)]" />{c === "US" ? "United States" : "Bangladesh"}</label>)}</div>
      </fieldset>
      <Field label="Stage" htmlFor="v-stage"><select id="v-stage" name="stage" className="field" defaultValue={v.stage}>{["Idea", "Problem exploration", "Prototype", "Pilot", "Revenue"].map((s) => <option key={s}>{s}</option>)}</select></Field>
      <div className="md:col-span-2"><Field label="Constraints (one per line)" htmlFor="v-constraints"><textarea id="v-constraints" name="constraints" rows={3} className="field" defaultValue={v.constraints.join("\n")} /></Field></div>
      <div className="md:col-span-2 flex items-center gap-3"><button className="btn btn-primary" type="submit" disabled={save.isPending}><Save size={15} aria-hidden />{save.isPending ? "Saving" : "Save changes"}</button></div>
      {msg ? <div className="md:col-span-2"><Notice tone={msg.tone} title={msg.tone === "bad" ? "Not saved" : "Saved"}>{msg.text}</Notice></div> : null}
    </form>
  );
}

function Danger({ v }: { v: Venture }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState("");
  if (v.label === "SEEDED_FICTIONAL") return <p className="text-sm text-muted">Seeded ventures can be restored with Reset in Settings. They cannot be deleted individually here.</p>;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={`Type ${v.name} to delete this venture and its records`} htmlFor="del"><input id="del" className="field" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      <button type="button" className="btn" disabled={confirm !== v.name} onClick={async () => { await getGateway().deleteVenture(v.id); await qc.invalidateQueries({ queryKey: ["ventures"] }); router.push("/ventures/"); }}><Trash2 size={15} aria-hidden />Delete</button>
    </div>
  );
}

export function VentureView() {
  return (
    <WithVenture>
      {(v) => {
        const counts = v.claims.reduce<Record<string, number>>((a, c) => ((a[c.state] = (a[c.state] ?? 0) + 1), a), {});
        return (
          <div className="space-y-6">
            <SectionHeader eyebrow="Venture profile" title={v.name} actions={<Link className="btn btn-primary" href={`/research/?venture=${v.id}`}>Open dossier <ArrowRight size={14} aria-hidden /></Link>}>
              <span className="flex flex-wrap items-center gap-2"><LabelTag label={v.label} /> {v.fictional_note}</span>
            </SectionHeader>
            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <Card title="Brief" eyebrow="Editable"><EditForm v={v} /></Card>
              <div className="space-y-6">
                <Card title="Initial hypotheses, not conclusions" eyebrow="Claims">
                  <div className="flex flex-wrap gap-2">{Object.entries(counts).map(([s, n]) => <span key={s} className="inline-flex items-center gap-1"><ClaimStatus state={s} /><span className="font-mono text-xs">{n}</span></span>)}</div>
                  <ul className="mt-4 space-y-2 text-sm">{v.claims.filter((c) => c.state === "HYPOTHESIS").slice(0, 5).map((c) => <li key={c.id} className="text-ink-2">{c.text}</li>)}</ul>
                </Card>
                <Card title="Audit trail" eyebrow="Lineage">
                  <ol className="max-h-72 space-y-2 overflow-y-auto text-xs">
                    {[...v.audit].reverse().map((a, i) => (
                      <li key={`${a.at}-${i}`} className="flex gap-2"><History size={13} aria-hidden className="mt-0.5 shrink-0 text-muted" /><span><span className="font-mono text-muted">{fmtDate(a.at)}</span> <b className="text-ink">{a.action}</b> by {a.actor} <span className="font-mono text-muted">{a.ref}</span></span></li>
                    ))}
                  </ol>
                </Card>
                <Card title="Danger zone"><Danger v={v} /></Card>
              </div>
            </div>
          </div>
        );
      }}
    </WithVenture>
  );
}
