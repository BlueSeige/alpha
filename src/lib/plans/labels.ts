import { PLANS, type Plan } from "@/lib/roles";

export const isPlanCode = (value: string): value is Plan => (PLANS as readonly string[]).includes(value);

/** Admin limits for the editable plan fields. */
export const PLAN_LIMITS = { nameMax: 30, featureMax: 80, featuresMax: 8, durationMax: 365, rateMax: 50 } as const;
