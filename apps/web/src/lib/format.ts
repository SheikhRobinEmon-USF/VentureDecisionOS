import { D } from "@vdos/domain";

const groups = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** Format a decimal string without converting through binary floating point. */
export function fmtNum(value: string | null | undefined, dp = 0): string {
  if (value === null || value === undefined || value === "") return "missing";
  const d = new D(value).toDecimalPlaces(dp, D.ROUND_HALF_EVEN);
  const [i, f] = d.abs().toFixed(dp).split(".");
  return `${d.isNeg() ? "-" : ""}${groups(i)}${f ? `.${f}` : ""}`;
}
export function fmtMoney(value: string | null | undefined, currency: string, dp = 0): string {
  if (value === null || value === undefined || value === "") return "missing";
  const sym = currency === "USD" ? "$" : currency === "BDT" ? "৳" : `${currency} `;
  const n = fmtNum(value, dp);
  return n.startsWith("-") ? `-${sym}${n.slice(1)}` : `${sym}${n}`;
}
export const fmtPct = (ratio: string | null | undefined, dp = 1) => (ratio == null ? "n/a" : `${fmtNum(new D(ratio).times(100).toFixed(), dp)}%`);
export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 10);
};
export const short = (s: string, n = 10) => (s.length > n ? `${s.slice(0, n)}…` : s);
export const human = (code: string) => code.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
