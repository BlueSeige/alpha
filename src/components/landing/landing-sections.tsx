import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  Building2,
  Copy,
  Cpu,
  CreditCard,
  FlaskConical,
  KeyRound,
  Lock,
  Plus,
  ScrollText,
  ShieldCheck,
  Snowflake,
  Sprout,
  Target,
  Timer,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { HeroBackground } from "@/components/landing/hero-background";
import { Reveal, SectionHeader } from "@/components/landing/section";
import { TradeTicketMock } from "@/components/landing/trade-ticket-mock";
import { FOREX_ROWS, MarketsTable, Panel, PortfolioCard, SignalMeter } from "@/components/landing/widgets";
import { SIMULATION_NOTICE } from "@/lib/simulation-labels";

const cta =
  "lp-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-base font-semibold text-primary-foreground";
const ghost =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-base font-medium text-muted-foreground transition-colors hover:text-foreground active:translate-y-px";

const wrap = "mx-auto w-full max-w-6xl px-4 sm:px-6";
const card = "lp-card rounded-2xl border border-border bg-card/70 p-5 sm:p-6";

function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-10 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

/* ---------------------------------------------------------------- hero */

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <HeroBackground />
      <div className={`${wrap} relative pb-0 pt-14 text-center sm:pt-20 lg:pt-24`}>
        <span
          className="lp-rise inline-flex items-center gap-2 rounded-full border border-dashed border-primary/50 bg-primary/5 px-3 py-1 text-xs font-medium text-primary"
          style={{ ["--d" as string]: 0 }}
        >
          <FlaskConical className="size-3.5" aria-hidden /> Student project &middot; demo account
        </span>
        <h1
          className="lp-rise mx-auto mt-5 max-w-3xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl"
          style={{ ["--d" as string]: 1 }}
        >
          <span className="block">Trade 136 markets.</span>
          <span className="block bg-gradient-to-r from-sky-300 via-primary to-blue-500 bg-clip-text text-transparent">
            Risk no real money.
          </span>
        </h1>
        <p
          className="lp-rise mx-auto mt-5 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg"
          style={{ ["--d" as string]: 2 }}
        >
          Primestone Capitals is a trading platform built as a school project. Practise timed, leveraged trades on crypto,
          forex and gold with take-profit and stop-loss, buy and sell stocks from Investing, and explore staking, mining and
          copy trading, all with a demo account.
        </p>
        <div
          className="lp-rise mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-3"
          style={{ ["--d" as string]: 3 }}
        >
          <Link href="/register" className={cta}>
            Start in demo <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link href="/login" className={ghost}>
            I already have an account
          </Link>
        </div>
        <p className="lp-rise mt-4 text-xs text-muted-foreground" style={{ ["--d" as string]: 4 }}>
          {SIMULATION_NOTICE}
        </p>

        <div
          className="lp-rise relative mx-auto mt-10 max-w-5xl sm:mt-14"
          style={{ ["--d" as string]: 5 }}
        >
          <div className="lp-fade-bottom max-h-[19rem] overflow-hidden rounded-t-3xl border border-b-0 border-border bg-background/60 p-3 text-left shadow-[0_-20px_80px_-30px_rgb(47_155_255/0.35)] backdrop-blur sm:max-h-[24rem] sm:p-4 lg:max-h-[26rem]">
            <div className="mb-3 flex items-center gap-1.5 px-1" aria-hidden>
              <span className="size-2.5 rounded-full bg-red-400/60" />
              <span className="size-2.5 rounded-full bg-amber-300/60" />
              <span className="size-2.5 rounded-full bg-emerald-400/60" />
              <span className="ml-3 hidden rounded-md bg-secondary px-3 py-0.5 text-[11px] text-muted-foreground sm:inline">
                primestone / dashboard
              </span>
            </div>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
              <Panel title="Portfolio" tag="Example">
                <PortfolioCard />
              </Panel>
              <Panel title="Markets" tag="Simulated" className="hidden sm:block">
                <MarketsTable />
              </Panel>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- markets */

const CATEGORIES = [
  { title: "Crypto", count: "40", note: "BTC, ETH, SOL, DOGE and more", icon: Sprout },
  { title: "Forex", count: "4", note: "EUR, TRY, BRL and ZAR against USD", icon: TrendingUp },
  { title: "Gold", count: "1", note: "XAU, the one commodity listed", icon: ScrollText },
  { title: "Stocks", count: "91", note: "Bought and sold from Investing at indicative prices", icon: Building2 },
];

