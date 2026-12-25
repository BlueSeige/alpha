import { Eye, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { UserBadges } from "@/components/manage/badges";
import { Pager } from "@/components/manage/pager";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { oneOf } from "@/lib/admin/form";
import { listUsers, type UserFilters } from "@/lib/admin/users";
import { prisma } from "@/lib/db";
import { VERIFICATION_STATUSES } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Users" };
const KINDS = ["SUSPENDED", "WITHDRAWALS_LOCKED", "TRADING_LOCKED"] as const;

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const filters: UserFilters = {
    search: sp.q,
    status: oneOf(sp.status, KINDS),
    verification: oneOf(sp.verification, VERIFICATION_STATUSES),
    sample: sp.sample === "1" ? true : sp.sample === "0" ? false : undefined,
    page: Number(sp.page) || 1,
  };
  const { rows, total, page, pages } = await listUsers(prisma, admin.id, filters);
  const keep = new URLSearchParams();
  for (const key of ["q", "status", "verification", "sample"]) if (sp[key]) keep.set(key, sp[key]!);
  const href = (p: number) => `/manage/users?${new URLSearchParams({ ...Object.fromEntries(keep), page: String(p) })}`;
  const select = "h-11 rounded-lg border border-input bg-background px-3 text-sm";

  return (
    <section>
      <h1 className="text-xl font-semibold">Users</h1>
      <form method="get" className="mt-4 flex flex-wrap gap-3">
        <input name="q" defaultValue={sp.q} aria-label="Search users" placeholder="Search by name or email" className="h-11 min-w-64 flex-1 rounded-lg border border-input bg-background px-3 text-sm" />
        <select name="status" defaultValue={sp.status ?? ""} aria-label="Restriction" className={select}>
          <option value="">Any status</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="WITHDRAWALS_LOCKED">Withdrawals locked</option>
          <option value="TRADING_LOCKED">Trading locked</option>
        </select>
        <select name="verification" defaultValue={sp.verification ?? ""} aria-label="Verification" className={select}>
          <option value="">Any verification</option>
          {VERIFICATION_STATUSES.map((s) => (
            <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>
          ))}
        </select>
        <select name="sample" defaultValue={sp.sample ?? ""} aria-label="Sample data" className={select}>
          <option value="">All users</option>
          <option value="1">Sample only</option>
          <option value="0">Hide sample</option>
        </select>
        <Button type="submit" size="lg" className="h-11 px-5">Search</Button>
      </form>

      <p className="mt-4 text-sm text-muted-foreground">{total} user{total === 1 ? "" : "s"}</p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm" data-testid="users-table">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Country</th>
              <th className="px-4 py-3 font-medium">Verification</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Real account</th>
              <th className="px-4 py-3 font-medium">Joined</th>
              <th className="px-4 py-3 text-right font-medium">View as</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-4 py-3">
                  <Link href={`/manage/users/${row.id}`} className="font-medium text-primary hover:underline">{row.name}</Link>
                  <div className="text-xs text-muted-foreground">{row.email}</div>
                </td>
                <td className="px-4 py-3">{row.country}</td>
                <td className="px-4 py-3">{row.verificationStatus[0] + row.verificationStatus.slice(1).toLowerCase()}</td>
                <td className="px-4 py-3"><UserBadges row={row} /></td>
                <td className="px-4 py-3 text-right tabular-nums">{formatUsd(row.realValueUsd)}</td>
                <td className="px-4 py-3 text-muted-foreground">{formatDateTime(row.createdAt)}</td>
                <td className="px-4 py-3 text-right">
                  <Button asChild variant="ghost" size="icon" className="size-9">
                    <Link href={`/view/${row.id}/dashboard`} aria-label={`View ${row.name} as user`} title="View as user (read-only)">
                      <Eye className="size-4" />
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7}><EmptyState icon={SearchX} title="No users match" description="Try a different name or email." /></td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={href} />
    </section>
  );
}
