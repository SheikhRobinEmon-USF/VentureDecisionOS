export type AppMode = "local" | "demo";
export const APP_MODE: AppMode = process.env.NEXT_PUBLIC_APP_MODE === "demo" ? "demo" : "local";
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
// Demo mode never talks to a backend: the API base is ignored entirely when APP_MODE is demo.
export const API_BASE = APP_MODE === "local" ? (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000") : "";
export const asset = (p: string) => `${BASE_PATH}${p}`;
