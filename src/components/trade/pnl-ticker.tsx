"use client";

import { useEffect, useState } from "react";
import { formatSignedUsd } from "@/lib/trades/format";

const AMPLITUDE = 1.5;
const TICK_MS = 1000;

/** Display-only jitter around an open trade's live P&L, so the profit reads like a moving market instead of a frozen number. Nothing here is stored: when the trade closes, its exact amount shows. */
export function PnlTicker({ value }: { value: string | null }) {
  const [offsetCents, setOffsetCents] = useState(0);
  useEffect(() => {
    if (value === null || !Number.isFinite(Number(value))) return;
    const id = setInterval(() => {
      setOffsetCents((prev) => {
        let next = Math.round((Math.random() * 2 - 1) * AMPLITUDE * 100);
        for (let i = 0; i < 4 && next === prev; i++) {
          next = Math.round((Math.random() * 2 - 1) * AMPLITUDE * 100);
        }
        return next;
      });
    }, TICK_MS);
    return () => clearInterval(id);
  }, [value]);
  const base = value === null ? null : Number(value);
  if (base === null || !Number.isFinite(base)) return <>{formatSignedUsd(value)}</>;
  return <>{formatSignedUsd((base + offsetCents / 100).toFixed(4))}</>;
}