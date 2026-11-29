import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { VentureView } from "@/components/workspaces/ventures";

export const metadata: Metadata = { title: "Venture" };

export default function Page() {
  return <ClientPage><VentureView /></ClientPage>;
}
