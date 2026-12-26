import type { Metadata } from "next";
import { ClientPage } from "@/components/page";
import { BudgetPlannerHeader, BudgetPlannerWorkspace } from "@/components/workspaces/budget-planner";

export const metadata: Metadata = { title: "Research budget planner" };

export default function Page() {
  return <div className="space-y-6"><BudgetPlannerHeader /><ClientPage><BudgetPlannerWorkspace /></ClientPage></div>;
}
