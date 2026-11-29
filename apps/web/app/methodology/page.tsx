import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { Methodology } from "@/components/workspaces/static-pages";

export const metadata: Metadata = { title: "Methodology" };

export default function Page() {
  return <ClientPage><Methodology /></ClientPage>;
}
