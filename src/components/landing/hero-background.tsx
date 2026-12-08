// Decorative only: faint drifting price chips and a candlestick chart. Pure CSS and SVG, no images, no JavaScript.
// The numbers are illustrative and the whole layer is hidden from assistive technology.

const CHIPS = [
  { t: "BTC +2.4%", x: "6%", y: "62%", dx: "70px", dy: "-120px", dur: "24s", delay: "-2s", up: true },
  { t: "ETH +1.1%", x: "78%", y: "70%", dx: "-60px", dy: "-140px", dur: "27s", delay: "-9s", up: true },
  { t: "EUR/USD -0.2%", x: "30%", y: "78%", dx: "50px", dy: "-130px", dur: "26s", delay: "-14s", up: false },
  { t: "XAU +0.6%", x: "58%", y: "58%", dx: "-40px", dy: "-110px", dur: "23s", delay: "-6s", up: true },
  { t: "SOL -1.8%", x: "88%", y: "40%", dx: "-70px", dy: "-90px", dur: "28s", delay: "-18s", up: false },
  { t: "TRY/USD -0.4%", x: "14%", y: "32%", dx: "60px", dy: "-70px", dur: "25s", delay: "-11s", up: false },
  { t: "DOGE +3.2%", x: "46%", y: "86%", dx: "-50px", dy: "-150px", dur: "29s", delay: "-4s", up: true },
  { t: "BRL/USD +0.3%", x: "70%", y: "24%", dx: "40px", dy: "-60px", dur: "26s", delay: "-21s", up: true },
] as const;

// Deterministic pseudo-random candles so the server and client render the same markup.
const CANDLES = Array.from({ length: 26 }, (_, i) => {
  const base = Math.round(150 - Math.sin(i / 3.1) * 38 - i * 1.6);
  const body = 14 + ((i * 37) % 26);
  const wick = 10 + ((i * 53) % 18);
  const up = (i * 7) % 5 !== 0;
  return { i, x: 24 + i * 29, top: base - body / 2, body, wick, up };
});

const LINE = CANDLES.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x + 5} ${c.top + c.body / 2}`).join(" ");

export function HeroBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="lp-bg absolute inset-0">
        <svg
          viewBox="0 0 780 300"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-x-0 top-6 h-[26rem] w-full opacity-[0.17] sm:top-0 sm:h-[34rem]"
        >
          <g stroke="currentColor" className="text-border" strokeWidth="1">
            {[60, 120, 180, 240].map((y) => (
              <line key={y} x1="0" x2="780" y1={y} y2={y} strokeDasharray="3 7" />
            ))}
          </g>
          {CANDLES.map((c) => (
            <g key={c.i} className="lp-candle" style={{ ["--i" as string]: c.i }}>
              <line
                x1={c.x + 5}
                x2={c.x + 5}
                y1={c.top - c.wick}
                y2={c.top + c.body + c.wick}
                stroke={c.up ? "#34d399" : "#f87171"}
                strokeWidth="1.5"
              />
              <rect x={c.x} y={c.top} width="10" height={c.body} rx="2" fill={c.up ? "#34d399" : "#f87171"} />
            </g>
          ))}
          <path
            d={LINE}
            pathLength={1}
            fill="none"
            stroke="#2f9bff"
            strokeWidth="1.5"
            strokeLinejoin="round"
            className="lp-line"
          />
        </svg>
        {CHIPS.map((c) => (
          <span
            key={c.t}
            className={`lp-chip hidden rounded-full border border-border bg-card/70 px-2.5 py-1 text-[11px] font-medium tabular-nums sm:inline-block ${
              c.up ? "text-emerald-300/80" : "text-red-300/80"
            }`}
            style={
              {
                left: c.x,
                top: c.y,
                ["--dx" as string]: c.dx,
                ["--dy" as string]: c.dy,
                ["--dur" as string]: c.dur,
                ["--delay" as string]: c.delay,
              } as React.CSSProperties
            }
          >
            {c.t}
          </span>
        ))}
        {/* Fewer, simpler chips on phones. */}
        {CHIPS.slice(0, 4).map((c) => (
          <span
            key={`m-${c.t}`}
            className={`lp-chip rounded-full border border-border bg-card/70 px-2 py-0.5 text-[10px] font-medium tabular-nums sm:hidden ${
              c.up ? "text-emerald-300/80" : "text-red-300/80"
            }`}
            style={
              {
                left: `calc(${c.x} * 0.8)`,
                top: c.y,
                ["--dx" as string]: "30px",
                ["--dy" as string]: "-90px",
                ["--dur" as string]: c.dur,
                ["--delay" as string]: c.delay,
              } as React.CSSProperties
            }
          >
            {c.t}
          </span>
        ))}
      </div>
    </div>
  );
}
