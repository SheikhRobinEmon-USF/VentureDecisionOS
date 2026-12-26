import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ValidationHeader, ValidationWorkspace } from "@/components/workspaces/validation";

export const metadata: Metadata = { title: "Validation & Forecasts" };

export default function Page() {
  return <div className="space-y-6"><ValidationHeader /><ClientPage><ValidationWorkspace /></ClientPage></div>;
}
