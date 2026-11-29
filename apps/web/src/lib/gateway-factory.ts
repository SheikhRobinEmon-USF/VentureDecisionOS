"use client";
import { APP_MODE } from "./config";
import type { DataGateway } from "./gateway";
import { DemoGateway } from "./demo-gateway";
import { HttpGateway } from "./http-gateway";

let instance: DataGateway | null = null;
/** Explicit factory: the build-time mode decides. There is no silent fallback from local to demo. */
export function getGateway(): DataGateway {
  instance ??= APP_MODE === "demo" ? new DemoGateway() : new HttpGateway();
  return instance;
}
