import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { ConcentrationHeader, ConcentrationWorkspace } from "@/components/workspaces/concentration";

export const metadata: Metadata = { title: "Customer concentration" };

export default function Page() {
  return <div className="space-y-6"><ConcentrationHeader /><ClientPage><ConcentrationWorkspace /></ClientPage></div>;
}
