"use client";
import { useQueries } from "@tanstack/react-query";
import { Plus, Sparkles, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { useVentureList } from "@/hooks/data";
import { APP_MODE } from "@/lib/config";
import { getGateway } from "@/lib/gateway-factory";
import { GatewayError, type IdeaSuggestion, type VentureInput } from "@/lib/gateway";
import { useQueryClient } from "@tanstack/react-query";
import { Card, Field, LabelTag, Notice, SectionHeader } from "../ui";
import { DecisionBadge } from "./decision-parts";
import { StateHeatmap } from "../viz";

/** Authored idea prompts. Explicitly hypothetical; none is a validated opportunity. */
const CATALOG: (VentureInput & { why: string })[] = [
  { name: "ColdTrace", idea: "Low-cost temperature logging for small pharmacies storing vaccines and insulin.", industry: "Health logistics", problem: "Small pharmacies cannot prove cold-chain compliance.", buyer: "Pharmacy owner", countries: ["BD"], why: "Hypothesis: compliance pressure creates willingness to pay." },
  { name: "ShiftLedger", idea: "Shift-swap and overtime ledger for independent restaurants.", industry: "Hospitality software", problem: "Managers track swaps in group chats and lose payroll accuracy.", buyer: "Restaurant general manager", countries: ["US"], why: "Hypothesis: payroll errors are costly enough to switch tools." },
  { name: "TailorQueue", idea: "Order and fitting tracker for neighborhood tailoring shops.", industry: "SMB software", problem: "Festival-season order spikes overwhelm paper ledgers.", buyer: "Tailoring shop owner", countries: ["BD"], why: "Hypothesis: seasonal peaks justify a subscription." },
  { name: "GrantPilot", idea: "Grant deadline and reporting tracker for small US nonprofits.", industry: "Nonprofit software", problem: "Missed reporting deadlines jeopardize renewals.", buyer: "Executive director", countries: ["US"], why: "Hypothesis: renewals are at risk often enough to matter." },
  { name: "FreightNote", idea: "Proof-of-delivery photo log for small trucking contractors.", industry: "Logistics", problem: "Disputed deliveries delay payment.", buyer: "Fleet owner", countries: ["US", "BD"], why: "Hypothesis: faster payment collection outweighs cost." },
];

const schema = z.object({
  name: z.string().trim().min(2, "Name needs at least 2 characters").max(80),
  idea: z.string().trim().min(10, "Describe the idea in at least 10 characters").max(1000),
  industry: z.string().trim().max(120),
  problem: z.string().trim().max(1000),
  buyer: z.string().trim().max(200),
  countries: z.array(z.enum(["US", "BD"])).min(1, "Pick at least one market"),
  stage: z.enum(["Idea", "Problem exploration", "Prototype", "Pilot", "Revenue"]),
  budget: z.object({ amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Budget must be a non-negative number"), currency: z.enum(["USD", "BDT"]) }),
  constraints: z.array(z.string()),
});

function CreateForm({ preset, onDone }: { preset?: VentureInput | null; onDone: (id: string) => void }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const qc = useQueryClient();
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const parsed = schema.safeParse({
      name: f.get("name"), idea: f.get("idea"), industry: f.get("industry") ?? "", problem: f.get("problem") ?? "", buyer: f.get("buyer") ?? "",
      countries: f.getAll("countries"), stage: f.get("stage"), budget: { amount: String(f.get("budget") || "0"), currency: f.get("currency") },
      constraints: String(f.get("constraints") ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({}); setBusy(true); setServerError(null);
    try {
      const v = await getGateway().createVenture({ ...parsed.data, primary_country: parsed.data.countries[0] });
      await qc.invalidateQueries({ queryKey: ["ventures"] });
      onDone(v.id);
    } catch (err) {
      setServerError(err instanceof GatewayError ? err.message : String(err));
    } finally { setBusy(false); }
  };
  const err = (k: string) => (errors[k] ? <p role="alert" className="text-xs text-contradicted">{errors[k]}</p> : null);
  return (
    <form key={preset?.name ?? "blank"} onSubmit={submit} className="grid gap-4 md:grid-cols-2" noValidate aria-label="Create venture">
      <Field label="Venture name" htmlFor="name"><input id="name" name="name" className="field" defaultValue={preset?.name} required aria-invalid={!!errors.name} />{err("name")}</Field>
      <Field label="Industry" htmlFor="industry"><input id="industry" name="industry" className="field" defaultValue={preset?.industry} /></Field>
      <div className="md:col-span-2"><Field label="Plain-language idea" htmlFor="idea"><textarea id="idea" name="idea" rows={2} className="field" defaultValue={preset?.idea} required aria-invalid={!!errors.idea} />{err("idea")}</Field></div>
      <Field label="User problem" htmlFor="problem"><textarea id="problem" name="problem" rows={2} className="field" defaultValue={preset?.problem} /></Field>
      <Field label="Target buyer" htmlFor="buyer"><textarea id="buyer" name="buyer" rows={2} className="field" defaultValue={preset?.buyer} /></Field>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-xs font-semibold text-ink-2">Markets</legend>
        <div className="flex gap-4">
          {(["US", "BD"] as const).map((c) => (
            <label key={c} className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="countries" value={c} defaultChecked={preset ? preset.countries.includes(c) : c === "US"} className="h-4 w-4 accent-[var(--amber)]" />{c === "US" ? "United States" : "Bangladesh"}</label>
          ))}
        </div>
        {err("countries")}
      </fieldset>
      <Field label="Stage" htmlFor="stage"><select id="stage" name="stage" className="field" defaultValue="Idea">{["Idea", "Problem exploration", "Prototype", "Pilot", "Revenue"].map((s) => <option key={s}>{s}</option>)}</select></Field>
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <Field label="Estimated budget" htmlFor="budget"><input id="budget" name="budget" inputMode="decimal" className="field" defaultValue="0" aria-invalid={!!errors.budget} />{err("budget")}</Field>
        <Field label="Currency" htmlFor="currency"><select id="currency" name="currency" className="field"><option>USD</option><option>BDT</option></select></Field>
      </div>
      <Field label="Constraints (one per line)" htmlFor="constraints"><textarea id="constraints" name="constraints" rows={2} className="field" /></Field>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={busy}><Plus size={15} aria-hidden />{busy ? "Creating" : "Create venture"}</button>
        <p className="text-xs text-muted">The UI reveals initial hypotheses, not conclusions. {APP_MODE === "demo" ? "Saved only in this browser." : "Saved to your local PostgreSQL."}</p>
      </div>
      {serverError ? <div className="md:col-span-2"><Notice tone="bad" title="Could not create the venture">{serverError}</Notice></div> : null}
    </form>
  );
}

function Generator({ onUse }: { onUse: (i: VentureInput) => void }) {
  const [industry, setIndustry] = useState("Small business software");
  const [countries, setCountries] = useState<("US" | "BD")[]>(["BD"]);
  const [state, setState] = useState<{ busy: boolean; ideas?: IdeaSuggestion[]; model?: string; error?: string }>({ busy: false });
  if (APP_MODE === "demo") {
    return <Notice tone="lock" title="AI idea generation runs only in the local app">The public demo never calls a model. Use the authored catalog or describe your own idea below.</Notice>;
  }
  const run = async () => {
    setState({ busy: true });
    try {
      const r = await getGateway().suggestIdeas({ industry, countries, budget: "", problem_space: "" });
      setState({ busy: false, ideas: r.ideas, model: `${r.model.id} (${r.model.family})` });
    } catch (e) { setState({ busy: false, error: e instanceof Error ? e.message : String(e) }); }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Industry" htmlFor="gen-industry"><input id="gen-industry" className="field" value={industry} onChange={(e) => setIndustry(e.target.value)} /></Field>
        <Field label="Market" htmlFor="gen-country"><select id="gen-country" className="field" value={countries[0]} onChange={(e) => setCountries([e.target.value as "US" | "BD"])}><option value="BD">Bangladesh</option><option value="US">United States</option></select></Field>
        <button type="button" className="btn" onClick={run} disabled={state.busy}><Wand2 size={15} aria-hidden />{state.busy ? "Asking local model" : "Generate hypothetical ideas"}</button>
      </div>
      {state.error ? <Notice tone="warn" title="Local model unavailable">{state.error}. Nothing was generated; no fake AI output is shown.</Notice> : null}
      {state.ideas ? (
        <div className="grid gap-3 md:grid-cols-3">
          {state.ideas.map((i) => (
            <div key={i.name} className="rounded-xl border border-hypothesis/40 bg-hypothesis-soft/30 p-4">
              <div className="flex items-center justify-between"><p className="font-semibold">{i.name}</p><LabelTag label="HYPOTHESIS" /></div>
              <p className="mt-1 text-sm text-ink-2">{i.idea}</p>
              <p className="mt-2 text-xs text-muted">Key assumption: {i.key_assumption}</p>
              <button type="button" className="btn mt-3" onClick={() => onUse({ name: i.name, idea: i.idea, industry: i.industry, buyer: i.buyer, problem: i.key_assumption, countries })}>Use as draft</button>
            </div>
          ))}
          <p className="text-xs text-muted md:col-span-3">Generated by {state.model}. AI-generated ideas are hypotheses, not validated opportunities.</p>
        </div>
      ) : null}
    </div>
  );
}

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function IdeasHeader() {
  return (
    <SectionHeader eyebrow="01 Idea Discovery" title="Ideas are hypotheses until evidence says otherwise">
      Compare ventures, start from an authored prompt, or describe your own. Nothing here is a validated opportunity.
    </SectionHeader>
  );
}

export function IdeasWorkspace() {
  const list = useVentureList();
  const router = useRouter();
  const [preset, setPreset] = useState<VentureInput | null>(null);
  const evals = useQueries({ queries: (list.data ?? []).map((v) => ({ queryKey: ["evaluation", v.id], queryFn: () => getGateway().evaluate(v.id) })) });
  const ventures = useQueries({ queries: (list.data ?? []).map((v) => ({ queryKey: ["venture", v.id], queryFn: () => getGateway().getVenture(v.id) })) });
  const applyPreset = (p: VentureInput) => { setPreset(p); document.getElementById("create")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return (
    <div className="space-y-8">
            <Card title="Venture comparison" eyebrow="Your workspace" className="min-h-[22rem]">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
          <table className="data-table">
            <caption>Claims by verification state and the current deterministic recommendation for each venture.</caption>
            <thead><tr><th scope="col">Venture</th><th scope="col">Industry</th><th scope="col">Markets</th><th scope="col">Stage</th><th scope="col" className="num">Claims</th><th scope="col" className="num">Verified or estimated</th><th scope="col">Recommendation</th></tr></thead>
            <tbody>
              {(list.data ?? []).map((v, i) => {
                const claims = ventures[i]?.data?.claims ?? [];
                const ok = claims.filter((c) => c.state === "VERIFIED" || c.state === "ESTIMATED").length;
                return (
                  <tr key={v.id}>
                    <td className="min-w-[11rem]"><button type="button" className="text-left font-semibold text-ink hover:text-amber" onClick={() => router.push(`/research/?venture=${v.id}`)}>{v.name}</button><div className="mt-1"><LabelTag label={v.label} /></div></td>
                    <td className="text-ink-2">{v.industry}</td>
                    <td className="font-mono text-xs">{v.countries.join(" + ")}</td>
                    <td>{v.stage}</td>
                    <td className="num">{claims.length || <span className="inline-block w-6" aria-label="loading">…</span>}</td>
                    <td className="num">{claims.length ? `${ok} of ${claims.length}` : "…"}</td>
                    <td className="min-w-[11rem]">{evals[i]?.data ? <DecisionBadge d={evals[i].data!.decision.recommendation} /> : <span className="inline-block h-6" aria-label="loading">…</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {ventures.every((q) => q.data) && ventures.length ? (
        <Card title="Evidence profile by venture" eyebrow="Heat map, claim counts by state">
          <StateHeatmap rows={ventures.map((q) => ({ name: q.data!.name, claims: q.data!.claims }))} />
        </Card>
      ) : null}
      <Card title="Authored idea prompts" eyebrow="Hypothetical catalog">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {CATALOG.map((c) => (
            <li key={c.name} className="flex flex-col rounded-xl border border-line bg-bg-2 p-4">
              <div className="flex items-start justify-between gap-2"><p className="font-semibold">{c.name}</p><Sparkles size={14} aria-hidden className="text-hypothesis" /></div>
              <p className="mt-1 flex-1 text-sm text-ink-2">{c.idea}</p>
              <p className="mt-2 text-xs text-muted">{c.why}</p>
              <div className="mt-3 flex items-center justify-between"><LabelTag label="HYPOTHESIS" /><button type="button" className="btn px-2.5! py-1! text-xs!" onClick={() => applyPreset(c)}>Use</button></div>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Generate ideas with a local model" eyebrow="Optional">
        <Generator onUse={applyPreset} />
      </Card>
      <Card title={preset ? `New venture from "${preset.name}"` : "Create a venture"} eyebrow="Journey A" id="create">
        <CreateForm preset={preset} onDone={(id) => router.push(`/ventures/view/?venture=${id}`)} />
      </Card>
    </div>
  );
}
