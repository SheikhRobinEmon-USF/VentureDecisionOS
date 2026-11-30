"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getGateway } from "@/lib/gateway-factory";

const LAST = "vdos.lastVenture";
const RECENT = "vdos.recentVentures";
const recentListeners = new Set<() => void>();
let recentCache: string | null = null;

/** Per-browser "last opened" times, used to order the ventures list like a chat history. */
function readRecentRaw(): string {
  if (recentCache !== null) return recentCache;
  try { recentCache = localStorage.getItem(RECENT) ?? "{}"; } catch { recentCache = "{}"; }
  return recentCache;
}
export function touchVenture(id: string) {
  let map: Record<string, number> = {};
  try { map = JSON.parse(readRecentRaw()); } catch { map = {}; }
  map[id] = Date.now();
  recentCache = JSON.stringify(map);
  try { localStorage.setItem(RECENT, recentCache); } catch { /* storage unavailable: ordering lasts for this page */ }
  recentListeners.forEach((l) => l());
}
export function forgetVenture(id: string) {
  let map: Record<string, number> = {};
  try { map = JSON.parse(readRecentRaw()); } catch { map = {}; }
  delete map[id];
  recentCache = JSON.stringify(map);
  try { localStorage.setItem(RECENT, recentCache); } catch { /* ignore */ }
  recentListeners.forEach((l) => l());
}
export function useRecentVentures(): Record<string, number> {
  const raw = useSyncExternalStore((l) => { recentListeners.add(l); return () => recentListeners.delete(l); }, readRecentRaw, () => "{}");
  return useMemo(() => { try { return JSON.parse(raw) as Record<string, number>; } catch { return {}; } }, [raw]);
}

export function useVentureList() {
  return useQuery({ queryKey: ["ventures"], queryFn: () => getGateway().listVentures() });
}

/** Selected venture comes from ?venture=<id>; falls back to the last one used, then the first. */
export function useVentureId(): string | null {
  const params = useSearchParams();
  const list = useVentureList();
  const fromUrl = params.get("venture");
  const id = useMemo(() => {
    if (fromUrl) return fromUrl;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch { /* ignore */ }
    const ids = list.data?.map((v) => v.id) ?? [];
    if (last && ids.includes(last)) return last;
    return ids[0] ?? null;
  }, [fromUrl, list.data]);
  useEffect(() => {
    if (!id) return;
    try { localStorage.setItem(LAST, id); } catch { /* ignore */ }
    touchVenture(id);
  }, [id]);
  return id;
}

export function useSelectVenture() {
  const router = useRouter();
  const path = usePathname();
  return (id: string) => router.push(`${path}?venture=${encodeURIComponent(id)}`);
}

export function useVenture(id: string | null) {
  return useQuery({ queryKey: ["venture", id], queryFn: () => getGateway().getVenture(id!), enabled: Boolean(id) });
}
export function useEvaluation(id: string | null) {
  return useQuery({ queryKey: ["evaluation", id], queryFn: () => getGateway().evaluate(id!), enabled: Boolean(id) });
}
export function useEvidence() {
  return useQuery({ queryKey: ["evidence"], queryFn: () => getGateway().evidence(), staleTime: 60_000 });
}
export function useCapabilities() {
  return useQuery({ queryKey: ["capabilities"], queryFn: () => getGateway().capabilities(), staleTime: 30_000 });
}

/** Mutation that refreshes the venture aggregate and its evaluation afterwards. */
export function useVentureMutation<TArgs, TOut>(ventureId: string | null, fn: (args: TArgs) => Promise<TOut>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["venture", ventureId] }), qc.invalidateQueries({ queryKey: ["evaluation", ventureId] }), qc.invalidateQueries({ queryKey: ["ventures"] })]);
    },
  });
}
