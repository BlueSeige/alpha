"use client";

import { useEffect, useRef } from "react";

// TradingView's official embed script. The only third-party script in the app, and only rendered on /trade
// (never in simulation mode, where the Trade page shows SimulatedPrice instead).
const SCRIPT_SRC = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";

/** The advanced chart with TradingView's drawing tools and indicator library. Drawings are not saved (out of scope). */
export function TradingViewChart({ symbol }: { symbol: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    container.replaceChildren();
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    widget.style.height = "100%";
    widget.style.width = "100%";
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.type = "text/javascript";
    script.async = true;
    script.textContent = JSON.stringify({
      autosize: true,
      symbol,
      interval: "1",
      timezone: "Etc/UTC",
      theme: "dark",
      style: "1",
      locale: "en",
      allow_symbol_change: false,
      hide_side_toolbar: false,
      save_image: false,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });
    container.append(widget, script);
    return () => container.replaceChildren();
  }, [symbol]);
  return <div ref={host} className="tradingview-widget-container h-[420px] w-full overflow-hidden rounded-xl bg-background" data-testid="tv-chart" data-symbol={symbol} />;
}
