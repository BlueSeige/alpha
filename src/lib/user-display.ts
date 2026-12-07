import type { Plan, Role, VerificationStatus } from "@/lib/roles";
import type { SessionUser } from "@/lib/session";

/** The only user fields client components in the shell receive. No email, no ids. */
export type ShellUser = Pick<
  SessionUser,
  "firstName" | "lastName" | "role" | "verificationStatus" | "plan" | "accountCurrency"
>;

export function toShellUser(user: SessionUser): ShellUser {
  const { firstName, lastName, role, verificationStatus, plan, accountCurrency } = user;
  return { firstName, lastName, role, verificationStatus, plan, accountCurrency };
}

const firstLetter = (name: string) => (Array.from(name.trim())[0] ?? "").toUpperCase();

export function initials(firstName: string, lastName: string): string {
  return `${firstLetter(firstName)}${firstLetter(lastName)}` || "?";
}

export function fullName(user: Pick<ShellUser, "firstName" | "lastName">): string {
  return `${user.firstName} ${user.lastName}`.trim() || "Account";
}

export function accountLabelFor(role: Role): string {
  return role === "ADMIN" ? "Admin account" : "Standard account";
}

export function planLabel(plan: Plan): string {
  return plan === "PRIME" ? "Prime" : "Starter";
}

export function showVerifiedBadge(status: VerificationStatus): boolean {
  return status === "VERIFIED";
}

/** Text for the notification count badge: null hides it, 100 or more shows "99+". */
export function badgeCount(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}
