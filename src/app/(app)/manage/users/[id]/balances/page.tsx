import { History, Wallet } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { fundUserAction } from "@/actions/admin/funding";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { oneOf } from "@/lib/admin/form";
import { getUserFinancials, listUserHistory } from "@/lib/admin/funding";
import { prisma } from "@/lib/db";

const LABEL: Record<string, string> = {
  ADMIN_ADJUSTMENT: "Admin credit or debit",
  DEMO_RESET: "Demo reset",
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  HOLD: "Hold",
  RELEASE: "Release",
  TRADE_OPEN: "Trade opened (stake locked)",
  TRADE_CLOSE: "Trade closed",
  SWAP: "Swap",
};

export default async function BalancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const mode = oneOf(sp.mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const { admin, detail } = await loadDetail(id);
  const [fin, history, assets] = await Promise.all([
    getUserFinancials(prisma, admin.id, id),
    listUserHistory(prisma, admin.id, id, mode, sp.cursor),
    prisma.asset.findMany({ where: { enabled: true }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }], select: { symbol: true, name: true } }),
  ]);
  const card = "rounded-xl border border-border bg-background p-4";
  const holdings = fin.holdings[mode];
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  const th = "px-4 py-3 font-medium";

  return (
    <section className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold">Balances</h2>
        <p className="mt-1 text-sm text-muted-foreground">Real account totals. Admin credits count toward the balance, not toward deposits.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className={card}><p className="text-xs text-muted-foreground">Total balance</p><p className="mt-1 text-xl font-semibold" data-testid="total-balance">{formatUsd(fin.real.totalValueUsd)}</p></div>
          <div className={card}><p className="text-xs text-muted-foreground">Total deposits</p><p className="mt-1 text-xl font-semibold">{formatUsd(fin.real.deposits)}</p></div>
          <div className={card}><p className="text-xs text-muted-foreground">Total withdrawals</p><p className="mt-1 text-xl font-semibold">{formatUsd(fin.real.withdrawals)}</p></div>
        </div>
      </div>

      <div>
        <h3 className="font-medium">Edit balance</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Add or remove funds, or set an exact amount. A reason is required.</p>
        <ActionForm
          action={fundUserAction}
          submitLabel="Apply"
          confirm={{ message: `Set {symbol} to exactly {amount} for ${detail.name}?`, when: { field: "action", equals: "SET" } }}
          testId="edit-balance"
        >
          <input type="hidden" name="userId" value={detail.id} />
          <SelectField label="Account type" name="mode" defaultValue={mode}>
            <option value="REAL">Live account</option>
            <option value="DEMO">Demo account</option>
          </SelectField>
          <SelectField label="Asset" name="symbol" defaultValue="USD">
            {assets.map((a) => (
              <option key={a.symbol} value={a.symbol}>{a.symbol} — {a.name}</option>
            ))}
          </SelectField>
          <SelectField label="Action" name="action" defaultValue="ADD">
            <option value="ADD">Add to balance</option>
            <option value="REMOVE">Remove from balance</option>
            <option value="SET">Set balance to</option>
          </SelectField>
          <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder="0.01" required />
          <TextareaField label="Reason" name="reason" required maxLength={500} />
        </ActionForm>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <h3 className="mr-2 font-medium">Holdings</h3>
          <Link className={tab("REAL")} href={`/manage/users/${id}/balances?mode=REAL`}>Live</Link>
          <Link className={tab("DEMO")} href={`/manage/users/${id}/balances?mode=DEMO`}>Demo</Link>
        </div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm" data-testid="holdings">
            <thead className="bg-secondary/50 text-xs text-muted-foreground">
              <tr>
                <th className={th}>Asset</th>
                <th className={`${th} text-right`}>Available</th>
                <th className={`${th} text-right`}>Locked</th>
                <th className={`${th} text-right`}>Value</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.symbol} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{h.symbol}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{h.available}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{h.locked}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatUsd(h.valueUsd)}</td>
                </tr>
              ))}
              {holdings.length === 0 && (
                <tr><td colSpan={4}><EmptyState icon={Wallet} title="No assets in this account" /></td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="font-medium">History ({mode === "REAL" ? "live" : "demo"} account)</h3>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm" data-testid="history">
            <thead className="bg-secondary/50 text-xs text-muted-foreground">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Type</th>
                <th className={th}>Asset</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {history.rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-4 py-3 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{LABEL[r.type] ?? r.type}{r.bucket === "LOCKED" ? " (locked)" : ""}</td>
                  <td className="px-4 py-3">{r.symbol}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.amount}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.reason ?? ""}</td>
                </tr>
              ))}
              {history.rows.length === 0 && (
                <tr><td colSpan={5}><EmptyState icon={History} title="No activity yet" /></td></tr>
              )}
            </tbody>
          </table>
        </div>
        {history.nextCursor && (
          <Link className="mt-3 inline-block text-sm text-primary hover:underline" href={`/manage/users/${id}/balances?mode=${mode}&cursor=${history.nextCursor}`}>
            Older entries
          </Link>
        )}
      </div>
    </section>
  );
}
