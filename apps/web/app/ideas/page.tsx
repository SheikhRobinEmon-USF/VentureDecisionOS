import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { IdeasWorkspace } from "@/components/workspaces/ideas";

export const metadata: Metadata = { title: "Idea Discovery" };

export default function Page() {
  return <ClientPage><IdeasWorkspace /></ClientPage>;
}
