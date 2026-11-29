import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { VenturesWorkspace } from "@/components/workspaces/ventures";

export const metadata: Metadata = { title: "Ventures" };

export default function Page() {
  return <ClientPage><VenturesWorkspace /></ClientPage>;
}
