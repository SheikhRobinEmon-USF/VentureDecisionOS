"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Server } from "lucide-react";
import { useState } from "react";
import { useCapabilities } from "@/hooks/data";
import { API_BASE, APP_MODE } from "@/lib/config";
import { getGateway } from "@/lib/gateway-factory";
import { Card, Notice, Pill, SectionHeader } from "../ui";

/** Static heading, rendered into the exported HTML so it paints before the venture data loads. */
export function SettingsHeader() {
  return (
    <SectionHeader title="Settings">Runtime mode, available services and stored data.</SectionHeader>
  );
}

export function SettingsWorkspace() {
  const caps = useCapabilities();
  const health = useQuery({ queryKey: ["health"], queryFn: () => getGateway().health(), retry: 0 });
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const reset = async () => {
    await getGateway().reset();
    await qc.resetQueries();
    setConfirm(false);
    setDone(APP_MODE === "demo" ? "Demo data reset." : "Workspace reset and reseeded with the three sample ventures.");
  };
  return (
    <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Runtime mode">
          <p className="text-sm"><Pill tone="amber">{APP_MODE.toUpperCase()}</Pill></p>
          {APP_MODE === "demo" ? (
            <p className="mt-3 text-sm text-ink-2">Static demo. No backend, database or model is used, and there are no analytics. Data is kept in browser storage.</p>
          ) : (
            <p className="mt-3 text-sm text-ink-2">Local full mode. API base <span className="font-mono">{API_BASE}</span>. Health: <b>{health.isError ? "unreachable" : health.data?.status ?? "checking"}</b> (database {health.data?.database ?? "unknown"}).</p>
          )}
        </Card>
        <Card title="Services">
          {caps.data ? (
            <ul className="space-y-2 text-sm">
              {caps.data.source_adapters.map((a) => <li key={a.id} className="flex items-start gap-2"><Server size={14} aria-hidden className={a.available ? "mt-0.5 text-verified" : "mt-0.5 text-muted"} /><span><b className="font-mono text-xs">{a.id}</b> {a.available ? "available" : "unavailable"}{a.note ? `: ${a.note}` : ""}{a.allowlist ? <span className="block text-xs text-muted">allowlist: {a.allowlist.join(", ")}</span> : null}</span></li>)}
              {caps.data.ollama ? <li className="text-xs text-ink-2">Ollama at <span className="font-mono">{caps.data.ollama.base_url}</span>: market {caps.data.ollama.market.available ? "ready" : caps.data.ollama.market.reason}; skeptic {caps.data.ollama.skeptic.available ? "ready" : caps.data.ollama.skeptic.reason}.</li> : null}
              {caps.data.hosted ? <li className="text-xs text-ink-2">Hosted reviewer ({caps.data.hosted.provider}): {caps.data.hosted.available ? `enabled, ${caps.data.hosted.model}` : caps.data.hosted.reason}. Keys are never returned to the browser.</li> : null}
              {caps.data.demo_note ? <li className="text-xs text-ink-2">{caps.data.demo_note}</li> : null}
            </ul>
          ) : caps.isError ? <Notice tone="bad" title="API unreachable">Start the backend: <span className="font-mono">make api</span></Notice> : <p className="text-sm text-muted">Checking</p>}
        </Card>
      </div>
      <Card title={APP_MODE === "demo" ? "Reset demo data" : "Reset local workspace"}>
        <p className="text-sm text-ink-2">{APP_MODE === "demo" ? "Removes everything you created or changed in this browser and restores the sample ventures." : "Deletes every local venture, snapshot, forecast and decision, including records that are otherwise permanent, and reloads the three sample ventures."}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!confirm ? <button type="button" className="btn" onClick={() => setConfirm(true)}><RotateCcw size={15} aria-hidden />Reset</button> : <><button type="button" className="btn btn-primary" onClick={reset}>Confirm reset</button><button type="button" className="btn" onClick={() => setConfirm(false)}>Cancel</button></>}
          {done ? <p role="status" className="text-sm text-verified">{done}</p> : null}
        </div>
      </Card>
      {APP_MODE === "local" ? (
        <Card title="Hosted reviewer (optional)" eyebrow="Optional">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2">
            <li>Read the provider&apos;s data terms. Ideas and evidence you review will be sent to that provider.</li>
            <li>In <span className="font-mono">.env</span> set <span className="font-mono">HOSTED_MODEL_ENABLED=true</span>, <span className="font-mono">HOSTED_MODEL_NAME</span> and <span className="font-mono">OPENROUTER_API_KEY</span>. The key stays in the backend process only.</li>
            <li>Restart the API. The Review Board will show the hosted family as an independent reviewer if it differs from your Ollama family.</li>
          </ol>
        </Card>
      ) : null}
    </div>
  );
}
