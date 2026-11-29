import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { EconomicsWorkspace } from "@/components/workspaces/economics";

export const metadata: Metadata = { title: "Economics Lab" };

export default function Page() {
  return <ClientPage><EconomicsWorkspace /></ClientPage>;
}
