import { ScrollText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import { Pager } from "@/components/manage/pager";
import { Button } from "@/components/ui/button";
import { listAudit } from "@/lib/admin/audit-read";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Audit log" };

const parseDate = (value: string | undefined, endOfDay = false) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const { rows, total, page, pages } = await listAudit(prisma, admin.id, {
    actorId: sp.actor || undefined,
    userId: sp.user || undefined,
    action: sp.action || undefined,
    from: parseDate(sp.from),
    to: parseDate(sp.to, true),
    page: Number(sp.page) || 1,
  });
  const keep = new URLSearchParams();
  for (const k of ["actor", "user", "action", "from", "to"]) if (sp[k]) keep.set(k, sp[k]!);
  const href = (p: number) => `/manage/audit?${new URLSearchParams({ ...Object.fromEntries(keep), page: String(p) })}`;
  const input = "h-11 rounded-lg border border-input bg-background px-3 text-sm";
  return (
    <section>
      <h1 className="text-xl font-semibold">Audit log</h1>
      <p className="mt-1 text-sm text-muted-foreground">Every admin action, newest first. Entries cannot be changed or deleted.</p>
      <form method="get" className="mt-4 flex flex-wrap gap-3">
        <input name="action" defaultValue={sp.action} aria-label="Action" placeholder="Action, e.g. balance.credit" className={input} />
        <input name="user" defaultValue={sp.user} aria-label="User id" placeholder="User id" className={input} />
        <input name="actor" defaultValue={sp.actor} aria-label="Admin id" placeholder="Admin id" className={input} />
        <input name="from" type="date" defaultValue={sp.from} aria-label="From" className={input} />
        <input name="to" type="date" defaultValue={sp.to} aria-label="To" className={input} />
        <Button type="submit" size="lg" className="h-11 px-5">Filter</Button>
      </form>
      <p className="mt-4 text-sm text-muted-foreground">{total} entr{total === 1 ? "y" : "ies"}</p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm" data-testid="audit-table">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Admin</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                <td className="px-4 py-3">{r.actorName ?? "—"}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.action}</td>
                <td className="px-4 py-3">{r.userName ?? "—"}</td>
                <td className="px-4 py-3">
                  <details>
                    <summary className="cursor-pointer text-primary">Show</summary>
                    <pre className="mt-2 max-w-md overflow-x-auto whitespace-pre-wrap rounded-lg bg-background p-2 text-xs">{JSON.stringify(r.meta, null, 2)}</pre>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5}><EmptyState icon={ScrollText} title="Nothing recorded yet" /></td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={href} />
    </section>
  );
}
