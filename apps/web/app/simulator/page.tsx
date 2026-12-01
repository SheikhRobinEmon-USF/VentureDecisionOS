import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { SimulatorHeader, SimulatorWorkspace } from "@/components/workspaces/simulator";

export const metadata: Metadata = { title: "Venture Simulator" };

export default function Page() {
  return <div className="space-y-6"><SimulatorHeader /><ClientPage><SimulatorWorkspace /></ClientPage></div>;
}
