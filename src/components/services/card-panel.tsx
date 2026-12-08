"use client";

import { CreditCard } from "lucide-react";
import Link from "next/link";
import { cancelMyCardAction, freezeMyCardAction, requestCardAction, unfreezeMyCardAction } from "@/actions/cards";
import { BalanceVisibilityToggle } from "@/components/dashboard/balance-visibility";
import { ActionForm } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  CARD_CVV_MASK, CARD_EXPIRY_MASK, CARD_FUNDING_NOTE, CARD_NOTICE, CARD_STATUS_LABEL, CARD_VERIFY_FIRST, formatExpiry, maskCard,
} from "@/lib/cards/labels";
import type { CardStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

/** Everything the panel needs, as plain serializable data. */
export type CardView = {
  status: CardStatus;
  holderName: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  declineReason: string | null;
  frozenByAdmin: boolean;
  requestedAt: string;
};

const STATUS_STYLE: Record<CardStatus, string> = {
  REQUESTED: "border-amber-400/50 text-amber-400",
  ACTIVE: "border-primary/60 text-primary",
  FROZEN: "border-sky-400/50 text-sky-300",
  DECLINED: "border-destructive/60 text-destructive",
  CANCELLED: "border-muted-foreground/40 text-muted-foreground",
};

function CardFace({ card }: { card: CardView }) {
  const live = card.status === "ACTIVE" || card.status === "FROZEN";
  return (
    <div className={cn("rounded-2xl border border-border bg-gradient-to-br from-secondary to-card p-5", card.status === "FROZEN" && "opacity-70")} data-testid="card-face">
      <div className="flex items-start justify-between">
        <p className="flex items-center gap-2 text-sm font-medium">
          Regular card
          <span className={cn("rounded-full border px-2 py-0.5 text-xs", STATUS_STYLE[card.status])} data-testid="card-status">{CARD_STATUS_LABEL[card.status]}</span>
        </p>
        <CreditCard className="size-4 text-muted-foreground" aria-hidden />
      </div>
      <p className="mt-6 font-mono text-lg tracking-wider" data-testid="card-number">{maskCard(live ? card.last4 : null)}</p>
      <div className="mt-6 flex items-end justify-between">
        <div className="flex gap-6 text-xs">
          <div><p className="text-muted-foreground">EXPIRY</p><p className="font-mono text-sm font-semibold">{CARD_EXPIRY_MASK}</p></div>
          <div><p className="text-muted-foreground">CVV</p><p className="font-mono text-sm font-semibold">{CARD_CVV_MASK}</p></div>
        </div>
        <span className="flex" aria-hidden>
          <span className="size-6 rounded-full bg-primary/80" />
          <span className="-ml-2.5 size-6 rounded-full bg-sky-300/70" />
        </span>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between py-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>;
}

export function CardPanel({ card, verified }: { card: CardView | null; verified: boolean }) {
  const open = card && (card.status === "REQUESTED" || card.status === "ACTIVE" || card.status === "FROZEN");
  return (
    <div className="mx-auto max-w-md space-y-6" data-testid="card-panel">
      {card ? (
        <CardFace card={card} />
      ) : (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center">
          <CreditCard className="mx-auto size-6 text-muted-foreground" aria-hidden />
          <p className="mt-2 font-medium">You do not have a card yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Request a display-only card. An administrator reviews every request.</p>
        </div>
      )}

      {card?.status === "REQUESTED" && <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">Your request is waiting for review. We will notify you when it is decided.</p>}
      {card?.status === "DECLINED" && (
        <p role="status" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">Your last request was declined{card.declineReason ? `: ${card.declineReason}` : "."} You can request a new card.</p>
      )}
      {card?.status === "FROZEN" && <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">{card.frozenByAdmin ? "An administrator froze this card. Contact support to unfreeze it." : "This card is frozen. Unfreeze it from Settings."}</p>}

      {!open && (
        <div className="space-y-2">
          <ActionForm action={requestCardAction} submitLabel="Request a card" resetOnSuccess={false} disabled={!verified} testId="request-card">{null}</ActionForm>
          {!verified && (
            <p role="status" className="text-xs text-muted-foreground" data-testid="card-verify-note">
              {CARD_VERIFY_FIRST}. <Link href="/settings/verification" className="text-primary hover:underline">Verify now</Link>
            </p>
          )}
        </div>
      )}

      {card && open && (
        <>
          <div>
            <p className="flex items-center gap-2 text-muted-foreground">Card balance <BalanceVisibilityToggle /></p>
            <p className="mt-1 text-3xl font-semibold" data-testid="card-balance">$0</p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button disabled className="rounded-full" data-testid="card-add-funds">Add funds</Button>
            <Sheet>
              <SheetTrigger asChild><Button variant="secondary" className="rounded-full">View details</Button></SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>Card details</SheetTitle>
                  <SheetDescription>{CARD_NOTICE}</SheetDescription>
                </SheetHeader>
                <dl className="mx-4 divide-y divide-border text-sm" data-testid="card-details">
                  <DetailRow label="Card holder" value={card.holderName} />
                  <DetailRow label="Card number" value={maskCard(card.status === "ACTIVE" || card.status === "FROZEN" ? card.last4 : null)} />
                  <DetailRow label="Expiry" value={formatExpiry(card.expMonth, card.expYear)} />
                  <DetailRow label="Status" value={CARD_STATUS_LABEL[card.status]} />
                  <DetailRow label="Requested" value={card.requestedAt} />
                </dl>
              </SheetContent>
            </Sheet>
            <Sheet>
              <SheetTrigger asChild><Button variant="secondary" className="rounded-full">Settings</Button></SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>Card settings</SheetTitle>
                  <SheetDescription>Freeze or cancel your card.</SheetDescription>
                </SheetHeader>
                <div className="mx-4 space-y-4">
                  {card.status === "ACTIVE" && <ActionForm action={freezeMyCardAction} submitLabel="Freeze card" variant="secondary" resetOnSuccess={false} testId="freeze-card">{null}</ActionForm>}
                  {card.status === "FROZEN" && (
                    <>
                      <ActionForm action={unfreezeMyCardAction} submitLabel="Unfreeze card" variant="secondary" resetOnSuccess={false} disabled={card.frozenByAdmin} testId="unfreeze-card">{null}</ActionForm>
                      {card.frozenByAdmin && <p className="text-xs text-muted-foreground">An administrator froze this card. Contact support to unfreeze it.</p>}
                    </>
                  )}
                  {card.status === "REQUESTED" && <p className="text-sm text-muted-foreground">You can freeze the card once it is approved.</p>}
                  <ActionForm
                    action={cancelMyCardAction}
                    submitLabel={card.status === "REQUESTED" ? "Cancel request" : "Cancel card"}
                    variant="destructive"
                    resetOnSuccess={false}
                    confirm={{ message: "This cannot be undone. You can request a new card afterwards." }}
                    testId="cancel-card"
                  >
                    {null}
                  </ActionForm>
                </div>
              </SheetContent>
            </Sheet>
          </div>
          <p className="text-xs text-muted-foreground">{CARD_FUNDING_NOTE}</p>
        </>
      )}

      <section>
        <h2 className="border-b border-border pb-2 text-sm font-medium">Transactions</h2>
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CreditCard className="size-4" aria-hidden /> No transactions yet</p>
      </section>
      <p className="text-xs text-muted-foreground">{CARD_NOTICE}</p>
    </div>
  );
}
