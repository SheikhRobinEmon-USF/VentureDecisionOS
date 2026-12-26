/**
 * Validation dependency planner. TypeScript twin of
 * apps/api/src/venture_os/services/validation_dependencies.py; tests/parity keeps both identical.
 *
 * A prerequisite is satisfied only by an upstream experiment that SUCCEEDED with a CONFIRMED outcome.
 * Cycles are rejected with the exact loop; the order is a deterministic topological order.
 */
export const DEPENDENCY_PLANNER_VERSION = "validation-dependencies-1.0.0";
const NOT_STARTED = ["PROPOSED", "PLANNED"];
const EXECUTION = ["RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE"];
const CLOSED = ["FAILED", "INCONCLUSIVE", "ABANDONED"];
export const MAX_PREREQUISITES = 10;

export class DependencyError extends Error {}
export class PrerequisiteUnmet extends Error {
  constructor(message: string, public unmet: string[]) { super(message); }
}

export interface DependencyExperiment {
  id: string; title?: string; hypothesis?: string | null; status: string; outcome_status?: string | null;
  prerequisite_ids?: string[]; created_at?: string;
  start_check?: { prerequisite_ids: string[]; prerequisites_satisfied: boolean } | null;
}
export type DependencyState = "SATISFIED" | "RUNNING" | "AWAITING_CONFIRMATION" | "CLOSED" | "BLOCKED" | "WAITING" | "READY";
export interface DependencyItem {
  id: string; title: string; hypothesis: string | null; status: string; outcome_status: string | null;
  prerequisite_ids: string[]; dependent_ids: string[]; stage: number; state: DependencyState; reason: string;
  unmet_prerequisite_ids: string[]; started_with_prerequisites: boolean | null;
}
export interface DependencyPlan {
  planner_version: string; order: string[]; stages: number; items: DependencyItem[]; edges: [string, string][];
  ready: string[]; next: { id: string; title: string; stage: number } | null;
  kpi: { executed: number; recorded: number; with_prerequisites_satisfied: number; unrecorded: number; ratio: string | null };
  rule: string;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const keyCmp = (a: DependencyExperiment, b: DependencyExperiment) => cmp(a.created_at ?? "", b.created_at ?? "") || cmp(a.id, b.id);
const prereqs = (e: DependencyExperiment) => [...(e.prerequisite_ids ?? [])];
export const isSatisfied = (e: DependencyExperiment) => e.status === "SUCCEEDED" && e.outcome_status === "CONFIRMED";

export function findCycle(experiments: DependencyExperiment[]): string[] | null {
  const ids = new Set(experiments.map((e) => e.id));
  const graph = new Map(experiments.map((e) => [e.id, prereqs(e).filter((p) => ids.has(p)).sort(cmp)]));
  const color = new Map<string, number>();
  const stack: string[] = [];
  const visit = (node: string): string[] | null => {
    color.set(node, 1); stack.push(node);
    for (const next of graph.get(node)!) {
      if (color.get(next) === 1) {
        let loop = stack.slice(stack.indexOf(next));
        const min = [...loop].sort(cmp)[0];
        const i = loop.indexOf(min);
        loop = [...loop.slice(i), ...loop.slice(0, i)];
        return [...loop, loop[0]];
      }
      if (!color.has(next)) { const found = visit(next); if (found) return found; }
    }
    stack.pop(); color.set(node, 2);
    return null;
  };
  for (const node of [...graph.keys()].sort(cmp)) if (!color.has(node)) { const found = visit(node); if (found) return found; }
  return null;
}

export function validateDependencyGraph(experiments: DependencyExperiment[]): void {
  const ids = new Set(experiments.map((e) => e.id));
  for (const e of [...experiments].sort((a, b) => cmp(a.id, b.id))) {
    const pre = prereqs(e);
    if (pre.length > MAX_PREREQUISITES) throw new DependencyError(`${e.id}: at most ${MAX_PREREQUISITES} prerequisites`);
    if (new Set(pre).size !== pre.length) throw new DependencyError(`${e.id}: a prerequisite is listed twice`);
    if (pre.includes(e.id)) throw new DependencyError(`${e.id}: an experiment cannot depend on itself`);
    const unknown = pre.filter((p) => !ids.has(p)).sort(cmp);
    if (unknown.length) throw new DependencyError(`${e.id}: unknown prerequisite ${unknown.join(", ")} (must be an experiment in the same venture)`);
  }
  const loop = findCycle(experiments);
  if (loop) throw new DependencyError(`circular dependency: ${loop.join(" -> ")}`);
}

/** Throws PrerequisiteUnmet when a not-started test would start without its evidence; returns the start record. */
export function checkTransition(experiments: DependencyExperiment[], id: string, newStatus: string): DependencyExperiment["start_check"] {
  const byId = new Map(experiments.map((e) => [e.id, e]));
  const current = byId.get(id)!.status;
  if (!NOT_STARTED.includes(current) || !EXECUTION.includes(newStatus)) return null;
  const unmet = prereqs(byId.get(id)!).filter((p) => !isSatisfied(byId.get(p)!));
  if (unmet.length) {
    const detail = unmet.map((p) => { const s = byId.get(p)!.status; return `${p} is ${s}${s !== "SUCCEEDED" ? "" : " without a CONFIRMED outcome"}`; }).join(", ");
    throw new PrerequisiteUnmet(`cannot start ${id}: prerequisite evidence missing (${detail}); a prerequisite needs SUCCEEDED with a CONFIRMED outcome`, unmet);
  }
  return { prerequisite_ids: prereqs(byId.get(id)!), prerequisites_satisfied: true };
}

function ratio(part: number, whole: number): string {
  const q = Math.floor((part * 10000) / whole);
  return `${Math.floor(q / 10000)}.${String(q % 10000).padStart(4, "0")}`;
}

export function planDependencies(experiments: DependencyExperiment[]): DependencyPlan {
  validateDependencyGraph(experiments);
  const byId = new Map(experiments.map((e) => [e.id, e]));
  const dependents = new Map<string, string[]>(experiments.map((e) => [e.id, []]));
  const indegree = new Map(experiments.map((e) => [e.id, prereqs(e).length]));
  for (const e of experiments) for (const p of prereqs(e)) dependents.get(p)!.push(e.id);
  const available = experiments.filter((e) => indegree.get(e.id) === 0);
  const order: string[] = [];
  while (available.length) {
    available.sort(keyCmp);
    const node = available.shift()!;
    order.push(node.id);
    for (const d of dependents.get(node.id)!) {
      indegree.set(d, indegree.get(d)! - 1);
      if (indegree.get(d) === 0) available.push(byId.get(d)!);
    }
  }
  const stage = new Map<string, number>(), state = new Map<string, DependencyState>();
  const items: DependencyItem[] = [];
  for (const id of order) {
    const e = byId.get(id)!;
    const pre = prereqs(e);
    stage.set(id, 1 + Math.max(0, ...pre.map((p) => stage.get(p)!)));
    const unmet = pre.filter((p) => !isSatisfied(byId.get(p)!));
    const blockers = unmet.filter((p) => ["CLOSED", "BLOCKED"].includes(state.get(p)!));
    let s: DependencyState, reason: string;
    if (isSatisfied(e)) { s = "SATISFIED"; reason = "succeeded with a confirmed outcome; evidence for dependent tests"; }
    else if (e.status === "RUNNING") { s = "RUNNING"; reason = "in progress"; }
    else if (e.status === "SUCCEEDED") { s = "AWAITING_CONFIRMATION"; reason = "succeeded but the outcome is not CONFIRMED, so it does not satisfy dependents yet"; }
    else if (CLOSED.includes(e.status)) { s = "CLOSED"; reason = `${e.status.toLowerCase()} without confirmed evidence; dependents cannot rely on it`; }
    else if (blockers.length) { s = "BLOCKED"; reason = `upstream ${blockers.join(", ")} closed without confirmed evidence; revisit the plan`; }
    else if (unmet.length) { s = "WAITING"; reason = `waiting for ${unmet.join(", ")}`; }
    else { s = "READY"; reason = pre.length ? "all prerequisites satisfied" : "no prerequisites"; }
    state.set(id, s);
    items.push({
      id, title: e.title || id, hypothesis: e.hypothesis || null, status: e.status, outcome_status: e.outcome_status ?? null,
      prerequisite_ids: pre, dependent_ids: [...dependents.get(id)!].sort((a, b) => keyCmp(byId.get(a)!, byId.get(b)!)),
      stage: stage.get(id)!, state: s, reason, unmet_prerequisite_ids: unmet,
      started_with_prerequisites: e.start_check ? Boolean(e.start_check.prerequisites_satisfied) : null,
    });
  }
  const ready = items.filter((i) => i.state === "READY").map((i) => i.id);
  const next = items.find((i) => i.state === "READY" && i.status === "PLANNED") ?? items.find((i) => i.state === "READY") ?? null;
  const executed = items.filter((i) => EXECUTION.includes(i.status));
  const recorded = executed.filter((i) => i.started_with_prerequisites !== null);
  const ok = recorded.filter((i) => i.started_with_prerequisites).length;
  return {
    planner_version: DEPENDENCY_PLANNER_VERSION, order, stages: Math.max(0, ...stage.values()), items,
    edges: items.flatMap((i) => i.prerequisite_ids.map((p) => [p, i.id] as [string, string])),
    ready, next: next ? { id: next.id, title: next.title, stage: next.stage } : null,
    kpi: { executed: executed.length, recorded: recorded.length, with_prerequisites_satisfied: ok, unrecorded: executed.length - recorded.length, ratio: recorded.length ? ratio(ok, recorded.length) : null },
    rule: "A prerequisite is satisfied only by an upstream experiment that SUCCEEDED with a CONFIRMED outcome.",
  };
}
