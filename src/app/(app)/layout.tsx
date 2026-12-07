import { AppShell } from "@/components/shell/app-shell";
import { nextPopup, unreadCount } from "@/lib/admin/notify";
import { getAccountBalances } from "@/lib/balances";
import { prisma } from "@/lib/db";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { getAccountSummary } from "@/lib/summary";
import { toShellUser } from "@/lib/user-display";

/** The shell never fails because of notifications: a lookup error shows no badge and no pop-up. */
async function safely<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    console.error("[shell] notifications lookup failed", error);
    return fallback;
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [mode, balances, summary, unread, popup] = await Promise.all([
    getAccountMode(),
    getAccountBalances(user.id),
    getAccountSummary(user.id),
    safely(unreadCount(prisma, user.id), 0),
    // A user who turned pop-ups off still gets every notification in the bell and the list.
    user.popupNotices ? safely(nextPopup(prisma, user.id), null) : Promise.resolve(null),
  ]);
  return (
    <AppShell user={toShellUser(user)} mode={mode} balances={balances} summary={summary} unread={unread} popup={popup}>
      {children}
    </AppShell>
  );
}
