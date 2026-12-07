export const ROLES = ["USER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const VERIFICATION_STATUSES = ["UNVERIFIED", "PENDING", "VERIFIED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const PLANS = ["STARTER", "PRIME"] as const;
export type Plan = (typeof PLANS)[number];

function pick<T extends readonly string[]>(values: T, value: unknown, fallback: T[number]): T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as T[number])
    : fallback;
}

export const toRole = (value: unknown): Role => pick(ROLES, value, "USER");
export const toVerificationStatus = (value: unknown): VerificationStatus =>
  pick(VERIFICATION_STATUSES, value, "UNVERIFIED");
export const toPlan = (value: unknown): Plan => pick(PLANS, value, "STARTER");

export function isAdmin(role: unknown): boolean {
  return role === "ADMIN";
}
