"use client";
import { BookOpenText, ChartLine, Compass, FlaskConical, Landmark, Lightbulb, Menu, Moon, Scale, Settings, Sun, X, Layers } from "lucide-react";
import { AnimatePresence, LazyMotion } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { APP_MODE } from "@/lib/config";
import { useCapabilities, useSelectVenture, useVentureId, useVentureList } from "@/hooks/data";
import { useTheme } from "@/providers/app-providers";
import dynamic from "next/dynamic";
import { useDrawer } from "@/providers/app-providers";

// The provenance drawer (and its dialog library) loads only when someone opens a citation.
const CitationDrawer = dynamic(() => import("./citation-drawer").then((m) => m.CitationDrawer), { ssr: false });
function LazyDrawer() {
  const { item } = useDrawer();
  return item ? <CitationDrawer /> : null;
}
import { cx } from "./ui";
import { VentureSidebar } from "./venture-sidebar";

export const WORKSPACES = [
  { href: "/ideas", label: "Idea Discovery", icon: Lightbulb, blurb: "Catalog, new ventures, hypothetical ideas" },
  { href: "/research", label: "Research Dossier", icon: BookOpenText, blurb: "Claims, sources, competitors, SWOT" },
  { href: "/review", label: "AI Review Board", icon: Scale, blurb: "Independent reviews and dissent" },
  { href: "/economics", label: "Economics Lab", icon: Landmark, blurb: "US and Bangladesh, FX versus PPP" },
  { href: "/simulator", label: "Venture Simulator", icon: ChartLine, blurb: "24-month model and sensitivity" },
  { href: "/validation", label: "Validation & Forecasts", icon: FlaskConical, blurb: "Experiments and locked forecasts" },
  { href: "/decision", label: "Decision Room", icon: Compass, blurb: "Readiness, gates and export" },
] as const;

function ModeBanner() {
  const caps = useCapabilities();
  if (APP_MODE === "demo") {
    return (
      <div role="note" className="flex items-center justify-center gap-2 bg-amber px-4 py-1.5 text-center text-[0.74rem] font-semibold tracking-wide text-amber-ink">
        <span className="font-mono">DEMO · recorded research + local interactive calculations</span>
        <span className="hidden font-normal md:inline">Fictional ventures. No model runs. Data stays in this browser.</span>
      </div>
    );
  }
  const fam = caps.data?.independent_families_available ?? 0;
  return (
    <div role="note" className="flex items-center justify-center gap-3 border-b border-line bg-surface px-4 py-1.5 text-[0.74rem] text-ink-2">
      <span className="font-mono font-semibold text-mineral">LOCAL</span>
      <span>{caps.isError ? "API unreachable: start the backend (make api)" : caps.isLoading ? "Checking services" : `${fam} independent model ${fam === 1 ? "family" : "families"} available`}</span>
    </div>
  );
}

function VenturePicker() {
  const list = useVentureList();
  const id = useVentureId();
  const select = useSelectVenture();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <label htmlFor="venture-picker" className="eyebrow sr-only shrink-0 sm:not-sr-only">Venture</label>
      <select id="venture-picker" className="field max-w-[15rem] min-w-0 py-1.5! font-semibold" value={id ?? ""} onChange={(e) => select(e.target.value)} disabled={!list.data?.length}>
        {list.isLoading ? <option>Loading…</option> : null}
        {list.data?.map((v) => <option key={v.id} value={v.id}>{v.name}{v.label === "SEEDED_FICTIONAL" ? " (fictional)" : ""}</option>)}
      </select>
    </div>
  );
}

type Part = "workspaces" | "footer";
function NavLinksWithQuery({ onNavigate, part }: { onNavigate?: () => void; part: Part }) {
  const v = useSearchParams().get("venture");
  return <NavLinksBase onNavigate={onNavigate} part={part} q={v ? `?venture=${encodeURIComponent(v)}` : ""} />;
}

function NavLinks({ onNavigate, part }: { onNavigate?: () => void; part: Part }) {
  return (
    <Suspense fallback={<NavLinksBase onNavigate={onNavigate} part={part} q="" />}>
      <NavLinksWithQuery onNavigate={onNavigate} part={part} />
    </Suspense>
  );
}

/** Sidebar: workspaces on top, the ventures list (like a chat history) in the middle, settings at the bottom. */
function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <>
      <NavLinks part="workspaces" onNavigate={onNavigate} />
      <div className="h-px shrink-0 bg-line" />
      <Suspense fallback={<div className="flex-1" />}><VentureSidebar onNavigate={onNavigate} /></Suspense>
      <div className="h-px shrink-0 bg-line" />
      <NavLinks part="footer" onNavigate={onNavigate} />
    </>
  );
}

