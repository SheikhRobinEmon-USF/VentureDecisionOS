"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { getGateway } from "@/lib/gateway-factory";
import { APP_MODE } from "@/lib/config";
import { touchVenture } from "@/hooks/data";
import { Field, Notice } from "./ui";

const WORKSPACE_PATHS = ["/research", "/review", "/economics", "/simulator", "/validation", "/decision", "/ventures/view"];

/** Quick "new venture" flow, like starting a new chat: name, idea, markets. Details can be filled in later. */
export function NewVentureDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const path = usePathname().replace(/\/$/, "");
  const qc = useQueryClient();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name")).trim();
    const idea = String(f.get("idea")).trim();
    const countries = f.getAll("countries") as ("US" | "BD")[];
    if (name.length < 2) return setErr("Give the venture a name of at least 2 characters.");
    if (idea.length < 10) return setErr("Describe the idea in at least 10 characters.");
    if (!countries.length) return setErr("Pick at least one market.");
    setErr(null); setBusy(true);
    try {
      const v = await getGateway().createVenture({ name, idea, countries, primary_country: countries[0], stage: "Idea" });
      touchVenture(v.id);
      await qc.invalidateQueries({ queryKey: ["ventures"] });
      onClose();
      const target = WORKSPACE_PATHS.includes(path) ? path : "/research";
      router.push(`${target}/?venture=${encodeURIComponent(v.id)}`);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally { setBusy(false); }
  };
  return (
    <ModalOverlay isOpen={open} onOpenChange={(o) => !o && onClose()} isDismissable className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-[2px]">
      <Modal className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl outline-none">
        <Dialog className="p-6 outline-none" aria-label="New venture">
          <div className="mb-4 flex items-center justify-between">
            <Heading slot="title" className="font-display text-xl font-semibold">New venture</Heading>
            <button type="button" className="btn px-2!" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </div>
          <form onSubmit={submit} className="space-y-4" noValidate aria-label="New venture">
            <Field label="Name" htmlFor="nv-name"><input id="nv-name" name="name" className="field" autoFocus placeholder="e.g. Ferry Freight" /></Field>
            <Field label="Idea in plain language" htmlFor="nv-idea"><textarea id="nv-idea" name="idea" rows={3} className="field" placeholder="Who has what problem, and what would you build?" /></Field>
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold text-ink-2">Markets</legend>
              <div className="flex gap-4">
                {(["US", "BD"] as const).map((c) => (
                  <label key={c} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="countries" value={c} defaultChecked={c === "US"} className="h-4 w-4 accent-[var(--amber)]" />{c === "US" ? "United States" : "Bangladesh"}</label>
                ))}
              </div>
            </fieldset>
            {err ? <Notice tone="bad" title="Not created">{err}</Notice> : null}
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-xs text-muted">Starts as a hypothesis. {APP_MODE === "demo" ? "Saved in this browser only." : "Saved to your local database."}</p>
              <button type="submit" className="btn btn-primary" disabled={busy}><Plus size={15} aria-hidden />{busy ? "Creating" : "Create"}</button>
            </div>
          </form>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
