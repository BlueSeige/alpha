"use client";

import { useEffect, useState } from "react";
import type { PricePayload } from "@/lib/trades/queries";

export type LivePrices = PricePayload & { feed: string };

/**
 * Polls GET /api/prices while the tab is visible. Keeps the last good answer when a poll fails; the next tick retries.
 * Returns null until the first answer arrives, so the server-rendered prices show meanwhile.
 */
export function usePrices(intervalMs = 3000): LivePrices | null {
  const [data, setData] = useState<LivePrices | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function tick() {
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch("/api/prices", { cache: "no-store" });
          if (response.ok && !stopped) setData((await response.json()) as LivePrices);
        } catch {
          // Offline or the server is restarting: keep showing the last prices.
        }
      }
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }
    timer = setTimeout(tick, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [intervalMs]);
  return data;
}
