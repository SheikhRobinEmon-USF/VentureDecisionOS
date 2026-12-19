/**
 * Illustrative planning numbers for the three fictional seed ventures. SIMULATED: these costs, hours and
 * information-value scores are made up for demonstration so the planner can be explored without typing.
 * They are not estimates of real research costs and must never be presented as such.
 */
export const BUDGET_EXAMPLE = {
  label: "SIMULATED",
  currency: "USD" as const,
  cost_limit: "1500",
  effort_hours_limit: "50",
  tests: {
    "cf-c04": { cost: "300", effort_hours: "12", value_score: "70" },
    "cf-c05": { cost: "500", effort_hours: "16", value_score: "55" },
    "cf-c06": { cost: "800", effort_hours: "20", value_score: "90" },
    "sb-c06": { cost: "250", effort_hours: "18", value_score: "65" },
    "sb-c07": { cost: "400", effort_hours: "10", value_score: "75" },
    "sb-c10": { cost: "150", effort_hours: "8", value_score: "50" },
    "ab-c06": { cost: "200", effort_hours: "15", value_score: "60" },
    "ab-c07": { cost: "600", effort_hours: "12", value_score: "80" },
    "ab-c08": { cost: "350", effort_hours: "10", value_score: "45" },
  } as Record<string, { cost: string; effort_hours: string; value_score: string }>,
};
