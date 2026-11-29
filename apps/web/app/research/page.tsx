import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ResearchWorkspace } from "@/components/workspaces/research";

export const metadata: Metadata = { title: "Research Dossier" };

export default function Page() {
  return <ClientPage><ResearchWorkspace /></ClientPage>;
}