function NavLinksBase({ onNavigate, q, part }: { onNavigate?: () => void; q: string; part: Part }) {
  const path = usePathname();
  // Sub-pages (for example /validation/budget/) keep their workspace highlighted.
  const active = (href: string) => path === href || path.startsWith(`${href}/`);
  if (part === "footer") {
    return (
      <nav aria-label="Workspace settings" className="flex shrink-0 flex-col gap-0.5">
        {[{ href: "/ventures", label: "All ventures", icon: Layers }, { href: "/settings", label: "Settings", icon: Settings }].map((w) => {
          const Icon = w.icon;
          return (
            <Link key={w.href} href={`${w.href}/${q}`} onClick={onNavigate} aria-current={active(w.href) ? "page" : undefined} className={cx("flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm", active(w.href) ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}>
              <Icon size={15} aria-hidden />{w.label}
            </Link>
          );
        })}
        <div className="mt-1 flex gap-3 px-3 text-xs text-muted">
          <Link href="/methodology/" onClick={onNavigate} className="hover:text-ink">Methodology</Link>
          <Link href="/about/" onClick={onNavigate} className="hover:text-ink">About</Link>
        </div>
      </nav>
    );
  }
  return (
    <nav aria-label="Workspaces" className="flex shrink-0 flex-col gap-0.5">
      {WORKSPACES.map((w, i) => {
        const Icon = w.icon;
        const on = active(w.href);
        return (
          <Link key={w.href} href={`${w.href}/${q}`} onClick={onNavigate} aria-current={on ? "page" : undefined}
            className={cx("group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors", on ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface hover:text-ink")}>
            <span aria-hidden className={cx("absolute inset-y-2 left-0 w-[3px] rounded-full bg-amber transition-transform duration-200", on ? "scale-y-100" : "scale-y-0")} />
            <span className="font-mono text-[0.65rem] text-faint">{String(i + 1).padStart(2, "0")}</span>
            <Icon size={17} aria-hidden className={on ? "text-amber" : "text-muted group-hover:text-ink-2"} />
            <span className="font-medium">{w.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-3 py-1">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
        <rect x="1" y="1" width="30" height="30" rx="9" fill="none" stroke="var(--amber)" strokeWidth="1.5" />
        <path d="M8 21 L13 11 L18 18 L24 9" fill="none" stroke="var(--amber)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="24" cy="9" r="2" fill="var(--mineral)" />
      </svg>
      <span className="leading-none">
        <span className="block font-display text-[1.05rem] font-semibold text-ink">Venture Decision OS</span>
        <span className="block font-mono text-[0.6rem] tracking-[0.18em] text-muted uppercase">evidence first</span>
      </span>
    </Link>
  );
}

function Chrome({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { theme, toggle } = useTheme();
  const path = usePathname();
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only z-50 rounded bg-amber px-3 py-2 text-amber-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <div data-print-hide><ModeBanner /></div>
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-dvh w-[272px] shrink-0 flex-col gap-3 border-r border-line bg-bg-2/60 px-3 py-4 backdrop-blur lg:flex" data-print-hide>
          <Brand />
          <SidebarBody />
        </aside>
        <LazyMotion features={() => import("./motion-features").then((r) => r.default)} strict>
        <AnimatePresence>
          {open ? (
            <m.div className="fixed inset-0 z-40 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
              <m.aside role="dialog" aria-modal="true" aria-label="Navigation" className="absolute inset-y-0 left-0 flex w-[290px] flex-col gap-3 border-r border-line bg-bg px-3 py-4" initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
                <div className="flex items-center justify-between"><Brand /><button type="button" className="btn px-2!" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={16} /></button></div>
                <SidebarBody onNavigate={() => setOpen(false)} />
              </m.aside>
            </m.div>
          ) : null}
        </AnimatePresence>
        </LazyMotion>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-bg/80 px-4 py-2.5 backdrop-blur md:px-8" data-print-hide>
            <button type="button" className="btn px-2! lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}><Menu size={16} /></button>
            <Suspense fallback={<div className="h-9 w-48 rounded-lg bg-surface-2" aria-hidden />}><VenturePicker /></Suspense>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" className="btn px-2!" onClick={toggle} aria-label={theme === "ink" ? "Switch to light theme" : "Switch to dark theme"}>
                {theme === "ink" ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
              </button>
            </div>
          </header>
          {/* CSS-only entrance (transform, not opacity) so the largest paint never waits for JavaScript. */}
          <main id="main" key={path} tabIndex={-1} className="page-enter mx-auto min-h-dvh w-full max-w-[1400px] flex-1 px-4 py-8 outline-none md:px-8">
            {children}
          </main>
          <footer className="border-t border-line px-4 py-4 text-xs text-muted md:px-8" data-print-hide>
            Fictional demo ventures. Official indicators are cited with their period and source. Not financial, legal or investment advice.
          </footer>
        </div>
      </div>
      <Suspense fallback={null}><LazyDrawer /></Suspense>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return <Chrome>{children}</Chrome>;
}
