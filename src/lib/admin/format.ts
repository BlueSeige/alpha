import { formatMoney } from "@/lib/money";

export const formatDateTime = (date: Date): string => date.toISOString().slice(0, 16).replace("T", " ");

/** Display seam: a decimal string becomes a USD label. */
export const formatUsd = (amount: string): string => formatMoney(Number(amount), "USD");
