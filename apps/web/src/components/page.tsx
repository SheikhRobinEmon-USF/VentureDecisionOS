"use client";
import { Suspense, useSyncExternalStore, type ReactNode } from "react";
import { useVenture, useVentureId } from "@/hooks/data";
import type { Venture } from "@vdos/domain";
import { EmptyState, ErrorState, Loading } from "./ui";

/** Every workspace needs a selected venture; this handles loading, error and empty states uniformly. */
export function WithVenture({ children }: { children: (v: Venture) => ReactNode }) {
  const id = useVentureId();
  const q = useVenture(id);
  if (!id) return <EmptyState title="No venture selected">Create one in Idea Discovery or pick a sample from the selector above.</EmptyState>;
  if (q.isLoading) return <div className="min-h-[60vh]"><Loading label="Loading venture" /></div>;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return null;
  return <>{children(q.data)}</>;
}

const noop = () => () => {};
/** False during prerender and hydration, true afterwards. Keeps the static HTML and the first client render identical. */
export function useMounted() {
  return useSyncExternalStore(noop, () => true, () => false);
}

function MountGate({ children }: { children: ReactNode }) {
  return useMounted() ? <>{children}</> : <div className="min-h-[60vh]"><Loading /></div>;
}

/** Data-driven workspace: static shell is prerendered, the workspace renders on the client after mount. */
export function ClientPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}><MountGate>{children}</MountGate></Suspense>;
}
