import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ValidationWorkspace } from "@/components/workspaces/validation";

export const metadata: Metadata = { title: "Validation & Forecasts" };

export default function Page() {
  return <ClientPage><ValidationWorkspace /></ClientPage>;
}
