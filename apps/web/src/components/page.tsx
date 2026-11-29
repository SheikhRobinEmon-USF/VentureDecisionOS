"use client";
import { Suspense, type ReactNode } from "react";
import { useVenture, useVentureId } from "@/hooks/data";
import type { Venture } from "@vdos/domain";
import { EmptyState, ErrorState, Loading } from "./ui";

/** Every workspace needs a selected venture; this handles loading, error and empty states uniformly. */
export function WithVenture({ children }: { children: (v: Venture) => ReactNode }) {
  const id = useVentureId();
  const q = useVenture(id);
  if (!id) return <EmptyState title="No venture selected">Create one in Idea Discovery or pick a sample from the selector above.</EmptyState>;
  if (q.isLoading) return <Loading label="Loading venture" />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return null;
  return <>{children(q.data)}</>;
}

export function ClientPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}
