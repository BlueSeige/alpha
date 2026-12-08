import { StatusPill } from "@/components/ui/status-pill";
import { Layers } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { closePositionEarlyAction } from "@/actions/admin/earn";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime } from "@/lib/admin/format";
import { oneOf } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { listEarnPositions } from "@/lib/earn/admin";
import { EARN_KIND_INFO, EARN_KINDS, POSITION_STATUS_LABEL, parseEarnKind } from "@/lib/earn/labels";
import { requireAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Earn positions" };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function EarnPositionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const query = await searchParams;
  const kind = parseEarnKind(one(query.kind));
  const status = oneOf(one(query.status), ["ACTIVE", "CLOSED"] as const);
  const search = (one(query.q) ?? "").trim();
  const positions = await listEarnPositions(prisma, admin.id, { kind, status, search });
  const href = (next: { kind?: string; status?: string }) => {
    const params = new URLSearchParams();
    const k = "kind" in next ? next.kind : kind;
    const s = "status" in next ? next.status : status;
    if (k) params.set("kind", k);
    if (s) params.set("status", s);
    if (search) params.set("q", search);
    const text = params.toString();
    return text ? `/manage/earn/positions?${text}` : "/manage/earn/positions";
  };
  const chip = (active: boolean) => cn("rounded-lg px-3 py-1.5 text-sm", active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground");

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Earn positions</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Every stake, mining contract, investment and copy of every user. Closing one early returns the principal without a return; matured positions pay themselves.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ kind: undefined })} className={chip(!kind)}>All types</Link>
        {EARN_KINDS.map((k) => <Link key={k} href={href({ kind: k })} className={chip(kind === k)}>{EARN_KIND_INFO[k].label}</Link>)}
        <span className="mx-2 text-muted-foreground">|</span>
        <Link href={href({ status: undefined })} className={chip(!status)}>Any status</Link>
        {(["ACTIVE", "CLOSED"] as const).map((s) => <Link key={s} href={href({ status: s })} className={chip(status === s)}>{POSITION_STATUS_LABEL[s]}</Link>)}
        <form className="ml-auto flex gap-2" action="/manage/earn/positions">
          {kind && <input type="hidden" name="kind" value={kind} />}
          {status && <input type="hidden" name="status" value={status} />}
          <input name="q" defaultValue={search} placeholder="Name, email or reference" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
          <button type="submit" className="h-9 rounded-lg bg-secondary px-3 text-sm">Search</button>
        </form>
      </div>
      <div className="relative overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm" data-testid="earn-positions">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-4 font-medium">Reference</th>
              <th className="p-4 font-medium">User</th>
              <th className="p-4 font-medium">Product</th>
              <th className="p-4 font-medium">Amount</th>
              <th className="p-4 font-medium">Return</th>
              <th className="p-4 font-medium">Ends</th>
              <th className="p-4 font-medium">Status</th>
              <th className="p-4"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.id} data-testid={`earn-position-${p.reference}`} className="border-t border-border">
                <td className="p-4 font-mono text-xs">{p.reference}</td>
                <td className="p-4">
                  <Link href={`/manage/users/${p.userId}`} className="text-primary hover:underline">{p.userName}</Link>
                  <p className="text-xs text-muted-foreground">{p.userEmail} · {p.mode === "REAL" ? "Real" : "Demo"}</p>
                </td>
                <td className="p-4">{p.productName} <span className="text-xs text-muted-foreground">{EARN_KIND_INFO[p.kind].label}</span></td>
                <td className="p-4 tabular-nums">{p.principal} {p.assetSymbol}</td>
                <td className="p-4 tabular-nums">{p.status === "CLOSED" ? `${p.payout} paid${p.closedByAdmin ? " (admin)" : ""}` : `${p.roiPct}%`}</td>
                <td className="p-4 whitespace-nowrap text-muted-foreground">{p.maturesAt ? formatDateTime(p.maturesAt) : "-"}</td>
                <td className="p-4"><StatusPill status={p.status} label={POSITION_STATUS_LABEL[p.status]} /></td>
                <td className="w-44 p-4">
                  {p.status === "ACTIVE" && (
                    <ActionDialog
                      trigger="Close early"
                      triggerVariant="destructive"
                      title={`Close ${p.reference} early`}
                      description={`${p.principal} ${p.assetSymbol} goes back to the user's available balance with no return, and the user is notified.`}
                      action={closePositionEarlyAction}
                      submitLabel="Close position"
                      variant="destructive"
                    >
                      <input type="hidden" name="positionId" value={p.id} />
                      <TextareaField label="Reason" name="reason" required maxLength={500} />
                    </ActionDialog>
                  )}
                </td>
              </tr>
            ))}
            {positions.length === 0 && <tr><td colSpan={8}><EmptyState icon={Layers} title="No positions found" /></td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
