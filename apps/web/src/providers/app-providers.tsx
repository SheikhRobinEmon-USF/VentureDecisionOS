"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type Theme = "ink" | "paper";
const ThemeCtx = createContext<{ theme: Theme; toggle: () => void }>({ theme: "ink", toggle: () => {} });
export const useTheme = () => useContext(ThemeCtx);

export interface DrawerItem { kind: "claim" | "source" | "evidence" | "assumption"; id: string; ventureId?: string }
const DrawerCtx = createContext<{ item: DrawerItem | null; open: (i: DrawerItem) => void; close: () => void }>({ item: null, open: () => {}, close: () => {} });
export const useDrawer = () => useContext(DrawerCtx);

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } }));
  const [theme, setTheme] = useState<Theme>("ink");
  const [item, setItem] = useState<DrawerItem | null>(null);
  useEffect(() => {
    try { const t = localStorage.getItem("vdos.theme"); if (t === "paper" || t === "ink") setTheme(t); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("vdos.theme", theme); } catch { /* ignore */ }
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "ink" ? "paper" : "ink")), []);
  const drawer = useMemo(() => ({ item, open: setItem, close: () => setItem(null) }), [item]);
  return (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ThemeCtx.Provider value={{ theme, toggle }}>
          <DrawerCtx.Provider value={drawer}>{children}</DrawerCtx.Provider>
        </ThemeCtx.Provider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
