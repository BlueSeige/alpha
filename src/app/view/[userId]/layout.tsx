import { loadViewSubject } from "@/app/view/[userId]/load";
import { ViewShell } from "@/components/shell/view-shell";
import { unreadCount } from "@/lib/admin/notify";
import { recordViewStart } from "@/lib/admin/view-as";
import { getAccountBalances } from "@/lib/balances";
import { prisma } from "@/lib/db";

export default async function ViewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const { admin, subject } = await loadViewSubject(userId);
  await recordViewStart(prisma, admin.id, subject.id);
  const [balances, unread] = await Promise.all([getAccountBalances(subject.id), unreadCount(prisma, subject.id)]);
  return (
    <ViewShell userId={subject.id} name={subject.name} balances={balances} unread={unread}>
      {children}
    </ViewShell>
  );
}
