"use client";
import { CircleAlert, CircleCheck, CircleDashed, FlaskConical, RotateCcw, Ban } from "lucide-react";
import { cx } from "../ui";

const MAP: Record<string, { cls: string; icon: React.ReactNode; label: string }> = {
  BUILD: { cls: "bg-verified-soft text-verified border-verified/40", icon: <CircleCheck size={15} aria-hidden />, label: "Build" },
  EXPERIMENT: { cls: "bg-amber-soft text-amber border-amber/40", icon: <FlaskConical size={15} aria-hidden />, label: "Experiment" },
  PIVOT: { cls: "bg-hypothesis-soft text-hypothesis border-hypothesis/40", icon: <RotateCcw size={15} aria-hidden />, label: "Pivot" },
  STOP: { cls: "bg-contradicted-soft text-contradicted border-contradicted/40", icon: <Ban size={15} aria-hidden />, label: "Stop" },
  INSUFFICIENT_EVIDENCE: { cls: "bg-missing-soft text-ink-2 border-line-strong", icon: <CircleDashed size={15} aria-hidden />, label: "Insufficient evidence" },
};

export function DecisionBadge({ d, large }: { d: string; large?: boolean }) {
  const m = MAP[d] ?? { cls: "", icon: <CircleAlert size={15} aria-hidden />, label: d };
  return <span className={cx("inline-flex items-center gap-1.5 rounded-lg border font-semibold", large ? "px-3 py-1.5 text-lg" : "px-2 py-0.5 text-sm", m.cls)}>{m.icon}<span className="font-mono tracking-wide uppercase">{m.label}</span></span>;
}
