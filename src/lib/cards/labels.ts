// Browser-safe: client components import this file. No card number, CVV or PIN exists anywhere; only the last four digits.
import type { CardStatus } from "@/generated/prisma/enums";
import { CAPTIONS } from "@/lib/earn/labels";

export const CARD_NOTICE = CAPTIONS.cards;
export const CARD_FUNDING_NOTE = "Card funding is not available: display-only card";
export const CARD_VERIFY_FIRST = "Verify your identity before requesting a card";
export const CARD_EXPIRY_MASK = "**/**";
export const CARD_CVV_MASK = "***";

export const CARD_STATUS_LABEL: Record<CardStatus, string> = {
  REQUESTED: "Pending",
  ACTIVE: "Active",
  FROZEN: "Frozen",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
};

/** The only card number we ever show: `•••• •••• •••• 1234`. */
export function maskCard(last4: string | null | undefined): string {
  const tail = last4 && /^\d{4}$/.test(last4) ? last4 : "••••";
  return `•••• •••• •••• ${tail}`;
}

/** `MM/YY` for the details sheet, or a mask when the card has no expiry yet. */
export function formatExpiry(month: number | null | undefined, year: number | null | undefined): string {
  if (!month || !year) return CARD_EXPIRY_MASK;
  return `${String(month).padStart(2, "0")}/${String(year % 100).padStart(2, "0")}`;
}
