import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { SettingsWorkspace } from "@/components/workspaces/settings";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <ClientPage><SettingsWorkspace /></ClientPage>;
}
