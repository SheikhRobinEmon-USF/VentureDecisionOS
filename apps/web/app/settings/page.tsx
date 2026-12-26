import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { SettingsHeader, SettingsWorkspace } from "@/components/workspaces/settings";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <div className="space-y-6"><SettingsHeader /><ClientPage><SettingsWorkspace /></ClientPage></div>;
}
