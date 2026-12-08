import Link from "next/link";
import { AddressTable } from "@/components/manage/address-table";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { oneOf } from "@/lib/admin/form";
import { listAddressSlots } from "@/lib/admin/wallets";
import { prisma } from "@/lib/db";
import { listConnectedWallets } from "@/lib/wallets/connected";
import { NETWORKS } from "@/lib/wallets/networks";

export default async function UserWalletsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const { admin } = await loadDetail(id);
  const slots = await listAddressSlots(prisma, admin.id, { mode, userId: id });
  const connected = await listConnectedWallets(prisma, admin.id, id);
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  return (
    <section>
      <h2 className="text-lg font-semibold">Wallet addresses</h2>
      <p className="mt-1 text-sm text-muted-foreground">The address this user is shown for each asset. Set an override to give them their own.</p>
      <div className="mt-4 flex gap-2">
        <Link className={tab("REAL")} href={`/manage/users/${id}/wallets?mode=REAL`}>Live account</Link>
        <Link className={tab("DEMO")} href={`/manage/users/${id}/wallets?mode=DEMO`}>Demo account</Link>
      </div>
      <div className="mt-4"><AddressTable slots={slots} userId={id} /></div>
      <h2 className="mt-10 text-lg font-semibold">Connected wallets</h2>
      <p className="mt-1 text-sm text-muted-foreground">Watch-only addresses the user saved themselves. Read only.</p>
      {connected.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground" data-testid="connected-wallets-empty">None connected.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border" data-testid="connected-wallets">
          {connected.map((wallet) => (
            <li key={wallet.id} className="p-3 text-sm">
              <span className="font-medium">{wallet.label}</span> <span className="text-xs text-muted-foreground">{NETWORKS[wallet.network].label}</span>
              <p className="break-all font-mono text-xs text-muted-foreground">{wallet.address}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
