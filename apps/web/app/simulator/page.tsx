import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { SimulatorWorkspace } from "@/components/workspaces/simulator";

export const metadata: Metadata = { title: "Venture Simulator" };

export default function Page() {
  return <ClientPage><SimulatorWorkspace /></ClientPage>;
}
