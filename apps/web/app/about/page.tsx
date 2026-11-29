import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { About } from "@/components/workspaces/static-pages";

export const metadata: Metadata = { title: "About" };

export default function Page() {
  return <ClientPage><About /></ClientPage>;
}
