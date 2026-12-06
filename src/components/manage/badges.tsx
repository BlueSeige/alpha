import { Badge } from "@/components/ui/badge";
import type { UserRow } from "@/lib/admin/users";

export function UserBadges({ row }: { row: Pick<UserRow, "suspended" | "withdrawalsLocked" | "tradingLocked" | "isSample" | "role"> }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.role === "ADMIN" && <Badge variant="secondary">Admin</Badge>}
      {row.suspended ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="outline">Active</Badge>}
      {row.withdrawalsLocked && <Badge variant="destructive">Withdrawals locked</Badge>}
      {row.tradingLocked && <Badge variant="destructive">Trading locked</Badge>}
      {row.isSample && <Badge variant="secondary">Sample</Badge>}
    </span>
  );
}
