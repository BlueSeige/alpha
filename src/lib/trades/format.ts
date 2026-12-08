// Browser-safe display helpers. Numbers here are for display only; nothing computed here is ever posted.
import { formatMoney } from "@/lib/money";

export function formatRemaining(ms: number): string {
  if (ms <= 0) return "Settling…";
  const total = Math.ceil(ms / 1000);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

const toNumber = (value: string | null): number | null => {
  if (value === null || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export function formatPrice(value: string | null): string {
  const n = toNumber(value);
  if (n === null) return "—";
  const max = n >= 1000 ? 2 : n >= 1 ? 4 : 8;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: max })}`;
}

export function formatSignedUsd(value: string | null): string {
  const n = toNumber(value);
  if (n === null) return "—";
  if (n === 0) return formatMoney(0);
  return `${n > 0 ? "+" : "-"}${formatMoney(Math.abs(n), "USD", { precise: true })}`;
}

export function formatPercent(value: string | null): string {
  const n = toNumber(value);
  if (n === null) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function pnlTone(value: string | null): string {
  const n = toNumber(value);
  if (n === null || n === 0) return "text-muted-foreground";
  return n > 0 ? "text-emerald-400" : "text-destructive";
}
