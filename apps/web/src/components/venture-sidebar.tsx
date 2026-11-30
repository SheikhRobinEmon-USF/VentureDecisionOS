"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { forgetVenture, useRecentVentures, useVentureId, useVentureList } from "@/hooks/data";
import { getGateway } from "@/lib/gateway-factory";
import type { VentureSummary } from "@/lib/gateway";
import { useMounted } from "./page";
import { cx } from "./ui";

// The dialog library loads only when someone starts a new venture.
const NewVentureDialog = dynamic(() => import("./new-venture-dialog").then((m) => m.NewVentureDialog), { ssr: false });
const WORKSPACE_PATHS = ["/research", "/review", "/economics", "/simulator", "/validation", "/decision", "/ventures/view"];

function Row({ v, active, href, onNavigate }: { v: VentureSummary; active: boolean; href: string; onNavigate?: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(v.name);
  const [err, setErr] = useState<string | null>(null);
  const seeded = v.label === "SEEDED_FICTIONAL";
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["ventures"] }), qc.invalidateQueries({ queryKey: ["venture", v.id] })]);
  const rename = async () => {
    const n = name.trim();
    if (n.length < 2) { setErr("At least 2 characters"); return; }
    try { await getGateway().updateVenture(v.id, { name: n }); await refresh(); setMode("idle"); setErr(null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const remove = async () => {
    try {
      await getGateway().deleteVenture(v.id);
      forgetVenture(v.id);
      await qc.invalidateQueries({ queryKey: ["ventures"] });
      if (active) router.push("/ventures/");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setMode("idle"); }
  };
  if (mode === "rename") {
    return (
      <li className="rounded-lg bg-surface-2 p-1.5">
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
          <label htmlFor={`rn-${v.id}`} className="sr-only">New name for {v.name}</label>
          <input id={`rn-${v.id}`} className="field min-w-0 flex-1 py-1! text-sm!" value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Escape" && setMode("idle")} />
          <button type="submit" className="rounded p-1 text-verified hover:bg-surface-3" aria-label="Save name"><Check size={15} /></button>
          <button type="button" className="rounded p-1 text-muted hover:bg-surface-3" aria-label="Cancel rename" onClick={() => { setMode("idle"); setName(v.name); }}><X size={15} /></button>
        </form>
        {err ? <p role="alert" className="px-1 pt-1 text-[0.68rem] text-contradicted">{err}</p> : null}
      </li>
    );
  }
  if (mode === "delete") {
    return (
      <li className="rounded-lg border border-contradicted/50 bg-contradicted-soft/30 p-2 text-xs">
        <p className="text-ink">Delete <b>{v.name}</b> and all its records?</p>
        <div className="mt-1.5 flex gap-2">
          <button type="button" className="btn px-2! py-0.5! text-xs!" onClick={remove}>Delete</button>
          <button type="button" className="btn px-2! py-0.5! text-xs!" onClick={() => setMode("idle")} autoFocus>Keep</button>
        </div>
      </li>
    );
  }
  return (
    <li className={cx("group relative flex items-center rounded-lg", active ? "bg-surface-2" : "hover:bg-surface")}>
      <Link href={href} onClick={onNavigate} aria-current={active ? "true" : undefined} className={cx("flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-sm", active ? "text-ink" : "text-ink-2 hover:text-ink")}>
        <span aria-hidden className={cx("h-1.5 w-1.5 shrink-0 rounded-full", active ? "bg-amber" : seeded ? "bg-faint" : "bg-mineral")} />
        <span className="truncate">{v.name}</span>
        {seeded ? <span className="sr-only">(fictional sample)</span> : null}
      </Link>
      <div className="flex shrink-0 items-center pr-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button type="button" className="rounded p-1 text-muted hover:bg-surface-3 hover:text-ink" aria-label={`Rename ${v.name}`} onClick={() => setMode("rename")}><Pencil size={13} /></button>
        {!seeded ? <button type="button" className="rounded p-1 text-muted hover:bg-surface-3 hover:text-contradicted" aria-label={`Delete ${v.name}`} onClick={() => setMode("delete")}><Trash2 size={13} /></button> : null}
      </div>
    </li>
  );
}

/** Ventures panel: every idea the user is working on, most recently opened first, like a chat list. */
export function VentureSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const mounted = useMounted();
  const list = useVentureList();
  const recent = useRecentVentures();
  const activeId = useVentureId();
  const path = usePathname().replace(/\/$/, "");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const target = WORKSPACE_PATHS.includes(path) ? path : "/research";
  const items = useMemo(() => {
    const all = [...(list.data ?? [])];
    all.sort((a, b) => (recent[b.id] ?? 0) - (recent[a.id] ?? 0) || a.name.localeCompare(b.name));
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((v) => v.name.toLowerCase().includes(needle) || v.idea?.toLowerCase().includes(needle)) : all;
  }, [list.data, recent, q]);
  return (
    <section aria-labelledby="ventures-heading" className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex items-center justify-between px-3">
        <h2 id="ventures-heading" className="eyebrow">Ventures{mounted && list.data ? ` (${list.data.length})` : ""}</h2>
      </div>
      <button type="button" onClick={() => setCreating(true)} className="mx-1 mb-2 flex items-center gap-2 rounded-xl border border-dashed border-line-strong px-3 py-2 text-sm font-semibold text-ink hover:border-amber hover:text-amber">
        <Plus size={15} aria-hidden />New venture
      </button>
      <div className="relative mx-1 mb-2">
        <Search size={13} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
        <label htmlFor="venture-search" className="sr-only">Search ventures</label>
        <input id="venture-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ventures" className="field py-1.5! pl-7! text-xs!" />
      </div>
      <ul className="-mx-0.5 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1 pb-2" aria-label="Your ventures">
        {!mounted || list.isLoading ? <li className="px-3 py-1 text-xs text-muted">Loading…</li> : null}
        {mounted && list.isError ? <li className="px-3 py-1 text-xs text-contradicted">Could not load ventures</li> : null}
        {mounted ? items.map((v) => <Row key={v.id} v={v} active={v.id === activeId} href={`${target}/?venture=${encodeURIComponent(v.id)}`} onNavigate={onNavigate} />) : null}
        {mounted && list.data && !items.length ? <li className="px-3 py-1 text-xs text-muted">No venture matches “{q}”.</li> : null}
      </ul>
      {creating ? <NewVentureDialog open={creating} onClose={() => { setCreating(false); onNavigate?.(); }} /> : null}
    </section>
  );
}
