import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import {
  isAdmin,
  toPlan,
  toRole,
  toVerificationStatus,
  type Plan,
  type Role,
  type VerificationStatus,
} from "@/lib/roles";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  role: Role;
  verificationStatus: VerificationStatus;
  plan: Plan;
  accountCurrency: string;
  suspendedAt: Date | null;
  twoFactorEnabled: boolean;
  popupNotices: boolean;
};

export function toSessionUser(raw: Record<string, unknown>): SessionUser {
  return {
    id: String(raw.id),
    email: String(raw.email),
    name: String(raw.name ?? ""),
    firstName: String(raw.firstName ?? ""),
    lastName: String(raw.lastName ?? ""),
    role: toRole(raw.role),
    verificationStatus: toVerificationStatus(raw.verificationStatus),
    plan: toPlan(raw.plan),
    accountCurrency: typeof raw.accountCurrency === "string" && raw.accountCurrency ? raw.accountCurrency : "USD",
    suspendedAt: raw.suspendedAt ? new Date(raw.suspendedAt as string | Date) : null,
    twoFactorEnabled: raw.twoFactorEnabled === true,
    popupNotices: raw.popupNotices !== false,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  return toSessionUser(session.user as unknown as Record<string, unknown>);
}

/** Signed in or redirect to /login. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.suspendedAt) redirect("/suspended");
  return user;
}

/** Admin only: signed-out visitors go to /login, signed-in non-admins get a 403. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isAdmin(user.role)) forbidden();
  return user;
}

/** For /login and /register: signed-in users never see the form. */
export async function redirectIfSignedIn(to: string = "/dashboard"): Promise<void> {
  if (await getSessionUser()) redirect(to);
}
