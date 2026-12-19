import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { BudgetPlannerWorkspace } from "@/components/workspaces/budget-planner";

export const metadata: Metadata = { title: "Research budget planner" };

export default function Page() {
  return <ClientPage><BudgetPlannerWorkspace /></ClientPage>;
}
