import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { prisma } from "@/lib/db";

const TEXT = {
  WITHDRAWALS_LOCKED: "Withdrawals are locked on your account",
  TRADING_LOCKED: "Trading is locked on your account",
} as const;

/** Shows why an action is unavailable. Renders nothing when the user is not restricted. */
export async function RestrictionBanner({ userId, kind }: { userId: string; kind: keyof typeof TEXT }) {
  const active = (await getActiveRestrictions(prisma, userId)).find((r) => r.kind === kind);
  if (!active) return null;
  return (
    <p role="status" data-testid="restriction-banner" className="mx-auto mb-6 max-w-xl rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
      {TEXT[kind]}. Reason: {active.reason}
    </p>
  );
}
