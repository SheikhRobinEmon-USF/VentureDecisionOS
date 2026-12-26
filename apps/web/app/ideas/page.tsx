import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { IdeasHeader, IdeasWorkspace } from "@/components/workspaces/ideas";

export const metadata: Metadata = { title: "Idea Discovery" };

export default function Page() {
  return <div className="space-y-6"><IdeasHeader /><ClientPage><IdeasWorkspace /></ClientPage></div>;
}
