import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { DecisionWorkspace } from "@/components/workspaces/decision";

export const metadata: Metadata = { title: "Decision Room" };

export default function Page() {
  return <ClientPage><DecisionWorkspace /></ClientPage>;
}
