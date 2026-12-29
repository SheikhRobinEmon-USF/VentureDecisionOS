import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ResearchHeader, ResearchWorkspace } from "@/components/workspaces/research";

export const metadata: Metadata = { title: "Research Dossier" };

export default function Page() {
  return <div className="space-y-6"><ResearchHeader /><ClientPage><ResearchWorkspace /></ClientPage></div>;
}
