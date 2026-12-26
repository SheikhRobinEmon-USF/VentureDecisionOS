import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { DecisionHeader, DecisionWorkspace } from "@/components/workspaces/decision";

export const metadata: Metadata = { title: "Decision Room" };

export default function Page() {
  return <div className="space-y-6"><DecisionHeader /><ClientPage><DecisionWorkspace /></ClientPage></div>;
}
