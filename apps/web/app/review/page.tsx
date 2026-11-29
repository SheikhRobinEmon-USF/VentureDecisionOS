import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ReviewWorkspace } from "@/components/workspaces/review";

export const metadata: Metadata = { title: "AI Review Board" };

export default function Page() {
  return <ClientPage><ReviewWorkspace /></ClientPage>;
}
