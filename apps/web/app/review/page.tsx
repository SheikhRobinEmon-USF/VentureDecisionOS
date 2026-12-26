import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ReviewHeader, ReviewWorkspace } from "@/components/workspaces/review";

export const metadata: Metadata = { title: "AI Review Board" };

export default function Page() {
  return <div className="space-y-6"><ReviewHeader /><ClientPage><ReviewWorkspace /></ClientPage></div>;
}
