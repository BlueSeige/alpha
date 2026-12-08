import { Notice } from "@/components/ui/notice";
import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { AddWalletForm, RemoveWalletForm } from "@/components/services/connect-wallet-forms";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { NETWORKS } from "@/lib/wallets/networks";
import { listMyConnectedWallets, MAX_CONNECTED_WALLETS } from "@/lib/wallets/connected";

export const metadata: Metadata = { title: "Connect wallet" };

export default async function Page() {
  const user = await requireUser();
  const wallets = await listMyConnectedWallets(prisma, user.id);
  const full = wallets.length >= MAX_CONNECTED_WALLETS;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Connect wallet</h1>
        <p className="mt-1 text-sm text-muted-foreground">Save the public addresses of your own wallets so you can find them quickly. Up to {MAX_CONNECTED_WALLETS}.</p>
      </div>
      <div role="note" className="flex gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <p>
          Watch-only. We never ask for a recovery phrase, a private key or a signature, and connecting a wallet cannot move any funds.
          Never share a recovery phrase or private key with anyone.
        </p>
      </div>
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold">Your wallets</h2>
        {wallets.length === 0 ? (
          <EmptyState icon={Wallet} title="No wallets connected yet" description="Add a wallet below to keep an eye on it." data-testid="wallets-empty" />
        ) : (
          <ul className="mt-3 divide-y divide-border" data-testid="wallets-list">
            {wallets.map((wallet) => (
              <li key={wallet.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{wallet.label} <span className="text-xs text-muted-foreground">{NETWORKS[wallet.network].label}</span></p>
                  <p className="break-all font-mono text-xs text-muted-foreground">{wallet.address}</p>
                </div>
                <RemoveWalletForm id={wallet.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="mb-4 font-semibold">Connect a wallet</h2>
        {full && <Notice tone="warning" compact className="mb-3">You have reached the limit. Remove a wallet to add another.</Notice>}
        <AddWalletForm disabled={full} />
      </section>
    </div>
  );
}
