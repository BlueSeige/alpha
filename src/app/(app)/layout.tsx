import { AppShell } from "@/components/shell/app-shell";
import { getAccountBalances } from "@/lib/balances";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { getAccountSummary } from "@/lib/summary";
import { toShellUser } from "@/lib/user-display";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [mode, balances, summary] = await Promise.all([
    getAccountMode(),
    getAccountBalances(user.id),
    getAccountSummary(user.id),
  ]);
  return (
    <AppShell user={toShellUser(user)} mode={mode} balances={balances} summary={summary}>
      {children}
    </AppShell>
  );
}
