import Link from "next/link";
import { UserBadges } from "@/components/manage/badges";
import { UserSectionsNav } from "@/components/manage/user-sections-nav";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";

export default async function UserLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  const kinds = new Set(detail.restrictions.map((r) => r.kind));
  return (
    <div>
      <Link href="/manage/users" className="text-sm text-muted-foreground hover:text-foreground">← All users</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold" data-testid="user-name">{detail.name}</h1>
        <UserBadges
          row={{
            role: detail.role,
            isSample: detail.isSample,
            suspended: kinds.has("SUSPENDED"),
            withdrawalsLocked: kinds.has("WITHDRAWALS_LOCKED"),
            tradingLocked: kinds.has("TRADING_LOCKED"),
          }}
        />
      </div>
      <p className="text-sm text-muted-foreground">{detail.email}</p>
      <div className="mt-6 flex flex-col gap-6 md:flex-row">
        <UserSectionsNav id={id} />
        <div className="min-w-0 max-w-2xl flex-1">{children}</div>
      </div>
    </div>
  );
}