export function MarketsSection() {
  return (
    <section id="markets" className="lp-section py-20 sm:py-28">
      <div className={wrap}>
        <SectionHeader eyebrow="Markets" title="One list for crypto, forex, gold and stocks">
          Browse every listed instrument in one place, with simulated prices and 24 hour changes. Search by name, open a market and
          jump straight to a trade. Stocks are bought and sold from Investing at indicative prices.
        </SectionHeader>
        <div className="mt-12 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <Reveal>
            <Panel title="Markets" tag="Simulated" className="h-full">
              <MarketsTable rows={FOREX_ROWS} />
            </Panel>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-2">
            {CATEGORIES.map((c, i) => (
              <Reveal key={c.title} i={i} className={card}>
                <IconTile icon={c.icon} />
                <p className="mt-4 text-3xl font-semibold tabular-nums">{c.count}</p>
                <h3 className="mt-1 text-base font-semibold">{c.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{c.note}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- trade */

const TRADE_POINTS = [
  { icon: Timer, title: "Timed trades", text: "Choose a duration from 2 minutes up to 1 day. The trade closes by itself when the time is up." },
  { icon: TrendingUp, title: "Buy or sell", text: "Go long or short on crypto, forex and gold with a single stake and a direction." },
  { icon: Target, title: "Take-profit and stop-loss", text: "Tick Use TP/SL on the ticket to set a price where the trade closes in profit and one where it stops a loss." },
  { icon: ShieldCheck, title: "A known worst case", text: "You see the most you can lose before you confirm, and it never exceeds your stake." },
];

export function TradeSection() {
  return (
    <section id="trade" className="lp-section relative border-y border-border/70 bg-card/30 py-20 sm:py-28">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent" aria-hidden />
      <div className={wrap}>
        <SectionHeader eyebrow="Trade" title="Timed trades with leverage you control">
          Pick a stake, set leverage anywhere from 1x to 100x, choose how long the trade runs, add an optional take-profit and
          stop-loss, then buy or sell. Try the leverage slider to see how the position size changes.
        </SectionHeader>
        <div className="mt-12 grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_1fr] lg:gap-12">
          <Reveal>
            <Panel title="Trade ticket" tag="Preview">
              <TradeTicketMock />
            </Panel>
          </Reveal>
          <ul className="grid gap-4">
            {TRADE_POINTS.map((p, i) => (
              <Reveal as="li" key={p.title} i={i} className={`${card} flex gap-4`}>
                <IconTile icon={p.icon} />
                <div>
                  <h3 className="text-base font-semibold">{p.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{p.text}</p>
                </div>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- earn */

const EARN = [
  { icon: Sprout, title: "Stake", text: "Lock a balance for a fixed term and follow it until it matures." },
  { icon: Cpu, title: "Mining", text: "Pick a mining plan and track what it earns in your demo account." },
  { icon: Building2, title: "Real estate", text: "Browse property projects and put funds into the ones you like." },
  { icon: Copy, title: "Copy trading", text: "Follow an expert and mirror their trades instead of picking your own." },
];

export function EarnSection() {
  return (
    <section id="earn" className="lp-section py-20 sm:py-28">
      <div className={wrap}>
        <SectionHeader eyebrow="Earn" title="More ways to put a balance to work">
          Trading is only one part of the platform. Explore four earning products, all running on simulated funds so you can learn how
          each one behaves.
        </SectionHeader>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {EARN.map((e, i) => (
            <Reveal key={e.title} i={i} className={card}>
              <IconTile icon={e.icon} />
              <h3 className="mt-4 text-lg font-semibold">{e.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{e.text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------- signals + extras */

export function ToolsSection() {
  return (
    <section id="tools" className="lp-section border-y border-border/70 bg-card/30 py-20 sm:py-28">
      <div className={wrap}>
        <SectionHeader eyebrow="Signals, storage and cards" title="Tools around your trading">
          Read a signal before you trade, set funds aside where you cannot trade them by accident, and request a card once your identity
          is verified.
        </SectionHeader>
        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          <Reveal>
            <Panel title="Signals" tag="Example" className="h-full">
              <SignalMeter />
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Buy a signal plan and get trade ideas with a strength reading for each one.
              </p>
            </Panel>
          </Reveal>
          <Reveal i={1}>
            <Panel title="Cold storage" tag="Example" className="h-full">
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-4">
                <span className="flex size-11 items-center justify-center rounded-xl bg-sky-400/10 text-sky-300">
                  <Snowflake className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="text-xs text-muted-foreground">Locked in cold storage</p>
                  <p className="text-xl font-semibold tabular-nums">$2,400.00</p>
                </div>
                <Lock className="ml-auto size-4 text-muted-foreground" aria-hidden />
              </div>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Funds in cold storage cannot be withdrawn, traded or converted until you move them back.
              </p>
            </Panel>
          </Reveal>
          <Reveal i={2}>
            <Panel title="Cards" tag="Example" className="h-full">
              <div
                aria-hidden
                className="relative aspect-[1.7] w-full max-w-[18rem] overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-blue-600 via-primary to-sky-300 p-4 text-primary-foreground shadow-lg"
              >
                <div className="absolute -right-8 -top-10 size-36 rounded-full bg-white/15 blur-2xl" />
                <CreditCard className="size-6 opacity-80" />
                <p className="absolute bottom-10 left-4 text-sm font-medium tracking-[0.2em]">&bull;&bull;&bull;&bull; 4242</p>
                <p className="absolute bottom-4 left-4 text-[10px] font-semibold uppercase tracking-widest opacity-80">Primestone</p>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Verify your identity, then request a card. The example number above is not a real card.
              </p>
            </Panel>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------- how it works */

const STEPS = [
  { n: "1", title: "Sign up and start in demo", text: "Create an account in a minute. Your demo account is ready to use straight away." },
  { n: "2", title: "Practise", text: "Open timed trades, try staking and mining, and watch every result land in your history." },
  { n: "3", title: "Switch to live", text: "Your live account has its own balance and history, kept apart from your practice funds." },
];

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="lp-section py-20 sm:py-28">
      <div className={wrap}>
        <SectionHeader eyebrow="How it works" title="From sign up to your first trade in three steps">
          No setup and no payment details needed. Learn on the demo account first and move on only when you are ready.
        </SectionHeader>
        <ol className="mt-12 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.n} i={i} className={`${card} relative`}>
              <span className="flex size-10 items-center justify-center rounded-full border border-dashed border-primary/60 bg-primary/10 text-base font-semibold text-primary">
                {s.n}
              </span>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
            </Reveal>
          ))}
        </ol>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          This is a school project: even a live account here does not move real money.
        </p>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- facts */

const STATS = [
  { value: "136", label: "listed instruments" },
  { value: "100x", label: "maximum leverage" },
  { value: "2m to 1d", label: "trade durations" },
  { value: "4", label: "market categories" },
];

const WHY = [
  { icon: BookOpenCheck, title: "Demo first", text: "A demo account with practice funds lets you learn the platform before anything else." },
  { icon: ScrollText, title: "A ledger you can trust", text: "Every balance change is written to an append-only ledger, so history is never rewritten." },
  { icon: KeyRound, title: "Two-factor sign-in", text: "Protect your account with an authenticator app on top of your password." },
  { icon: ShieldCheck, title: "Identity verification", text: "Verification is built in and unlocks features such as cards." },
];

export function FactsSection() {
  return (
    <section id="why" className="lp-section border-y border-border/70 bg-card/30 py-20 sm:py-28">
      <div className={wrap}>
        <SectionHeader eyebrow="The facts" title="Built to be clear about what it is">
          A few plain numbers about this platform, and the thinking behind how it is put together.
        </SectionHeader>
        <dl className="mt-12 grid grid-cols-2 gap-x-4 gap-y-8 border-y border-dashed border-border py-8 lg:grid-cols-4">
          {STATS.map((s, i) => (
            <Reveal key={s.label} i={i} className="text-center">
              <dt className="sr-only">{s.label}</dt>
              <dd>
                <span className="block text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl">{s.value}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{s.label}</span>
              </dd>
            </Reveal>
          ))}
        </dl>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {WHY.map((w, i) => (
            <Reveal key={w.title} i={i} className={`${card} flex gap-4`}>
              <IconTile icon={w.icon} />
              <div>
                <h3 className="text-base font-semibold">{w.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{w.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ faq */

const FAQ = [
  {
    q: "Is any of this real money?",
    a: "No. Primestone Capitals is a student project. All prices, balances and results are simulated and no real money moves.",
  },
  {
    q: "What is the demo account?",
    a: "A practice account with its own balance and trade history. It is the default when you sign up, and your live account is kept separate from it.",
  },
  {
    q: "How do timed trades work?",
    a: "You pick a market, a direction, a stake, a leverage from 1x to 100x and a duration from 2 minutes to 1 day. When the time is up the trade settles and the result is added to your history. The most you can lose is your stake.",
  },
  {
    q: "Which markets can I see?",
    a: "136 instruments are listed: 40 crypto markets, 4 forex pairs (EUR, TRY, BRL and ZAR against USD), gold and 91 stocks. Crypto, forex and gold trade on the trade ticket; stocks are bought and sold from Investing at indicative prices.",
  },
  {
    q: "Can I set a take-profit or stop-loss?",
    a: "Yes. On the trade ticket, tick Use TP/SL and enter a take-profit price and a stop-loss price. The trade closes by itself if the market reaches either one before the time is up.",
  },
  {
    q: "Do I need to verify my identity?",
    a: "Not to look around or practise in demo. Verification is used for features such as requesting a card.",
  },
  {
    q: "Who made this?",
    a: "It was built by a student as a school project, to show how a trading platform fits together.",
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="lp-section py-20 sm:py-28">
      <div className={`${wrap} max-w-3xl`}>
        <SectionHeader eyebrow="FAQ" title="Questions, answered">
          The short version of how the platform works and what it is not.
        </SectionHeader>
        <div className="mt-10 divide-y divide-border rounded-2xl border border-border bg-card/70">
          {FAQ.map((f, i) => (
            <Reveal key={f.q} i={Math.min(i, 3)}>
              <details className="lp-faq group px-5 py-1 sm:px-6">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left text-base font-medium outline-none focus-visible:text-primary">
                  {f.q}
                  <Plus className="lp-faq-icon size-5 shrink-0 text-primary" aria-hidden />
                </summary>
                <p className="pb-4 pr-8 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ final CTA */

export function FinalCta() {
  return (
    <section className="px-4 pb-20 sm:px-6 sm:pb-28">
      <Reveal className="relative mx-auto max-w-4xl overflow-hidden rounded-3xl border border-dashed border-primary/40 bg-card/70 px-6 py-14 text-center sm:py-20">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-2/3 rounded-full bg-primary/20 blur-3xl"
        />
        <h2 className="relative text-balance text-3xl font-semibold tracking-tight sm:text-5xl">Ready to place your first practice trade?</h2>
        <p className="relative mx-auto mt-4 max-w-lg text-pretty text-muted-foreground sm:text-lg">
          Create a free demo account and be trading simulated markets in a minute.
        </p>
        <div className="relative mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-3">
          <Link href="/register" className={cta}>
            Create demo account <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link href="/login" className={ghost}>
            Log in
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

/* --------------------------------------------------------------- footer */

export function LandingFooter() {
  return (
    <footer className="border-t border-border/70">
      <div className={`${wrap} flex flex-col gap-8 py-10 sm:flex-row sm:items-start sm:justify-between`}>
        <div className="max-w-xs">
          <Logo markClassName="size-8" />
          <p className="mt-4 text-sm text-muted-foreground">A student-built trading platform for practising with simulated money.</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 gap-y-2 text-sm">
          <Link href="/login" className="text-muted-foreground transition-colors hover:text-foreground">
            Log in
          </Link>
          <a href="#markets" className="text-muted-foreground transition-colors hover:text-foreground">
            Markets
          </a>
          <Link href="/register" className="text-muted-foreground transition-colors hover:text-foreground">
            Sign up
          </Link>
          <a href="#trade" className="text-muted-foreground transition-colors hover:text-foreground">
            Trade
          </a>
          <Link href="/reset-password" className="text-muted-foreground transition-colors hover:text-foreground">
            Reset password
          </Link>
          <a href="#faq" className="text-muted-foreground transition-colors hover:text-foreground">
            FAQ
          </a>
        </nav>
      </div>
      <div className="border-t border-dashed border-border">
        <div className={`${wrap} py-5`}>
          <p role="note" data-testid="landing-notice" className="text-xs text-muted-foreground">
            {SIMULATION_NOTICE}
          </p>
        </div>
      </div>
    </footer>
  );
}
