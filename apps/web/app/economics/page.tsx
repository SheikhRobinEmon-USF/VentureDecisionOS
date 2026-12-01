import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { EconomicsHeader, EconomicsWorkspace } from "@/components/workspaces/economics";

export const metadata: Metadata = { title: "Economics Lab" };

export default function Page() {
  return <div className="space-y-6"><EconomicsHeader /><ClientPage><EconomicsWorkspace /></ClientPage></div>;
}
