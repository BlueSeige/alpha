"use client";

import { Loader2, Search, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { claimReferralAction } from "@/actions/referrals";
import { CopyField } from "@/components/transfers/copy-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { SuccessCheck } from "@/components/ui/success-check";
import { formatUsd } from "@/lib/admin/format";
import { toastResult } from "@/lib/toast";
import { planLabel } from "@/lib/user-display";
import type { ReferralsView } from "@/lib/referrals";

type Props = { view: ReferralsView; link: string; ratePct: string; search: string };

function ClaimBox({ balanceUsd }: { balanceUsd: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const empty = Number(balanceUsd) <= 0;

  // The tick settles away after a moment; the toast and the new balance remain.
  useEffect(() => {
    if (!result?.ok) return;
    const timer = setTimeout(() => setResult(null), 3200);
    return () => clearTimeout(timer);
  }, [result]);

  function claim() {
    startTransition(async () => {
      try {
        const outcome = await claimReferralAction();
        toastResult(outcome, { title: outcome.ok ? "Referral rewards claimed" : "Could not claim", errorTitle: "Could not claim" });
        setResult(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
        if (outcome.ok) router.refresh();
      } catch (error) {
        console.error("Claim failed", error);
        const text = "Could not send the request. Check your connection and try again.";
        toastResult({ ok: false, error: text }, { errorTitle: "Could not claim" });
        setResult({ ok: false, text });
      }
    });
  }

  return (
    <div>
      <div className="flex items-stretch gap-2">
        <p className="flex h-12 flex-1 items-center rounded-xl bg-secondary/60 px-4 text-lg font-semibold" data-testid="referral-balance">
          <HideableAmount>{formatUsd(balanceUsd)}</HideableAmount>
        </p>
        <Button type="button" size="lg" variant="secondary" className="h-12 px-5 font-semibold uppercase tracking-wide" disabled={pending || empty} onClick={claim} data-testid="claim-referral">
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {pending ? "Working…" : "Claim"}
        </Button>
      </div>
      {result?.ok && (
        <div role="status" className="mt-3 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <SuccessCheck className="size-9 shrink-0 text-emerald-400" />
          <span>{result.text}</span>
        </div>
      )}
      {result && !result.ok && <FormError className="mt-3">{result.text}</FormError>}
    </div>
  );
}

export function ReferralsPanel({ view, link, ratePct, search }: Props) {
  const noop = () => {};
  return (
    <div className="mx-auto max-w-xl space-y-6 rounded-2xl border border-border bg-card p-6" data-testid="referrals-panel">
      <h1 className="text-xl font-semibold">Referral program</h1>
      <p className="text-sm text-muted-foreground">
        Invite friends with your referral code. Whenever a friend you invited subscribes to a plan, you earn {ratePct}% of the plan price as a
        referral reward. Rewards collect in your referral balance until you claim them into your live USD balance.
      </p>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Your referral balance</h2>
        <ClaimBox balanceUsd={view.balanceUsd} />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Your referral code</h2>
        <CopyField label="referral code" value={view.code} onCopied={noop} />
        <h2 className="pt-2 text-sm font-semibold">Your invite link</h2>
        <CopyField label="invite link" value={link} onCopied={noop} />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Statistics</h2>
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-muted-foreground">Friends invited</dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="referral-invited">{view.invited}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Rewards claimed</dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="referral-claimed"><HideableAmount>{formatUsd(view.claimedUsd)}</HideableAmount></dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Referrals</h2>
        <form method="get" action="/earn/referrals" role="search" className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={search}
            maxLength={40}
            placeholder="Search for a referral"
            aria-label="Search for a referral"
            className="h-11 w-full rounded-xl bg-secondary/60 pl-10 pr-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </form>
        {view.referrals.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-muted-foreground" data-testid="referrals-empty">
            <Users className="size-10" aria-hidden />
            <p>{search ? "No referrals match your search." : "No referrals yet."}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border text-sm" data-testid="referrals-list">
            {view.referrals.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="font-medium">{row.name}</span>
                <span className="text-muted-foreground">
                  Joined {row.joinedAt.toISOString().slice(0, 10)} · {planLabel(row.plan)} · referred {row.referredCount}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
