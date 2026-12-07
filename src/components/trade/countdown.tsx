"use client";

import { useEffect, useState } from "react";
import { formatRemaining } from "@/lib/trades/format";

/** Time left until `until`. Renders a placeholder until mounted, so the server and the browser never disagree. */
export function Countdown({ until }: { until: Date }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const target = new Date(until).getTime();
  return <span className="tabular-nums" data-testid="countdown">{now === null ? "…" : formatRemaining(target - now)}</span>;
}
