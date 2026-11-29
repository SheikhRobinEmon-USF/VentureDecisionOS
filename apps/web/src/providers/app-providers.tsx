"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

type Theme = "ink" | "paper";
const THEME_KEY = "vdos.theme";
const themeListeners = new Set<() => void>();
function readTheme(): Theme {
  try { return localStorage.getItem(THEME_KEY) === "paper" ? "paper" : "ink"; } catch { return "ink"; }
}
function writeTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* storage unavailable: theme lasts for this page only */ }
  memoryTheme = t;
  themeListeners.forEach((l) => l());
}
let memoryTheme: Theme | null = null;
const subscribeTheme = (l: () => void) => { themeListeners.add(l); return () => themeListeners.delete(l); };
const ThemeCtx = createContext<{ theme: Theme; toggle: () => void }>({ theme: "ink", toggle: () => {} });
export const useTheme = () => useContext(ThemeCtx);

export interface DrawerItem { kind: "claim" | "source" | "evidence" | "assumption"; id: string; ventureId?: string }
const DrawerCtx = createContext<{ item: DrawerItem | null; open: (i: DrawerItem) => void; close: () => void }>({ item: null, open: () => {}, close: () => {} });
export const useDrawer = () => useContext(DrawerCtx);

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } }));
  const theme = useSyncExternalStore(subscribeTheme, () => memoryTheme ?? readTheme(), () => "ink" as Theme);
  const [item, setItem] = useState<DrawerItem | null>(null);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const toggle = useCallback(() => writeTheme(theme === "ink" ? "paper" : "ink"), [theme]);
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
