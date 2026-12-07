# Markets and Trade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user can browse live markets, star instruments, open timed leveraged Buy or Sell trades and convert between assets at live prices on their demo or real account, and an admin can see every trade, close it at the live price and, on demo accounts only, close it with an entered result, all through the real ledger.

**Architecture:** A `PriceFeed` interface (Binance public market data with an injectable `fetch`, or a deterministic stub selected by `PRICE_FEED=stub` outside production) feeds a price service that caches tickers for 3 seconds and writes the last good price to `Instrument` and the linked `Asset` (`priceSource = "FEED"`). Opening a trade creates a `Trade` row and posts `TRADE_OPEN` (USD AVAILABLE to LOCKED) in one transaction; every close (expiry, take-profit, stop-loss, user, admin live, admin result) goes through one function that claims the row with `UPDATE … WHERE status = 'OPEN'` and posts `TRADE_CLOSE` in the same transaction. System closes read Binance candles (1-second candles for the expiry price and for partial minutes, 1-minute candles for whole minutes) and never settle on a guessed price; settlement runs lazily on reads and price polls and from a secret-protected Vercel cron route. Convert posts two `SWAP` legs and a `Swap` row in one transaction.

**Tech Stack:** Next.js 16 (App Router, Server Actions, Route Handlers), React 19, Prisma 7 + Postgres 17, zod 4 (existing), Vitest (unit and `*.db.test.ts`), Playwright. No new npm dependency: the TradingView chart is the official embed script loaded by a client component.

**Spec:** `docs/superpowers/specs/2026-12-07-markets-trade-design.md` (conventions from `docs/superpowers/specs/2026-12-06-deposit-withdraw-assets-design.md`).

## Global Constraints

- Durations: 2 minutes, 10 minutes, 30 minutes, 1 hour, 1 day (`120, 600, 1800, 3600, 86400` seconds). Leverage 1x to 100x, whole numbers, default 5x (the slider starts at 1x, not 0x).
- Stake: USD only, minimum $1, parsed with `parseAmount` at the USD asset's scale (4), at most the available USD balance of the active account. At most 20 open trades per user. No fees, no spread.
- `pnl = stake × leverage × direction × (exit ÷ entry − 1)`, direction +1 Buy, −1 Sell, clamped so `pnl ≥ −stake`, computed with `dec()` from `@/lib/ledger/decimal`, never JS floats (the browser may show `≈` estimates; the server's numbers are the only ones posted).
- A fill (open or convert) uses the server's own freshly read price, never one from the browser. Older than 15 seconds or unavailable: refuse with exactly "Price unavailable, try again in a moment".
- Close: `UPDATE … WHERE status = 'OPEN'` in the same transaction as the ledger posting; LOCKED loses the stake, AVAILABLE gains `stake + pnl` (zero or more). Keys: `trade:<id>:open`, `trade:<id>:close`, `swap:<key>`.
- Exit prices: `EXPIRY` = open of the 1-second candle that starts at `expiresAt`; `TAKE_PROFIT`/`STOP_LOSS` = the level itself, first touch, stop-loss wins a tie inside one candle, a touch before expiry wins over expiry; `USER`/`ADMIN_LIVE` = current live price; `ADMIN_RESULT` = the entered P&L, DEMO accounts only, refused on REAL in the domain code with "Results can only be set on demo accounts". If candle history cannot be read the trade stays OPEN and is retried.
- Convert: two different enabled FIAT or CRYPTO assets with a fresh price; `toAmount = fromAmount × fromPriceUsd ÷ toPriceUsd`, rounded down to the To asset's scale; minimum value $1; from AVAILABLE only; stocks cannot be converted; no fee.
- Reference: `TRD-` plus 8 characters, unique. `numeric(38,18)` for every money and price column.
- Prices: Binance public market data, `data-api.binance.vision` first, `api.binance.com` as fallback, no API key, no WebSockets; clients poll `GET /api/prices` (session required) every few seconds while the tab is visible. USDT is treated as USD and labelled as such.
- Stub feed: selected by `PRICE_FEED=stub`, ignored when `NODE_ENV` is `production`. No test touches the network.
- Settlement: lazily on trade reads and price polls, and from `GET /api/cron/settle-trades` every minute (`vercel.json`), which requires `CRON_SECRET` (sent by Vercel as `Authorization: Bearer <CRON_SECRET>`); no or wrong secret returns 401 and does nothing.
- The TradingView chart widget is the only third-party script and is loaded only on `/trade`. Stock charts are not shown; stocks show "Indicative price, trading not available".
- User and actor always come from the session; the mode comes from the active account cookie (`getAccountMode()`), never the form. Admin domain functions take `(db, …{ actorId })`, call `assertAdmin` first, write the audit log and the notification in the same transaction as the change; server actions wrap them in `runAdminAction` / `runUserAction`.
- Next 16 (see `AGENTS.md`: read `node_modules/next/dist/docs/` before writing route handlers, pages or client components): `params` and `searchParams` are Promises; every `/manage/**` and `/view/**` page calls its own admin check (`requireAdmin` or `loadViewSubject`), enforced by `page-guards.test.ts`.
- Props from Server to Client Components must be serializable: decimals as strings, `Date` is fine, no functions, no `Prisma.Decimal`. Client components import only browser-safe modules (`@/lib/trades/labels`, `@/lib/trades/format`, type-only imports).
- Database changes are hand-written migrations applied with `pnpm db:deploy` (`prisma migrate deploy`) followed by `pnpm db:generate`. Never run `prisma migrate dev` or `pnpm db:migrate`: it wants to drop the raw-SQL trigram indexes `user_name_trgm` and `user_email_trgm`.
- Existing files use CRLF in the working tree (autocrlf); git's CRLF warning is expected. Edit with the Edit and Write tools; large Bash heredocs are rejected on Windows.
- `cn` is exported by `@/lib/utils`. After any `prisma generate`, restart the dev server. e2e runs against the dev server started with `PRICE_FEED=stub`.
- Test commands: `pnpm test` (unit), `pnpm test:db <file>` (database), `pnpm typecheck`, `pnpm lint`, `pnpm build` (stop the dev server first), `pnpm e2e`.
- Every commit message ends with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

Inputs and conditions the spec implies but that are easy to get wrong; the reviewer checks each deliberately. Each has a pinning test in the task named.

1. Two simultaneous closes of one trade (two admins; an admin and the owner; the expiry sweep and an admin): money moves once, one caller gets "This trade is already closed" (Task 9, Task 11).
2. A 100x trade that loses more than the stake: P&L is exactly −stake, the payout is zero, no AVAILABLE leg is posted, the locked stake is gone, nothing goes negative (Task 2, Task 9).
3. Take-profit and stop-loss both inside one candle: stop-loss wins; a touch before expiry beats the expiry price; a price that touched the take-profit only before the trade opened does not close it (Task 3, Task 9).
4. "Close with result" on a REAL-account trade, including a crafted form post: refused in the domain code with "Results can only be set on demo accounts", nothing written (Task 11, Task 18).
5. A stale or missing price at fill time (feed down, price older than 15 seconds, symbol the feed does not list): refused with "Price unavailable, try again in a moment" and nothing locked (Task 7, Task 8, Task 10).
6. A feed that returns malformed numbers, zero, negative, huge values, an empty list, an HTML error page, or a 400 for one unknown symbol in a batch: bad rows are dropped, good rows survive, nothing is written as a price (Task 4).
7. A trade that expires while the feed is down: it stays OPEN, and when the feed returns it settles at the price at `expiresAt`, not the price at the time of the retry (Task 9).
8. Convert rounding dust and the minimum: the To amount is rounded down to the To asset's scale, a conversion worth less than $1 or rounding to zero is refused, stocks and an asset without a live price are refused (Task 2, Task 10).
9. Leverage, duration, direction, symbol and mode tampering in the form (`101`, `0`, `5.5`, `61`, `HOLD`, a stock symbol, a `mode` field): refused or ignored, nothing written (Task 8, Task 13).
10. Opening with insufficient funds, and the 21st open trade including two simultaneous opens at 19: refused, nothing locked (Task 8).
11. The cron route called without a secret, with a wrong one, or when `CRON_SECRET` is unset or short: 401 and nothing is settled (Task 13).
12. A total loss in the Assets activity panel and a LOCKED leg of a close: the panel shows "Trade closed" for the payout leg and never shows the internal `TRADE_OPEN` move or the LOCKED leg of a close (Task 12).

## Decisions made in this plan (the spec says what; these say how)

- **Feed module.** `src/lib/markets/types.ts` defines `PriceFeed { name; tickers(symbols); candles(symbol, interval, startMs, endMs) }`. `createBinanceFeed(fetchImpl = fetch)` uses `GET /api/v3/ticker/24hr?symbols=[…]` (fields `lastPrice`, `priceChangePercent`) and `GET /api/v3/klines` (rows `[openTime, open, high, low, close, …]`, at most 1000 per request, paginated, at most 5 pages). A batch that fails with HTTP 400 (Binance answers `{"code":-1121,"msg":"Invalid symbol."}` when any symbol in `symbols` is unknown) is retried one symbol at a time, so one delisted pair cannot hide every price. Hosts: `data-api.binance.vision`, then `api.binance.com` on a network error, a timeout (4 s) or HTTP 403/418/429/451/5xx. `createStubFeed()` derives every price from the symbol and the current second (a 120-second triangle wave of ±0.2% around a base), and builds candles from the same function, so expiry and take-profit settlement are consistent in e2e. `getFeed()` returns the stub only when `PRICE_FEED=stub` and `NODE_ENV !== "production"`. Recorded fixtures under `src/lib/markets/fixtures/` follow Binance's documented response shapes; Task 6's verification script prints a live sample so the shapes can be compared.
- **Unknowns verified once.** Which crypto and forex pairs Binance lists against USDT, and whether the `1s` kline interval is served, are checked by `pnpm markets:verify` (Task 6) against live `exchangeInfo` and a live `1s` klines request. The engineer records the final list in `prisma/data/instruments.ts`. The code degrades safely regardless: a symbol the feed does not return has no fresh price, so it cannot be traded or converted, and a missing candle history leaves trades OPEN.
- **Partial minutes.** Scanning take-profit and stop-loss with whole 1-minute candles would count prices from before the trade opened (the opening minute) and after the scan end. The scan therefore uses 1-minute candles only for whole minutes inside `[openedAt, min(now, expiresAt))` and 1-second candles for the partial minute at each end. This keeps the spec's one-minute granularity for the bulk and is exact at the edges.
- **Expiry moment.** `expiresAt` is rounded up to a whole second so a 1-second candle can start exactly at it. The expiry price is the open of the 1-second candle that starts at `expiresAt`; if Binance has no candle for that second (no trades in that second), the close of the latest 1-second candle before it (the last traded price at that moment), then the latest 1-minute close within the hour before it. Expiry settlement waits 5 seconds after `expiresAt` so the candle is published. Nothing found: the trade stays OPEN.
- **Asset prices from the feed.** Every successful feed read writes `Instrument.price/priceUpdatedAt/change24h` and, for instruments linked to an asset (crypto, and the base currency of a forex pair), `Asset.priceUsd` with `priceSource = 'FEED'`. A manual admin price on a feed-linked asset is replaced at the next successful read (so Markets, Assets and Convert agree, as the spec asks). USD and USDT are priced at exactly 1 for Convert.
- **Instruments.** `prisma/data/instruments.ts` lists the catalog crypto that Binance lists against USDT (with two renamed tickers mapped: `RNDR` to `RENDERUSDT`, `MATIC` to `POLUSDT`), every catalog stock (no feed, not tradable), the forex majors `EURUSD`, `GBPUSD`, `AUDUSD` (from `EURUSDT`, `GBPUSDT`, `AUDUSDT`, priced as the base currency in USD) and `XAU` from `PAXGUSDT` (no linked asset). `invert` is implemented and unit-tested for a pair quoted as units per USD but no seeded instrument needs it unless the verification step replaces a direct pair. `seedInstruments(db)` is idempotent, runs after `seedCatalog` in `prisma/seed.ts`, and never touches `enabled` or prices. Stocks take their indicative price from their `Asset` row. `Instrument.enabled` is honoured everywhere; there is no admin screen to toggle it (the spec lists none).
- **Ledger types.** `TRADE_OPEN`, `TRADE_CLOSE`, `SWAP` are added in their own hand-written migration. The only exhaustive maps on `LedgerEntryType` are `activityLabel` (`src/lib/assets/view.ts`, which has a `default`) and the admin balances page's `LABEL` record; both are extended. `reconcile` and `summary` are type-agnostic.
- **Activity panel.** `TRADE_OPEN` is hidden. A `TRADE_CLOSE` shows only its AVAILABLE leg, labelled "Trade closed" (a total loss posts no AVAILABLE leg, because the ledger refuses a zero amount, so a total loss appears in My trades but not in the panel). Each `SWAP` leg shows as "Swap". The panel reads 20 entries and keeps the first 10 visible ones.
- **Settlement.** `settleTrade` and `settleDue` (`src/lib/trades/settle.ts`) are the single system path; `closeInTx` is the only code that closes a trade and is used by system, user and admin closes. Lazy hooks: the `/trade` page and `GET /api/prices` call `settleUserLazily` (at most once per user per 5 seconds per server instance, errors logged and swallowed), `/manage/trades` calls `settleDue`. A user or admin "close at live price" first runs the system check, so a trade whose take-profit was already touched closes at the take-profit, not at today's price; an expired trade cannot be closed at a live price.
- **Cron.** `GET /api/cron/settle-trades` compares `Authorization: Bearer <secret>` with `CRON_SECRET` in constant time; an unset or shorter-than-16-character secret refuses everything. `/api/cron` is added to the proxy's public paths (otherwise the optimistic cookie gate would answer 307 to Vercel). `vercel.json` (new) schedules it every minute. Vercel's Hobby plan only runs daily crons; the lazy hooks still settle trades on every visit, and the README says so.
- **Live P&L and countdown.** `GET /api/prices` returns instrument quotes plus, for the caller's open trades in the active mode, a server-computed live P&L (decimal strings). The countdown is client-side from `expiresAt`. The admin queue computes live P&L on the server and refreshes itself every 10 seconds.
- **Chart.** `TradingViewChart` injects `https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js` with a JSON config (symbol `BINANCE:<feedSymbol>`, drawing toolbar on, symbol change off). There is no Content-Security-Policy in `next.config.ts`, so nothing else changes. e2e blocks the TradingView host so tests stay offline.
- **Closing while locked.** A user whose trading is locked may still close their own open trades (closing only reduces risk); opening and converting are refused.
- **Admin result bounds.** The entered P&L must have at most 4 decimals and lie between −stake and stake × leverage (a typo guard; the spec only fixes the lower bound).

## File Structure

**Create**
- `prisma/migrations/20261207120000_trade_ledger_types/migration.sql`: the three new `LedgerEntryType` values.
- `prisma/migrations/20261207120100_markets_trade/migration.sql`: `Instrument`, `Watchlist`, `Trade`, `Swap`, enums, CHECKs, triggers.
- `prisma/data/instruments.ts`: the instrument list (data only).
- `scripts/verify-instruments.ts`: the one-off live verification against Binance.
- `vercel.json`: the cron schedule.
- `src/lib/trades/labels.ts`: browser-safe constants and labels (durations, leverage, limits, reason and category labels).
- `src/lib/trades/math.ts`: P&L, input parsing, target validation, expiry time, convert amount, admin result parsing (pure).
- `src/lib/trades/candles.ts`: first-touch scanning, scan windows, price at a moment (pure).
- `src/lib/trades/format.ts`: browser-safe display helpers (time left, prices, signed USD).
- `src/lib/markets/types.ts`: `PriceFeed`, `Ticker`, `Candle`, `Interval`, `FeedError`.
- `src/lib/markets/binance.ts`: the Binance client and response parsing.
- `src/lib/markets/fixtures/*.json`: recorded Binance responses for tests.
- `src/lib/markets/stub-feed.ts`: the deterministic stub.
- `src/lib/markets/feed.ts`: `feedMode`, `getFeed`.
- `src/lib/markets/errors.ts`: `PriceUnavailableError` and its message.
- `src/lib/markets/instrument-seed.ts`: `seedInstruments`.
- `src/lib/markets/prices.ts`: the price service (`refreshQuotes`, `freshInstrumentPrice`, `quoteForFill`, `assetUsdPrice`, `instrumentCandles`, `toInstrumentQuote`, `isFresh`).
- `src/lib/trades/open.ts`: `openTrade`.
- `src/lib/trades/settle.ts`: `closeInTx`, `resolveSystemClose`, `settleTrade`, `settleDue`, `settleUserLazily`, `closeAtLive`, `closeTradeByUser`.
- `src/lib/trades/swap.ts`: `convert`.
- `src/lib/trades/admin.ts`: `closeTradeAtLivePrice`, `closeTradeWithResult`, `listTradeQueue`, `openTradeCount`.
- `src/lib/trades/queries.ts`: `listMarkets`, `toggleWatch`, `listMyTrades`, `listSwaps`, `getTicketData`, `pricePayload`.
- `src/lib/trades/cron-auth.ts`: `isCronAuthorized`.
- `src/actions/trades.ts`, `src/actions/admin/trades.ts`: server actions.
- `src/app/api/prices/route.ts`, `src/app/api/cron/settle-trades/route.ts`: route handlers.
- `src/components/markets/use-prices.ts`, `src/components/markets/markets-table.tsx`.
- `src/components/trade/{tradingview-chart,countdown,trade-ticket,convert-form,my-trades,trade-workspace}.tsx`.
- `src/components/manage/{trade-queue,auto-refresh}.tsx`.
- `src/components/pages/{markets-view,trade-view}.tsx`.
- `src/app/(app)/manage/trades/page.tsx`, `src/app/view/[userId]/trades/page.tsx`.
- `src/test/fake-feed.ts`: the in-memory feed for DB tests.
- `e2e/trade.spec.ts`.
- Tests next to each module (`*.test.ts` unit, `*.db.test.ts` database).

**Modify**
- `prisma/schema.prisma`, `prisma/seed.ts`.
- `src/lib/transfers/rules.ts` (`newReference` takes a prefix).
- `src/lib/assets/view.ts` (+ its test), `src/app/(app)/manage/users/[id]/balances/page.tsx` (labels).
- `src/components/manage/manage-tabs.tsx`, `src/app/(app)/manage/layout.tsx` (Trades tab and open-trade count).
- `src/app/(app)/markets/page.tsx`, `src/app/(app)/trade/page.tsx` (replace ComingSoon).
- `src/components/shell/view-shell.tsx` (Trades link).
- `src/lib/public-paths.ts` (+ test), `src/lib/admin/authz.db.test.ts`, `src/lib/admin/page-guards.test.ts`.
- `src/test/fixtures.ts` (instruments and a funding helper).
- `package.json` (`markets:verify` script), `playwright.config.ts` (`PRICE_FEED=stub`), `.env.example`, `README.md`.

---

### Task 1: Schema, migrations and database constraints

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261207120000_trade_ledger_types/migration.sql`
- Create: `prisma/migrations/20261207120100_markets_trade/migration.sql`
- Test: `src/lib/trades/schema.db.test.ts`

**Interfaces:**
- Consumes: existing models `User`, `Asset`, `TradingAccount`; the existing SQL function `forbid_mutation()` (created in `20261206154025_ledger_core`).
- Produces: `LedgerEntryType` gains `TRADE_OPEN | TRADE_CLOSE | SWAP`. Enums `InstrumentCategory` (`CRYPTO | STOCK | FOREX | COMMODITY`), `TradeDirection` (`BUY | SELL`), `TradeStatus` (`OPEN | CLOSED`), `TradeCloseReason` (`EXPIRY | TAKE_PROFIT | STOP_LOSS | USER | ADMIN_LIVE | ADMIN_RESULT`), importable from `@/generated/prisma/enums`. Models `Instrument`, `Watchlist` (composite id `userId_instrumentId`), `Trade`, `Swap` (`db.instrument`, `db.watchlist`, `db.trade`, `db.swap`). Relation fields: `Trade.instrument`, `Trade.account`, `Trade.user`, `Instrument.asset`, `Swap.fromAsset`, `Swap.toAsset`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/schema.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let userId: string;
let accountId: string;
let instrumentId: string;
let n = 0;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const u = await createUser();
  userId = u.user.id;
  accountId = u.accountIds.DEMO;
  const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
  instrumentId = (
    await db.instrument.create({ data: { symbol: "BTC", name: "Bitcoin", category: "CRYPTO", assetId: btc.id, feedSymbol: "BTCUSDT", tradable: true } })
  ).id;
});

const openedAt = new Date("2026-12-07T10:00:00.000Z");
const make = (extra: Record<string, unknown> = {}) => {
  n += 1;
  return db.trade.create({
    data: {
      reference: `TRD-${n}`, userId, accountId, instrumentId, direction: "BUY", stake: "100", leverage: 5, durationSeconds: 120,
      entryPrice: "50000", openedAt, expiresAt: new Date(openedAt.getTime() + 120_000), idempotencyKey: `k-${n}`, ...extra,
    } as never,
  });
};
const closed = { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() };

describe("Trade constraints", () => {
  it("starts open and not simulated", async () => {
    expect(await make()).toMatchObject({ status: "OPEN", simulated: false, closeReason: null });
  });

  it("refuses a zero stake, leverage outside 1 to 100, and a duration that is not allowed", async () => {
    await expect(make({ stake: "0" })).rejects.toThrow();
    await expect(make({ leverage: 0 })).rejects.toThrow();
    await expect(make({ leverage: 101 })).rejects.toThrow();
    await expect(make({ durationSeconds: 61 })).rejects.toThrow();
    await make({ leverage: 100, durationSeconds: 86400, expiresAt: new Date(openedAt.getTime() + 86_400_000) });
  });

  it("refuses a closed trade without reason, time or P&L, and an open trade with them", async () => {
    await expect(make({ status: "CLOSED" })).rejects.toThrow();
    await expect(make({ pnl: "1" })).rejects.toThrow();
    await make(closed);
  });

  it("refuses a loss larger than the stake", async () => {
    await expect(make({ ...closed, pnl: "-100.0001" })).rejects.toThrow();
    await make({ ...closed, pnl: "-100" });
  });

  it("marks simulated exactly the admin-result closes, which need an actor and no exit price", async () => {
    const result = { status: "CLOSED", closeReason: "ADMIN_RESULT", pnl: "5", closedAt: new Date(), closedBy: "admin" };
    await expect(make(result)).rejects.toThrow(); // simulated missing
    await expect(make({ ...closed, simulated: true })).rejects.toThrow();
    await expect(make({ ...result, simulated: true, closedBy: null })).rejects.toThrow();
    await make({ ...result, simulated: true });
    await expect(make({ ...closed, exitPrice: null })).rejects.toThrow();
  });

  it("moves from OPEN to CLOSED once and is never changed or deleted after", async () => {
    const t = await make();
    await db.trade.update({ where: { id: t.id }, data: { status: "CLOSED", closeReason: "USER", exitPrice: "50100", pnl: "1", closedAt: new Date() } });
    await expect(db.trade.update({ where: { id: t.id }, data: { pnl: "2" } })).rejects.toThrow();
    await expect(db.trade.delete({ where: { id: t.id } })).rejects.toThrow();
  });

  it("refuses a repeated idempotency key or reference", async () => {
    await make({ reference: "TRD-SAME", idempotencyKey: "a" });
    await expect(make({ reference: "TRD-SAME", idempotencyKey: "b" })).rejects.toThrow();
    await expect(make({ reference: "TRD-OTHER", idempotencyKey: "a" })).rejects.toThrow();
  });
});

describe("Instrument, Watchlist and Swap", () => {
  it("has unique symbols and positive prices", async () => {
    await expect(db.instrument.create({ data: { symbol: "BTC", name: "x", category: "CRYPTO" } })).rejects.toThrow();
    await expect(db.instrument.create({ data: { symbol: "ETH", name: "x", category: "CRYPTO", price: "0" } })).rejects.toThrow();
  });

  it("stars an instrument once per user", async () => {
    await db.watchlist.create({ data: { userId, instrumentId } });
    await expect(db.watchlist.create({ data: { userId, instrumentId } })).rejects.toThrow();
  });

  it("refuses a swap between one asset, or with a non-positive amount, and never changes a swap", async () => {
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    const base = { userId, accountId, fromAssetId: usd.id, toAssetId: btc.id, fromAmount: "100", toAmount: "0.002", fromPriceUsd: "1", toPriceUsd: "50000" };
    await expect(db.swap.create({ data: { ...base, toAssetId: usd.id, idempotencyKey: "s1" } })).rejects.toThrow();
    await expect(db.swap.create({ data: { ...base, toAmount: "0", idempotencyKey: "s2" } })).rejects.toThrow();
    const swap = await db.swap.create({ data: { ...base, idempotencyKey: "s3" } });
    await expect(db.swap.update({ where: { id: swap.id }, data: { toAmount: "1" } })).rejects.toThrow();
  });

  it("accepts the new ledger entry types", async () => {
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    for (const type of ["TRADE_OPEN", "TRADE_CLOSE", "SWAP"] as const) {
      await db.ledgerEntry.create({ data: { accountId, assetId: usd.id, bucket: "AVAILABLE", amount: "1", usdPrice: "1", type, groupId: `g-${type}` } });
    }
    expect(await db.ledgerEntry.count()).toBe(3);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm db:up` then `pnpm test:db src/lib/trades/schema.db.test.ts`
Expected: FAIL, `Cannot read properties of undefined (reading 'create')` because `db.instrument` does not exist yet.

- [ ] **Step 3: Edit the Prisma schema**

In `prisma/schema.prisma`:

1. In `enum LedgerEntryType`, after `RELEASE`, add three lines: `TRADE_OPEN`, `TRADE_CLOSE`, `SWAP`.
2. In `model User`, after `transfers          Transfer[]`, add:

```prisma
  watchlist          Watchlist[]
  trades             Trade[]
  swaps              Swap[]
```

3. In `model Asset`, after `transfers        Transfer[]`, add:

```prisma
  instruments      Instrument[]
  swapsFrom        Swap[]           @relation("SwapFrom")
  swapsTo          Swap[]           @relation("SwapTo")
```

4. In `model TradingAccount`, after `balances  Balance[]`, add:

```prisma
  trades    Trade[]
  swaps     Swap[]
```

5. Append at the end of the file:

```prisma
enum InstrumentCategory {
  CRYPTO
  STOCK
  FOREX
  COMMODITY
}

enum TradeDirection {
  BUY
  SELL
}

enum TradeStatus {
  OPEN
  CLOSED
}

enum TradeCloseReason {
  EXPIRY
  TAKE_PROFIT
  STOP_LOSS
  USER
  ADMIN_LIVE
  ADMIN_RESULT
}

model Instrument {
  id             String             @id @default(cuid())
  symbol         String             @unique
  name           String
  category       InstrumentCategory
  assetId        String?
  feedSymbol     String?
  invert         Boolean            @default(false)
  tradable       Boolean            @default(false)
  enabled        Boolean            @default(true)
  price          Decimal?           @db.Decimal(38, 18)
  priceUpdatedAt DateTime?
  change24h      Decimal?           @db.Decimal(38, 18)
  sortOrder      Int                @default(0)
  asset          Asset?             @relation(fields: [assetId], references: [id], onDelete: Restrict)
  watchers       Watchlist[]
  trades         Trade[]

  @@index([category, sortOrder])
}

model Watchlist {
  userId       String
  instrumentId String
  createdAt    DateTime   @default(now())
  user         User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  instrument   Instrument @relation(fields: [instrumentId], references: [id], onDelete: Cascade)

  @@id([userId, instrumentId])
}

model Trade {
  id              String            @id @default(cuid())
  reference       String            @unique
  userId          String
  accountId       String
  instrumentId    String
  direction       TradeDirection
  stake           Decimal           @db.Decimal(38, 18)
  leverage        Int
  durationSeconds Int
  entryPrice      Decimal           @db.Decimal(38, 18)
  openedAt        DateTime          @default(now())
  expiresAt       DateTime
  takeProfit      Decimal?          @db.Decimal(38, 18)
  stopLoss        Decimal?          @db.Decimal(38, 18)
  status          TradeStatus       @default(OPEN)
  closeReason     TradeCloseReason?
  exitPrice       Decimal?          @db.Decimal(38, 18)
  pnl             Decimal?          @db.Decimal(38, 18)
  closedAt        DateTime?
  closedBy        String?
  simulated       Boolean           @default(false)
  idempotencyKey  String            @unique
  user            User              @relation(fields: [userId], references: [id], onDelete: Restrict)
  account         TradingAccount    @relation(fields: [accountId], references: [id], onDelete: Restrict)
  instrument      Instrument        @relation(fields: [instrumentId], references: [id], onDelete: Restrict)

  @@index([userId, status, openedAt])
  @@index([status, expiresAt])
  @@index([accountId, openedAt(sort: Desc)])
}

model Swap {
  id             String         @id @default(cuid())
  userId         String
  accountId      String
  fromAssetId    String
  toAssetId      String
  fromAmount     Decimal        @db.Decimal(38, 18)
  toAmount       Decimal        @db.Decimal(38, 18)
  fromPriceUsd   Decimal        @db.Decimal(38, 18)
  toPriceUsd     Decimal        @db.Decimal(38, 18)
  createdAt      DateTime       @default(now())
  idempotencyKey String         @unique
  user           User           @relation(fields: [userId], references: [id], onDelete: Restrict)
  account        TradingAccount @relation(fields: [accountId], references: [id], onDelete: Restrict)
  fromAsset      Asset          @relation("SwapFrom", fields: [fromAssetId], references: [id], onDelete: Restrict)
  toAsset        Asset          @relation("SwapTo", fields: [toAssetId], references: [id], onDelete: Restrict)

  @@index([accountId, createdAt(sort: Desc)])
}
```

- [ ] **Step 4: Write the ledger-type migration by hand**

Do NOT run `prisma migrate dev` (it would drop the raw-SQL trigram indexes). Create `prisma/migrations/20261207120000_trade_ledger_types/migration.sql`:

```sql
-- New ledger entry types for trading and convert. Added in their own migration: a new enum value cannot be used
-- in the transaction that adds it, and nothing here uses them.
ALTER TYPE "LedgerEntryType" ADD VALUE 'TRADE_OPEN';
ALTER TYPE "LedgerEntryType" ADD VALUE 'TRADE_CLOSE';
ALTER TYPE "LedgerEntryType" ADD VALUE 'SWAP';
```

- [ ] **Step 5: Write the tables migration by hand**

Create `prisma/migrations/20261207120100_markets_trade/migration.sql`:

```sql
-- CreateEnum
CREATE TYPE "InstrumentCategory" AS ENUM ('CRYPTO', 'STOCK', 'FOREX', 'COMMODITY');

-- CreateEnum
CREATE TYPE "TradeDirection" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "TradeStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "TradeCloseReason" AS ENUM ('EXPIRY', 'TAKE_PROFIT', 'STOP_LOSS', 'USER', 'ADMIN_LIVE', 'ADMIN_RESULT');

-- CreateTable
CREATE TABLE "Instrument" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "InstrumentCategory" NOT NULL,
    "assetId" TEXT,
    "feedSymbol" TEXT,
    "invert" BOOLEAN NOT NULL DEFAULT false,
    "tradable" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "price" DECIMAL(38,18),
    "priceUpdatedAt" TIMESTAMP(3),
    "change24h" DECIMAL(38,18),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Instrument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Watchlist" (
    "userId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Watchlist_pkey" PRIMARY KEY ("userId","instrumentId")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "direction" "TradeDirection" NOT NULL,
    "stake" DECIMAL(38,18) NOT NULL,
    "leverage" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "entryPrice" DECIMAL(38,18) NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "takeProfit" DECIMAL(38,18),
    "stopLoss" DECIMAL(38,18),
    "status" "TradeStatus" NOT NULL DEFAULT 'OPEN',
    "closeReason" "TradeCloseReason",
    "exitPrice" DECIMAL(38,18),
    "pnl" DECIMAL(38,18),
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Swap" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "fromAssetId" TEXT NOT NULL,
    "toAssetId" TEXT NOT NULL,
    "fromAmount" DECIMAL(38,18) NOT NULL,
    "toAmount" DECIMAL(38,18) NOT NULL,
    "fromPriceUsd" DECIMAL(38,18) NOT NULL,
    "toPriceUsd" DECIMAL(38,18) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "Swap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Instrument_symbol_key" ON "Instrument"("symbol");

-- CreateIndex
CREATE INDEX "Instrument_category_sortOrder_idx" ON "Instrument"("category", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_reference_key" ON "Trade"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_idempotencyKey_key" ON "Trade"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Trade_userId_status_openedAt_idx" ON "Trade"("userId", "status", "openedAt");

-- CreateIndex
CREATE INDEX "Trade_status_expiresAt_idx" ON "Trade"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Trade_accountId_openedAt_idx" ON "Trade"("accountId", "openedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Swap_idempotencyKey_key" ON "Swap"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Swap_accountId_createdAt_idx" ON "Swap"("accountId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Instrument" ADD CONSTRAINT "Instrument_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_fromAssetId_fkey" FOREIGN KEY ("fromAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_toAssetId_fkey" FOREIGN KEY ("toAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "Instrument" ADD CONSTRAINT "Instrument_price_positive" CHECK ("price" IS NULL OR "price" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_stake_positive" CHECK ("stake" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_leverage_range" CHECK ("leverage" BETWEEN 1 AND 100);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_duration_allowed" CHECK ("durationSeconds" IN (120, 600, 1800, 3600, 86400));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_entry_positive" CHECK ("entryPrice" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_targets_positive" CHECK (("takeProfit" IS NULL OR "takeProfit" > 0) AND ("stopLoss" IS NULL OR "stopLoss" > 0));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_expiry_after_open" CHECK ("expiresAt" > "openedAt");
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_close_consistent" CHECK (
  ("status" = 'OPEN' AND "closeReason" IS NULL AND "closedAt" IS NULL AND "pnl" IS NULL AND "exitPrice" IS NULL)
  OR ("status" = 'CLOSED' AND "closeReason" IS NOT NULL AND "closedAt" IS NOT NULL AND "pnl" IS NOT NULL)
);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_exit_price" CHECK (
  "closeReason" IS NULL OR "closeReason" = 'ADMIN_RESULT' OR ("exitPrice" IS NOT NULL AND "exitPrice" > 0)
);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_loss_capped" CHECK ("pnl" IS NULL OR "pnl" >= -"stake");
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_simulated_only_admin_result" CHECK ("simulated" = ("closeReason" IS NOT DISTINCT FROM 'ADMIN_RESULT'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_admin_close_has_actor" CHECK (
  "closeReason" IS NULL OR "closeReason" NOT IN ('ADMIN_LIVE', 'ADMIN_RESULT') OR "closedBy" IS NOT NULL
);
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_amounts_positive" CHECK ("fromAmount" > 0 AND "toAmount" > 0 AND "fromPriceUsd" > 0 AND "toPriceUsd" > 0);
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_distinct_assets" CHECK ("fromAssetId" <> "toAssetId");

-- A trade moves OPEN to CLOSED once: a closed row can never change again, and trades are never deleted.
CREATE OR REPLACE FUNCTION trade_close_once() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'Trade % is closed and cannot change', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Trade_close_once" BEFORE UPDATE ON "Trade"
  FOR EACH ROW EXECUTE FUNCTION trade_close_once();
CREATE TRIGGER "Trade_no_delete" BEFORE DELETE ON "Trade"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "Swap_append_only" BEFORE UPDATE OR DELETE ON "Swap"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
```

- [ ] **Step 6: Apply, generate, and check the schema and migrations agree**

Run: `pnpm db:deploy`
Expected: "Applying migration `20261207120000_trade_ledger_types`" and "`20261207120100_markets_trade`", then "All migrations have been successfully applied."

Run: `pnpm db:generate`, then restart the dev server if it is running.

Check for drift between the migrations and the schema (read-only, it changes nothing):
Run: `pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
Expected: only `DROP INDEX "user_name_trgm";` and `DROP INDEX "user_email_trgm";` (the raw-SQL indexes Prisma does not model; CHECKs and triggers are invisible to the diff). Any statement about `Instrument`, `Watchlist`, `Trade`, `Swap` or `LedgerEntryType` means the SQL above and the schema disagree: fix the SQL by hand, never by `migrate dev`. If Prisma rejects the flags, run `pnpm exec prisma migrate diff --help` and use the flags that compare "the database the config points at" with "the schema file".

- [ ] **Step 7: Run the test to verify it passes**

Run: `pnpm test:db src/lib/trades/schema.db.test.ts`
Expected: PASS, 11 tests. (The test database is migrated by `src/test/db-global-setup.ts` with `prisma migrate deploy`.)

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261207120000_trade_ledger_types prisma/migrations/20261207120100_markets_trade src/lib/trades/schema.db.test.ts
git commit -m "feat: instrument, watchlist, trade and swap tables with ledger types and constraints

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Trade labels and money math

**Files:**
- Create: `src/lib/trades/labels.ts` (browser-safe: no Prisma runtime, no Node modules)
- Create: `src/lib/trades/math.ts` (server only)
- Test: `src/lib/trades/math.test.ts`

**Interfaces:**
- Consumes: `dec`, `Dec`, `ZERO`, `toDecimal`, `Amount` from `@/lib/ledger/decimal`; `ValidationError` from `@/lib/ledger/errors`; enums `TradeCloseReason`, `InstrumentCategory` (type-only).
- Produces (`labels.ts`): `DURATIONS` (`readonly [120, 600, 1800, 3600, 86400]`), `type DurationSeconds`, `DURATION_LABEL: Record<DurationSeconds, string>`, `SHORT_DURATION: Record<DurationSeconds, string>`, `LEVERAGE = { min: 1, max: 100, default: 5 }`, `MIN_STAKE_USD = "1"`, `MIN_SWAP_USD = "1"`, `MAX_OPEN_TRADES = 20`, `type Direction = "BUY" | "SELL"`, `DIRECTION_LABEL`, `CLOSE_REASON_LABEL: Record<TradeCloseReason, string>`, `CATEGORY_LABEL: Record<InstrumentCategory, string>`, `TICKET_CATEGORIES` (`["CRYPTO", "FOREX", "COMMODITY"]`), `SIMULATED_LABEL = "Simulated result set by admin"`, `DEMO_BANNER = "Demo account: results are simulated"`, `RESULT_DEMO_ONLY = "Results can only be set on demo accounts"`, `ALREADY_CLOSED = "This trade is already closed"`.
- Produces (`math.ts`): `USD_SCALE = 4`; `computePnl(input: { stake: Amount; leverage: number; direction: Direction; entry: Amount; exit: Amount }): Prisma.Decimal`; `parseDirection(raw: string): Direction`; `parseLeverage(raw: string): number`; `parseDuration(raw: string): DurationSeconds`; `parseTarget(raw: string | undefined, what: "take-profit" | "stop-loss"): Prisma.Decimal | null`; `validateTargets(input: { direction: Direction; entry: Amount; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null }): void`; `expiryOf(openedAt: Date, seconds: number): Date`; `convertAmount(fromAmount: Amount, fromPriceUsd: Amount, toPriceUsd: Amount, toScale: number): Prisma.Decimal`; `parseResult(raw: string, stake: Amount, leverage: number): Prisma.Decimal`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/math.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import {
  computePnl, convertAmount, expiryOf, parseDirection, parseDuration, parseLeverage, parseResult, parseTarget, validateTargets,
} from "@/lib/trades/math";

const pnl = (direction: "BUY" | "SELL", entry: string, exit: string, stake = "100", leverage = 5) =>
  computePnl({ stake, leverage, direction, entry, exit }).toFixed();

describe("computePnl", () => {
  it("follows the price for a Buy and against it for a Sell", () => {
    expect(pnl("BUY", "50000", "51000")).toBe("10");
    expect(pnl("SELL", "50000", "51000")).toBe("-10");
    expect(pnl("SELL", "50000", "49000")).toBe("10");
    expect(pnl("BUY", "50000", "49000")).toBe("-10");
  });

  it("is exactly zero (never minus zero) when the price did not move", () => {
    expect(pnl("BUY", "50000", "50000")).toBe("0");
    expect(pnl("SELL", "1.08", "1.08")).toBe("0");
  });

  it("caps a loss at the stake, at 100x and beyond", () => {
    expect(pnl("BUY", "50000", "49000", "100", 100)).toBe("-100");
    expect(pnl("SELL", "50000", "75000", "100", 100)).toBe("-100");
    expect(pnl("BUY", "50000", "49500", "100", 100)).toBe("-100"); // exactly -1%: -100
    expect(pnl("BUY", "50000", "49750", "100", 100)).toBe("-50");
  });

  it("does not cap a profit", () => {
    expect(pnl("BUY", "50000", "75000", "100", 100)).toBe("5000");
  });

  it("rounds toward zero at 4 decimals and works with tiny prices", () => {
    expect(pnl("BUY", "0.000001", "0.0000011", "1", 3)).toBe("0.3");
    expect(pnl("BUY", "3", "4", "1", 1)).toBe("0.3333");
    expect(pnl("BUY", "3", "2", "1", 1)).toBe("-0.3333");
    expect(pnl("BUY", "50000", "50000.0001", "1", 1)).toBe("0");
  });

  it("refuses a zero or negative price or stake", () => {
    expect(() => pnl("BUY", "0", "1")).toThrow(ValidationError);
    expect(() => pnl("BUY", "1", "-1")).toThrow(ValidationError);
    expect(() => pnl("BUY", "1", "2", "0")).toThrow(ValidationError);
  });
});

describe("form input parsing", () => {
  it("accepts only BUY or SELL", () => {
    expect(parseDirection("BUY")).toBe("BUY");
    expect(parseDirection("SELL")).toBe("SELL");
    for (const bad of ["buy", "HOLD", "", " BUY"]) expect(() => parseDirection(bad)).toThrow("Choose Buy or Sell");
  });

  it("accepts whole leverage from 1 to 100 only", () => {
    expect(parseLeverage("1")).toBe(1);
    expect(parseLeverage("100")).toBe(100);
    for (const bad of ["0", "101", "5.5", "-5", "1e2", "abc", "", "0005"]) {
      expect(() => parseLeverage(bad), bad).toThrow("Leverage must be a whole number from 1 to 100");
    }
  });

  it("accepts the five durations only", () => {
    expect(parseDuration("120")).toBe(120);
    expect(parseDuration("86400")).toBe(86400);
    for (const bad of ["61", "0", "", "600.0", "3600s"]) expect(() => parseDuration(bad), bad).toThrow("Choose a duration");
  });

  it("reads an optional take-profit or stop-loss price", () => {
    expect(parseTarget(undefined, "take-profit")).toBeNull();
    expect(parseTarget("  ", "stop-loss")).toBeNull();
    expect(parseTarget("51000.5", "take-profit")?.toFixed()).toBe("51000.5");
    expect(() => parseTarget("0", "take-profit")).toThrow("The take-profit price must be greater than zero");
    expect(() => parseTarget("abc", "stop-loss")).toThrow(ValidationError);
    expect(() => parseTarget("1." + "1".repeat(19), "stop-loss")).toThrow("The stop-loss price has too many decimal places");
  });
});

describe("validateTargets", () => {
  const check = (direction: "BUY" | "SELL", tp: string | null, sl: string | null) =>
    validateTargets({ direction, entry: "100", takeProfit: tp === null ? null : dec(tp), stopLoss: sl === null ? null : dec(sl) });

  it("wants the take-profit above and the stop-loss below the entry for a Buy", () => {
    expect(() => check("BUY", "110", "90")).not.toThrow();
    expect(() => check("BUY", "100", null)).toThrow("For a Buy the take-profit must be above the entry price");
    expect(() => check("BUY", null, "100")).toThrow("For a Buy the stop-loss must be below the entry price");
  });

  it("wants the take-profit below and the stop-loss above the entry for a Sell", () => {
    expect(() => check("SELL", "90", "110")).not.toThrow();
    expect(() => check("SELL", "110", null)).toThrow("For a Sell the take-profit must be below the entry price");
    expect(() => check("SELL", null, "90")).toThrow("For a Sell the stop-loss must be above the entry price");
  });

  it("allows neither", () => {
    expect(() => check("BUY", null, null)).not.toThrow();
  });
});

describe("expiryOf", () => {
  it("adds the duration and rounds up to a whole second", () => {
    expect(expiryOf(new Date("2026-12-07T10:00:00.000Z"), 120).toISOString()).toBe("2026-12-07T10:02:00.000Z");
    expect(expiryOf(new Date("2026-12-07T10:00:00.001Z"), 120).toISOString()).toBe("2026-12-07T10:02:01.000Z");
    expect(expiryOf(new Date("2026-12-07T10:00:00.999Z"), 86400).toISOString()).toBe("2026-12-08T10:00:01.000Z");
  });
});

describe("convertAmount", () => {
  it("converts at the two USD prices and rounds down to the target scale", () => {
    expect(convertAmount("100", "1", "50000", 8).toFixed()).toBe("0.002");
    expect(convertAmount("100", "1", "30000", 8).toFixed()).toBe("0.00333333");
    expect(convertAmount("0.01", "45000", "1", 4).toFixed()).toBe("450");
    expect(convertAmount("1", "1", "3", 4).toFixed()).toBe("0.3333");
  });

  it("rounds dust down to zero rather than up", () => {
    expect(convertAmount("0.00000001", "1", "50000", 8).toFixed()).toBe("0");
  });
});

describe("parseResult", () => {
  it("accepts a signed USD amount between minus the stake and the stake times the leverage", () => {
    expect(parseResult("25", "100", 5).toFixed()).toBe("25");
    expect(parseResult("-100", "100", 5).toFixed()).toBe("-100");
    expect(parseResult("500", "100", 5).toFixed()).toBe("500");
    expect(parseResult("-0", "100", 5).toFixed()).toBe("0");
  });

  it("refuses a loss above the stake, a result above stake times leverage, too many decimals and junk", () => {
    expect(() => parseResult("-100.01", "100", 5)).toThrow("A loss cannot be more than the stake (100 USD)");
    expect(() => parseResult("500.01", "100", 5)).toThrow("A result cannot be more than the stake times the leverage (500 USD)");
    expect(() => parseResult("1.00001", "100", 5)).toThrow("The result has too many decimal places (maximum 4)");
    expect(() => parseResult("", "100", 5)).toThrow("Enter the result in USD");
    expect(() => parseResult("1e3", "100", 5)).toThrow(ValidationError);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/trades/math.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/math"".

- [ ] **Step 3: Write the labels**

Create `src/lib/trades/labels.ts`:

```ts
// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
import type { InstrumentCategory, TradeCloseReason } from "@/generated/prisma/enums";

export const DURATIONS = [120, 600, 1800, 3600, 86400] as const;
export type DurationSeconds = (typeof DURATIONS)[number];
export const DURATION_LABEL: Record<DurationSeconds, string> = {
  120: "2 minutes", 600: "10 minutes", 1800: "30 minutes", 3600: "1 hour", 86400: "1 day",
};
export const SHORT_DURATION: Record<DurationSeconds, string> = { 120: "2m", 600: "10m", 1800: "30m", 3600: "1h", 86400: "1d" };

export const LEVERAGE = { min: 1, max: 100, default: 5 } as const;

/** USD limits, as decimal strings. One place to change them. */
export const MIN_STAKE_USD = "1";
export const MIN_SWAP_USD = "1";
export const MAX_OPEN_TRADES = 20;

export type Direction = "BUY" | "SELL";
export const DIRECTION_LABEL: Record<Direction, string> = { BUY: "Buy", SELL: "Sell" };

export const CLOSE_REASON_LABEL: Record<TradeCloseReason, string> = {
  EXPIRY: "Expired",
  TAKE_PROFIT: "Take profit",
  STOP_LOSS: "Stop loss",
  USER: "Closed by you",
  ADMIN_LIVE: "Closed by admin",
  ADMIN_RESULT: "Simulated result",
};

export const CATEGORY_LABEL: Record<InstrumentCategory, string> = { CRYPTO: "Crypto", STOCK: "Stock", FOREX: "Forex", COMMODITY: "Commodities" };
export const MARKET_TABS: readonly InstrumentCategory[] = ["CRYPTO", "STOCK", "FOREX", "COMMODITY"];
export const TICKET_CATEGORIES: readonly InstrumentCategory[] = ["CRYPTO", "FOREX", "COMMODITY"];

export const SIMULATED_LABEL = "Simulated result set by admin";
export const DEMO_BANNER = "Demo account: results are simulated";
export const RESULT_DEMO_ONLY = "Results can only be set on demo accounts";
export const ALREADY_CLOSED = "This trade is already closed";
export const STOCK_NOTE = "Indicative price, trading not available";
export const FOREX_NOTE = "Forex and gold are priced from Binance USDT pairs (USDT shown as USD), so they can differ slightly from interbank rates.";
```

- [ ] **Step 4: Write the math**

Create `src/lib/trades/math.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import { Dec, ZERO, dec, toDecimal, type Amount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { DURATIONS, LEVERAGE, type Direction, type DurationSeconds } from "@/lib/trades/labels";

/** The USD asset's scale. A P&L is posted to the ledger in USD, so it is rounded to this. */
export const USD_SCALE = 4;
const PRICE_DECIMALS = 18;

function positive(value: Amount, what: string): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (!decimal.gt(0)) throw new ValidationError(`${what} must be greater than zero`);
  return decimal;
}

/**
 * stake × leverage × direction × (exit ÷ entry − 1), rounded toward zero at 4 decimals (never pays more profit or charges
 * more loss than the movement), then clamped so a loss is never more than the stake.
 */
export function computePnl(input: { stake: Amount; leverage: number; direction: Direction; entry: Amount; exit: Amount }): Prisma.Decimal {
  const stake = positive(input.stake, "The stake");
  const entry = positive(input.entry, "The entry price");
  const exit = positive(input.exit, "The exit price");
  const sign = input.direction === "BUY" ? 1 : -1;
  const raw = dec(stake).times(input.leverage).times(sign).times(dec(exit).div(entry).minus(1));
  const rounded = raw.toDecimalPlaces(USD_SCALE, Dec.ROUND_DOWN);
  if (rounded.lt(dec(stake).neg())) return dec(stake).neg();
  return rounded.isZero() ? ZERO : rounded;
}

export function parseDirection(raw: string): Direction {
  if (raw === "BUY" || raw === "SELL") return raw;
  throw new ValidationError("Choose Buy or Sell");
}

export function parseLeverage(raw: string): number {
  if (!/^[1-9]\d{0,2}$/.test(raw)) throw new ValidationError("Leverage must be a whole number from 1 to 100");
  const value = Number(raw);
  if (value < LEVERAGE.min || value > LEVERAGE.max) throw new ValidationError("Leverage must be a whole number from 1 to 100");
  return value;
}

export function parseDuration(raw: string): DurationSeconds {
  const found = DURATIONS.find((seconds) => String(seconds) === raw);
  if (found === undefined) throw new ValidationError("Choose a duration");
  return found;
}

/** An optional price level. Empty means "not set". */
export function parseTarget(raw: string | undefined, what: "take-profit" | "stop-loss"): Prisma.Decimal | null {
  const text = raw?.trim() ?? "";
  if (!text) return null;
  const value = positive(text, `The ${what} price`);
  if (value.decimalPlaces() > PRICE_DECIMALS) throw new ValidationError(`The ${what} price has too many decimal places`);
  return value;
}

export function validateTargets(input: { direction: Direction; entry: Amount; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null }): void {
  const entry = dec(toDecimal(input.entry));
  const { takeProfit, stopLoss } = input;
  if (input.direction === "BUY") {
    if (takeProfit && !takeProfit.gt(entry)) throw new ValidationError("For a Buy the take-profit must be above the entry price");
    if (stopLoss && !stopLoss.lt(entry)) throw new ValidationError("For a Buy the stop-loss must be below the entry price");
  } else {
    if (takeProfit && !takeProfit.lt(entry)) throw new ValidationError("For a Sell the take-profit must be below the entry price");
    if (stopLoss && !stopLoss.gt(entry)) throw new ValidationError("For a Sell the stop-loss must be above the entry price");
  }
}

/** Rounded up to a whole second, so a one-second candle starts exactly at the expiry moment. */
export function expiryOf(openedAt: Date, seconds: number): Date {
  return new Date(Math.ceil((openedAt.getTime() + seconds * 1000) / 1000) * 1000);
}

/** fromAmount × fromPriceUsd ÷ toPriceUsd, rounded down to the target asset's scale. */
export function convertAmount(fromAmount: Amount, fromPriceUsd: Amount, toPriceUsd: Amount, toScale: number): Prisma.Decimal {
  const usd = dec(positive(fromAmount, "The amount")).times(positive(fromPriceUsd, "The price"));
  return usd.div(positive(toPriceUsd, "The price")).toDecimalPlaces(toScale, Dec.ROUND_DOWN);
}

/** An admin's demo result: a signed USD amount, never below minus the stake, never above stake × leverage (a typo guard). */
export function parseResult(raw: string, stake: Amount, leverage: number): Prisma.Decimal {
  const text = raw.trim();
  if (!text) throw new ValidationError("Enter the result in USD");
  const value = toDecimal(text);
  if (value.decimalPlaces() > USD_SCALE) throw new ValidationError(`The result has too many decimal places (maximum ${USD_SCALE})`);
  const floor = dec(toDecimal(stake)).neg();
  if (value.lt(floor)) throw new ValidationError(`A loss cannot be more than the stake (${floor.neg().toFixed()} USD)`);
  const ceiling = dec(toDecimal(stake)).times(leverage);
  if (value.gt(ceiling)) throw new ValidationError(`A result cannot be more than the stake times the leverage (${ceiling.toFixed()} USD)`);
  return value.isZero() ? ZERO : value;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test src/lib/trades/math.test.ts`
Expected: PASS, 18 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/trades/labels.ts src/lib/trades/math.ts src/lib/trades/math.test.ts
git commit -m "feat: trade labels, P&L with the stake cap, input parsing and convert rounding

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Feed types and candle scanning

**Files:**
- Create: `src/lib/markets/types.ts`
- Create: `src/lib/trades/candles.ts`
- Test: `src/lib/trades/candles.test.ts`

**Interfaces:**
- Consumes: `Direction` from `@/lib/trades/labels` (Task 2).
- Produces (`types.ts`): `type Interval = "1s" | "1m"`; `INTERVAL_MS: Record<Interval, number>`; `type Ticker = { price: Prisma.Decimal; change24h: Prisma.Decimal | null }`; `type Candle = { openTime: number; open: Prisma.Decimal; high: Prisma.Decimal; low: Prisma.Decimal; close: Prisma.Decimal }`; `interface PriceFeed { readonly name: "binance" | "stub" | "test"; tickers(symbols: string[]): Promise<Map<string, Ticker>>; candles(symbol: string, interval: Interval, startMs: number, endMs: number): Promise<Candle[]> }`; `class FeedError extends Error`.
- Produces (`candles.ts`): `type Touch = { reason: "TAKE_PROFIT" | "STOP_LOSS"; price: Prisma.Decimal; at: number }`; `firstTouch(candles: Candle[], targets: { direction: Direction; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null }): Touch | null`; `type ScanWindow = { interval: Interval; start: number; end: number }`; `scanWindows(fromMs: number, toMs: number): ScanWindow[]`; `priceAt(candles: Candle[], atMs: number): Prisma.Decimal | null`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/candles.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import type { Candle } from "@/lib/markets/types";
import { firstTouch, priceAt, scanWindows } from "@/lib/trades/candles";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const c = (openTime: number, open: string, high = open, low = open, close = open): Candle => ({
  openTime, open: dec(open), high: dec(high), low: dec(low), close: dec(close),
});
const buy = { direction: "BUY" as const, takeProfit: dec("50500"), stopLoss: dec("49000") };
const sell = { direction: "SELL" as const, takeProfit: dec("49500"), stopLoss: dec("51000") };

describe("firstTouch", () => {
  it("finds a Buy take-profit by the candle high and returns the level itself", () => {
    const touch = firstTouch([c(T0, "50000"), c(T0 + 60_000, "50000", "50600", "49990")], buy);
    expect(touch).toEqual({ reason: "TAKE_PROFIT", price: dec("50500"), at: T0 + 60_000 });
  });

  it("finds a Buy stop-loss by the candle low", () => {
    expect(firstTouch([c(T0, "50000", "50100", "48900")], buy)).toMatchObject({ reason: "STOP_LOSS", at: T0 });
  });

  it("finds a Sell take-profit by the low and a Sell stop-loss by the high", () => {
    expect(firstTouch([c(T0, "50000", "50000", "49400")], sell)).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(firstTouch([c(T0, "50000", "51000", "50000")], sell)).toMatchObject({ reason: "STOP_LOSS" });
  });

  it("lets the stop-loss win when both are touched inside one candle", () => {
    expect(firstTouch([c(T0, "50000", "50600", "48900")], buy)).toMatchObject({ reason: "STOP_LOSS", price: dec("49000") });
    expect(firstTouch([c(T0, "50000", "51000", "49400")], sell)).toMatchObject({ reason: "STOP_LOSS", price: dec("51000") });
  });

  it("takes the earliest touch even when the candles arrive out of order", () => {
    const late = c(T0 + 120_000, "50000", "50100", "48000");
    const early = c(T0 + 60_000, "50000", "50700", "49900");
    expect(firstTouch([late, early], buy)).toMatchObject({ reason: "TAKE_PROFIT", at: T0 + 60_000 });
  });

  it("returns null with no touch, no targets or no candles", () => {
    expect(firstTouch([c(T0, "50000", "50400", "49100")], buy)).toBeNull();
    expect(firstTouch([c(T0, "1", "99999", "0.0001")], { direction: "BUY", takeProfit: null, stopLoss: null })).toBeNull();
    expect(firstTouch([], buy)).toBeNull();
  });
});

describe("scanWindows", () => {
  it("uses 1-minute candles for whole minutes only", () => {
    expect(scanWindows(T0, T0 + 120_000)).toEqual([{ interval: "1m", start: T0, end: T0 + 120_000 }]);
  });

  it("uses 1-second candles for the partial minutes at both ends, skipping the second the trade opened in", () => {
    expect(scanWindows(T0 + 500, T0 + 150_000)).toEqual([
      { interval: "1s", start: T0 + 1_000, end: T0 + 60_000 },
      { interval: "1m", start: T0 + 60_000, end: T0 + 120_000 },
      { interval: "1s", start: T0 + 120_000, end: T0 + 150_000 },
    ]);
  });

  it("uses only 1-second candles inside one minute, and nothing for an empty range", () => {
    expect(scanWindows(T0 + 10_000, T0 + 50_400)).toEqual([{ interval: "1s", start: T0 + 10_000, end: T0 + 50_000 }]);
    expect(scanWindows(T0 + 10_000, T0 + 10_500)).toEqual([]);
    expect(scanWindows(T0 + 10_000, T0)).toEqual([]);
  });
});

describe("priceAt", () => {
  it("is the open of the candle that starts at the moment", () => {
    expect(priceAt([c(T0 - 1_000, "1", "1", "1", "2"), c(T0, "3", "4", "2", "3.5")], T0)?.toFixed()).toBe("3");
  });

  it("falls back to the close of the latest candle before the moment when that second had no trades", () => {
    expect(priceAt([c(T0 - 5_000, "1", "1", "1", "1.5"), c(T0 - 2_000, "2", "2", "2", "2.5"), c(T0 + 1_000, "9")], T0)?.toFixed()).toBe("2.5");
  });

  it("is null when nothing is known at or before the moment", () => {
    expect(priceAt([c(T0 + 1_000, "9")], T0)).toBeNull();
    expect(priceAt([], T0)).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/trades/candles.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/candles"".

- [ ] **Step 3: Write the feed types**

Create `src/lib/markets/types.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";

export type Interval = "1s" | "1m";
export const INTERVAL_MS: Record<Interval, number> = { "1s": 1_000, "1m": 60_000 };

/** The last traded price and the 24-hour change in percent, as the feed quotes the symbol. */
export type Ticker = { price: Prisma.Decimal; change24h: Prisma.Decimal | null };

/** One closed candle. `openTime` is epoch milliseconds. */
export type Candle = { openTime: number; open: Prisma.Decimal; high: Prisma.Decimal; low: Prisma.Decimal; close: Prisma.Decimal };

export interface PriceFeed {
  readonly name: "binance" | "stub" | "test";
  /** Tickers by feed symbol. A symbol the feed does not know is absent. Throws FeedError when the feed cannot be read at all. */
  tickers(symbols: string[]): Promise<Map<string, Ticker>>;
  /** Every candle whose open time is in [startMs, endMs) and which has closed by endMs, oldest first. Throws FeedError when unreadable. */
  candles(symbol: string, interval: Interval, startMs: number, endMs: number): Promise<Candle[]>;
}

/** The feed could not be read or answered nonsense. Never shown to a user as is. */
export class FeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedError";
  }
}
```

- [ ] **Step 4: Write the candle scanning**

Create `src/lib/trades/candles.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import type { Candle, Interval } from "@/lib/markets/types";
import type { Direction } from "@/lib/trades/labels";

export type Touch = { reason: "TAKE_PROFIT" | "STOP_LOSS"; price: Prisma.Decimal; at: number };
type Targets = { direction: Direction; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null };

/**
 * The first candle in which the price reached the take-profit or the stop-loss. Inside one candle the order of the high and
 * the low is unknown, so when both levels fall in the same candle the stop-loss wins. The exit price is the level itself.
 */
export function firstTouch(candles: Candle[], targets: Targets): Touch | null {
  const { direction, takeProfit, stopLoss } = targets;
  if (!takeProfit && !stopLoss) return null;
  for (const candle of [...candles].sort((a, b) => a.openTime - b.openTime)) {
    const stopHit = stopLoss !== null && (direction === "BUY" ? candle.low.lte(stopLoss) : candle.high.gte(stopLoss));
    if (stopHit) return { reason: "STOP_LOSS", price: stopLoss, at: candle.openTime };
    const profitHit = takeProfit !== null && (direction === "BUY" ? candle.high.gte(takeProfit) : candle.low.lte(takeProfit));
    if (profitHit) return { reason: "TAKE_PROFIT", price: takeProfit, at: candle.openTime };
  }
  return null;
}

export type ScanWindow = { interval: Interval; start: number; end: number };

/**
 * Splits [from, to) for scanning: whole minutes with 1-minute candles, the partial minutes at both ends with 1-second candles.
 * The second the trade opened in is skipped (its candle holds trades from before the opening), and the end is cut to a whole
 * second so only closed candles are asked for.
 */
export function scanWindows(fromMs: number, toMs: number): ScanWindow[] {
  const from = Math.ceil(fromMs / 1000) * 1000;
  const to = Math.floor(toMs / 1000) * 1000;
  if (to <= from) return [];
  const firstMinute = Math.ceil(from / 60_000) * 60_000;
  const lastMinute = Math.floor(to / 60_000) * 60_000;
  if (lastMinute <= firstMinute) return [{ interval: "1s", start: from, end: to }];
  const windows: ScanWindow[] = [];
  if (from < firstMinute) windows.push({ interval: "1s", start: from, end: firstMinute });
  windows.push({ interval: "1m", start: firstMinute, end: lastMinute });
  if (lastMinute < to) windows.push({ interval: "1s", start: lastMinute, end: to });
  return windows;
}

/**
 * The price at a moment: the open of the candle starting exactly then, otherwise (no trade in that second) the close of the
 * latest candle before it. Null when nothing at or before the moment is known: the caller must not guess.
 */
export function priceAt(candles: Candle[], atMs: number): Prisma.Decimal | null {
  const exact = candles.find((candle) => candle.openTime === atMs);
  if (exact) return exact.open;
  const before = candles.filter((candle) => candle.openTime < atMs).sort((a, b) => b.openTime - a.openTime)[0];
  return before ? before.close : null;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test src/lib/trades/candles.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/markets/types.ts src/lib/trades/candles.ts src/lib/trades/candles.test.ts
git commit -m "feat: price feed types, first-touch scanning with stop-loss priority, scan windows and price at a moment

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Binance feed client with recorded fixtures

**Files:**
- Create: `src/lib/markets/binance.ts`
- Create: `src/lib/markets/fixtures/ticker-24hr.json`, `ticker-eurusdt.json`, `error-invalid-symbol.json`, `klines-1m.json`, `klines-malformed.json`
- Test: `src/lib/markets/binance.test.ts`

**Interfaces:**
- Consumes: `PriceFeed`, `Ticker`, `Candle`, `Interval`, `INTERVAL_MS`, `FeedError` (Task 3); `dec` from `@/lib/ledger/decimal`.
- Produces: `BINANCE_HOSTS: readonly string[]`; `parseFeedPrice(raw: unknown): Prisma.Decimal | null`; `parseFeedPercent(raw: unknown): Prisma.Decimal | null`; `createBinanceFeed(fetchImpl?: typeof fetch): PriceFeed` (name `"binance"`).

Binance facts this relies on (public REST, no key): `GET /api/v3/ticker/24hr?symbols=["A","B"]` returns an array of objects with string fields `symbol`, `lastPrice`, `priceChangePercent` (and others); `?symbol=A` returns one object; an unknown symbol anywhere in the request answers HTTP 400 `{"code":-1121,"msg":"Invalid symbol."}`. `GET /api/v3/klines?symbol=&interval=&startTime=&endTime=&limit=` returns arrays `[openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, takerBuyBase, takerBuyQuote, ignore]` with prices as strings, at most 1000 per request. `api.binance.com` answers 451 to US-hosted servers, which is why `data-api.binance.vision` is first.

- [ ] **Step 1: Record the fixtures**

Create `src/lib/markets/fixtures/ticker-24hr.json` (two real-shaped rows, then one bad row of each kind the parser must drop):

```json
[
  {
    "symbol": "BTCUSDT", "priceChange": "617.29000000", "priceChangePercent": "1.250", "weightedAvgPrice": "49712.11845612",
    "prevClosePrice": "49382.72000000", "lastPrice": "50000.01000000", "lastQty": "0.00106000", "bidPrice": "50000.00000000",
    "bidQty": "3.01522000", "askPrice": "50000.01000000", "askQty": "0.81003000", "openPrice": "49382.72000000",
    "highPrice": "50311.00000000", "lowPrice": "49016.45000000", "volume": "18235.25512000", "quoteVolume": "906516382.41270540",
    "openTime": 1796551200000, "closeTime": 1796637599999, "firstId": 5432101, "lastId": 6543210, "count": 1111110
  },
  {
    "symbol": "ETHUSDT", "priceChange": "-20.16000000", "priceChangePercent": "-0.800", "weightedAvgPrice": "2510.44120318",
    "prevClosePrice": "2520.17000000", "lastPrice": "2500.00000000", "lastQty": "0.04290000", "bidPrice": "2499.99000000",
    "bidQty": "28.15060000", "askPrice": "2500.00000000", "askQty": "11.38900000", "openPrice": "2520.16000000",
    "highPrice": "2541.80000000", "lowPrice": "2488.02000000", "volume": "311252.54470000", "quoteVolume": "781393009.11522000",
    "openTime": 1796551200000, "closeTime": 1796637599999, "firstId": 1234501, "lastId": 1534500, "count": 300000
  },
  { "symbol": "BADUSDT", "priceChangePercent": "1.0", "lastPrice": "abc" },
  { "symbol": "ZEROUSDT", "priceChangePercent": "0.0", "lastPrice": "0.00000000" },
  { "symbol": "NEGUSDT", "priceChangePercent": "0.0", "lastPrice": "-1.00000000" },
  { "symbol": "HUGEUSDT", "priceChangePercent": "0.0", "lastPrice": "1000000000000000.00000000" },
  { "symbol": "EXPUSDT", "priceChangePercent": "0.0", "lastPrice": "1e5" },
  { "symbol": "NOPCTUSDT", "priceChangePercent": "n/a", "lastPrice": "2.00000000" },
  { "lastPrice": "5.00000000" },
  "not an object"
]
```

Create `src/lib/markets/fixtures/ticker-eurusdt.json`:

```json
{
  "symbol": "EURUSDT", "priceChange": "0.00210000", "priceChangePercent": "0.195", "weightedAvgPrice": "1.08012345",
  "prevClosePrice": "1.07790000", "lastPrice": "1.08000000", "lastQty": "120.00000000", "bidPrice": "1.07990000",
  "bidQty": "5021.00000000", "askPrice": "1.08000000", "askQty": "3310.00000000", "openPrice": "1.07790000",
  "highPrice": "1.08120000", "lowPrice": "1.07700000", "volume": "11833411.00000000", "quoteVolume": "12781104.43000000",
  "openTime": 1796551200000, "closeTime": 1796637599999, "firstId": 9001, "lastId": 19001, "count": 10001
}
```

Create `src/lib/markets/fixtures/error-invalid-symbol.json`:

```json
{ "code": -1121, "msg": "Invalid symbol." }
```

Create `src/lib/markets/fixtures/klines-1m.json` (three minutes from 2026-12-07T10:00:00Z):

```json
[
  [1796637600000, "50000.00000000", "50120.00000000", "49950.00000000", "50100.00000000", "12.10000000", 1796637659999, "605120.00000000", 812, "6.00000000", "300100.00000000", "0"],
  [1796637660000, "50100.00000000", "50600.00000000", "50050.00000000", "50550.00000000", "20.00000000", 1796637719999, "1009000.00000000", 1400, "11.00000000", "555000.00000000", "0"],
  [1796637720000, "50550.00000000", "50560.00000000", "50400.00000000", "50410.00000000", "8.00000000", 1796637779999, "404000.00000000", 600, "3.00000000", "151000.00000000", "0"]
]
```

Create `src/lib/markets/fixtures/klines-malformed.json`:

```json
[[1796637600000, "abc", "1", "1", "1", "0", 1796637659999, "0", 0, "0", "0", "0"]]
```

- [ ] **Step 2: Write the failing test**

Create `src/lib/markets/binance.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { BINANCE_HOSTS, createBinanceFeed, parseFeedPercent, parseFeedPrice } from "@/lib/markets/binance";
import { FeedError } from "@/lib/markets/types";
import invalidSymbol from "@/lib/markets/fixtures/error-invalid-symbol.json";
import klines1m from "@/lib/markets/fixtures/klines-1m.json";
import klinesMalformed from "@/lib/markets/fixtures/klines-malformed.json";
import ticker24hr from "@/lib/markets/fixtures/ticker-24hr.json";
import tickerEur from "@/lib/markets/fixtures/ticker-eurusdt.json";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch that answers from a function of the URL and records every URL it was called with. */
function fakeFetch(answer: (url: string) => Response | Error) {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const result = answer(url);
    if (result instanceof Error) throw result;
    return result;
  }) as typeof fetch;
  return { fn, calls };
}

describe("parseFeedPrice and parseFeedPercent", () => {
  it("accept plain positive decimals below a trillion only", () => {
    expect(parseFeedPrice("50000.01000000")?.toFixed()).toBe("50000.01");
    expect(parseFeedPrice("0.00000001")?.toFixed()).toBe("0.00000001");
    for (const bad of ["0", "0.000", "-1", "1e5", "abc", "", " 1", "1000000000000", 5, null, undefined]) {
      expect(parseFeedPrice(bad), String(bad)).toBeNull();
    }
  });

  it("accept a signed percentage", () => {
    expect(parseFeedPercent("-0.800")?.toFixed()).toBe("-0.8");
    expect(parseFeedPercent("n/a")).toBeNull();
    expect(parseFeedPercent("1000000")).toBeNull();
  });
});

describe("tickers", () => {
  it("reads the batch from the first host and drops malformed, zero, negative, huge and unnamed rows", async () => {
    const { fn, calls } = fakeFetch(() => json(ticker24hr));
    const feed = createBinanceFeed(fn);
    const tickers = await feed.tickers(["BTCUSDT", "ETHUSDT", "BADUSDT"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].startsWith(`${BINANCE_HOSTS[0]}/api/v3/ticker/24hr?symbols=`)).toBe(true);
    expect(decodeURIComponent(calls[0])).toContain('["BTCUSDT","ETHUSDT","BADUSDT"]');
    expect([...tickers.keys()].sort()).toEqual(["BTCUSDT", "ETHUSDT", "NOPCTUSDT"]);
    expect(tickers.get("BTCUSDT")?.price.toFixed()).toBe("50000.01");
    expect(tickers.get("BTCUSDT")?.change24h?.toFixed()).toBe("1.25");
    expect(tickers.get("NOPCTUSDT")?.change24h).toBeNull();
  });

  it("never puts a symbol that is not plain capitals and digits into the URL", async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    await createBinanceFeed(fn).tickers(["BTCUSDT", 'X"]&a=1', "eth"]);
    expect(decodeURIComponent(calls[0])).toContain('["BTCUSDT"]');
  });

  it("asks nothing for an empty list and returns an empty map for an empty answer", async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    const feed = createBinanceFeed(fn);
    expect((await feed.tickers([])).size).toBe(0);
    expect(calls).toHaveLength(0);
    expect((await feed.tickers(["BTCUSDT"])).size).toBe(0);
  });

  it("falls back to the second host on a network error, a timeout, 451 or a 5xx", async () => {
    for (const first of [new TypeError("fetch failed"), json({}, 451), json({}, 503), json({}, 429)]) {
      const { fn, calls } = fakeFetch((url) => (url.startsWith(BINANCE_HOSTS[0]) ? first : json(ticker24hr)));
      const tickers = await createBinanceFeed(fn).tickers(["BTCUSDT"]);
      expect(tickers.get("BTCUSDT")?.price.toFixed()).toBe("50000.01");
      expect(calls[1].startsWith(BINANCE_HOSTS[1])).toBe(true);
    }
  });

  it("throws FeedError when both hosts fail, or a host answers something that is not a list", async () => {
    await expect(createBinanceFeed(fakeFetch(() => new TypeError("down")).fn).tickers(["BTCUSDT"])).rejects.toThrow(FeedError);
    const html = fakeFetch(() => new Response("<html>maintenance</html>", { status: 200 }));
    await expect(createBinanceFeed(html.fn).tickers(["BTCUSDT"])).rejects.toThrow(FeedError);
    await expect(createBinanceFeed(fakeFetch(() => json({ hello: 1 })).fn).tickers(["BTCUSDT"])).rejects.toThrow(FeedError);
  });

  it("asks one symbol at a time when one unknown symbol makes the batch fail, and leaves the unknown one out", async () => {
    const { fn, calls } = fakeFetch((url) => {
      if (url.includes("symbols=")) return json(invalidSymbol, 400);
      if (url.includes("symbol=EURUSDT")) return json(tickerEur);
      return json(invalidSymbol, 400);
    });
    const tickers = await createBinanceFeed(fn).tickers(["EURUSDT", "GBPUSDT"]);
    expect([...tickers.keys()]).toEqual(["EURUSDT"]);
    expect(tickers.get("EURUSDT")?.price.toFixed()).toBe("1.08");
    expect(calls.filter((url) => url.includes("symbol=")).length).toBe(2);
  });
});

describe("candles", () => {
  it("parses klines and keeps only candles that closed inside the window", async () => {
    const { fn, calls } = fakeFetch(() => json(klines1m));
    const candles = await createBinanceFeed(fn).candles("BTCUSDT", "1m", T0, T0 + 120_000);
    expect(calls[0]).toContain("/api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=1796637600000&endTime=1796637719999&limit=1000");
    expect(candles.map((candle) => candle.openTime)).toEqual([T0, T0 + 60_000]);
    expect(candles[1]).toMatchObject({ openTime: T0 + 60_000 });
    expect(candles[1].high.toFixed()).toBe("50600");
    expect(candles[1].low.toFixed()).toBe("50050");
  });

  it("pages through more than 1000 candles", async () => {
    const row = (t: number) => [t, "1", "2", "0.5", "1.5", "0", t + 59_999, "0", 0, "0", "0", "0"];
    const { fn, calls } = fakeFetch((url) => {
      const start = Number(new URL(url).searchParams.get("startTime"));
      const count = start === T0 ? 1000 : 440;
      return json(Array.from({ length: count }, (_, i) => row(start + i * 60_000)));
    });
    const candles = await createBinanceFeed(fn).candles("BTCUSDT", "1m", T0, T0 + 1440 * 60_000);
    expect(candles).toHaveLength(1440);
    expect(calls).toHaveLength(2);
    expect(new URL(calls[1]).searchParams.get("startTime")).toBe(String(T0 + 1000 * 60_000));
  });

  it("throws FeedError on a malformed row, an error status or a non-list answer, never returning a gap", async () => {
    await expect(createBinanceFeed(fakeFetch(() => json(klinesMalformed)).fn).candles("BTCUSDT", "1m", T0, T0 + 60_000)).rejects.toThrow(FeedError);
    await expect(createBinanceFeed(fakeFetch(() => json(invalidSymbol, 400)).fn).candles("NOPE", "1m", T0, T0 + 60_000)).rejects.toThrow(FeedError);
    await expect(createBinanceFeed(fakeFetch(() => json({})).fn).candles("BTCUSDT", "1s", T0, T0 + 1_000)).rejects.toThrow(FeedError);
  });

  it("asks nothing for an empty window", async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    expect(await createBinanceFeed(fn).candles("BTCUSDT", "1s", T0, T0)).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm test src/lib/markets/binance.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/markets/binance"". (JSON imports work out of the box: `tsconfig.json` from `create-next-app` sets `resolveJsonModule`; if typecheck later complains, add `"resolveJsonModule": true` to `compilerOptions`.)

- [ ] **Step 4: Write the client**

Create `src/lib/markets/binance.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

/** The market-data host first: api.binance.com answers 451 to US-hosted serverless functions. */
export const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"] as const;

const TIMEOUT_MS = 4_000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const SYMBOL = /^[A-Z0-9]{2,20}$/;
const PRICE = /^\d+(\.\d+)?$/;
const PERCENT = /^-?\d+(\.\d+)?$/;
const MAX_PRICE = dec("1000000000000");
/** Statuses that say "this host, not this request": try the other host. */
const TRY_NEXT_HOST = new Set([403, 418, 429, 451]);

/** A plain positive decimal below a trillion, or null. Zero, negatives, exponents and junk are not prices. */
export function parseFeedPrice(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string" || !PRICE.test(raw)) return null;
  const value = dec(raw);
  return value.gt(0) && value.lt(MAX_PRICE) ? value : null;
}

export function parseFeedPercent(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string" || !PERCENT.test(raw)) return null;
  const value = dec(raw);
  return value.abs().lt(1_000_000) ? value : null;
}

type Answer = { status: number; body: unknown };

async function getJson(fetchImpl: typeof fetch, path: string): Promise<Answer> {
  let lastProblem = "no host tried";
  for (const host of BINANCE_HOSTS) {
    try {
      const response = await fetchImpl(`${host}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      if (response.status >= 500 || TRY_NEXT_HOST.has(response.status)) {
        lastProblem = `${host} answered ${response.status}`;
        continue;
      }
      const body: unknown = await response.json().catch(() => null);
      return { status: response.status, body };
    } catch (error) {
      lastProblem = `${host}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  throw new FeedError(`Binance could not be reached (${lastProblem})`);
}

function parseTickers(body: unknown): Map<string, Ticker> {
  if (!Array.isArray(body)) throw new FeedError("Malformed ticker response");
  const out = new Map<string, Ticker>();
  for (const item of body) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.symbol !== "string") continue;
    const price = parseFeedPrice(row.lastPrice);
    if (!price) continue;
    out.set(row.symbol, { price, change24h: parseFeedPercent(row.priceChangePercent) });
  }
  return out;
}

function parseKlines(body: unknown): Candle[] {
  if (!Array.isArray(body)) throw new FeedError("Malformed candle response");
  return body.map((row) => {
    if (!Array.isArray(row) || typeof row[0] !== "number") throw new FeedError("Malformed candle");
    const [open, high, low, close] = [row[1], row[2], row[3], row[4]].map(parseFeedPrice);
    // A missing candle would be read as "the price never went there": refuse the whole answer instead.
    if (!open || !high || !low || !close) throw new FeedError("Malformed candle");
    return { openTime: row[0], open, high, low, close };
  });
}

export function createBinanceFeed(fetchImpl: typeof fetch = fetch): PriceFeed {
  return {
    name: "binance",

    async tickers(symbols) {
      const wanted = [...new Set(symbols)].filter((symbol) => SYMBOL.test(symbol));
      if (wanted.length === 0) return new Map();
      const batch = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(wanted))}`);
      if (batch.status === 200) return parseTickers(batch.body);
      if (batch.status !== 400) throw new FeedError(`Ticker request failed (${batch.status})`);
      // One unknown symbol fails the whole batch: ask one by one so the others still get a price.
      const singles = await Promise.all(
        wanted.map(async (symbol) => {
          const one = await getJson(fetchImpl, `/api/v3/ticker/24hr?symbol=${symbol}`);
          return one.status === 200 ? parseTickers([one.body]) : new Map<string, Ticker>();
        }),
      );
      return new Map(singles.flatMap((map) => [...map]));
    },

    async candles(symbol, interval: Interval, startMs, endMs) {
      if (!SYMBOL.test(symbol)) throw new FeedError("Invalid symbol");
      const step = INTERVAL_MS[interval];
      const out: Candle[] = [];
      let from = startMs;
      for (let page = 0; page < MAX_PAGES && from < endMs; page++) {
        const answer = await getJson(
          fetchImpl,
          `/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${from}&endTime=${endMs - 1}&limit=${PAGE_SIZE}`,
        );
        if (answer.status !== 200) throw new FeedError(`Candle request failed (${answer.status})`);
        const rows = parseKlines(answer.body);
        for (const candle of rows) if (candle.openTime >= startMs && candle.openTime + step <= endMs) out.push(candle);
        if (rows.length < PAGE_SIZE) return out;
        const next = rows[rows.length - 1].openTime + step;
        if (next <= from) throw new FeedError("Candle paging made no progress");
        from = next;
      }
      if (from < endMs) throw new FeedError("Too many candles requested");
      return out;
    },
  };
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test src/lib/markets/binance.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/markets/binance.ts src/lib/markets/binance.test.ts src/lib/markets/fixtures
git commit -m "feat: Binance price feed with host fallback, per-symbol retry and strict parsing

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Stub feed, feed selection and the test feed

**Files:**
- Create: `src/lib/markets/stub-feed.ts`
- Create: `src/lib/markets/feed.ts`
- Create: `src/test/fake-feed.ts`
- Test: `src/lib/markets/stub-feed.test.ts`, `src/lib/markets/feed.test.ts`

**Interfaces:**
- Consumes: `PriceFeed`, `Candle`, `Ticker`, `INTERVAL_MS`, `FeedError` (Task 3); `createBinanceFeed` (Task 4).
- Produces: `stubPrice(symbol: string, ms: number): Prisma.Decimal`; `createStubFeed(now?: () => number): PriceFeed` (name `"stub"`); `feedMode(env?: Record<string, string | undefined>): "stub" | "binance"`; `getFeed(): PriceFeed`; test-only `createFakeFeed(): FakeFeed` where `FakeFeed = PriceFeed & { prices: Map<string, string>; failTickers: boolean; failCandles: boolean; tickerCalls: number; candleCalls: number; candle(symbol, interval, openTime, open, high?, low?, close?): void; flat(symbol, interval, startMs, endMs, price): void }`.

- [ ] **Step 1: Write the failing tests**

Create `src/lib/markets/stub-feed.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { createStubFeed, stubPrice } from "@/lib/markets/stub-feed";

const T0 = Date.parse("2026-12-07T10:00:00Z");

describe("stubPrice", () => {
  it("is a pure function of the symbol and the whole second", () => {
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 999))).toBe(true);
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 120_000))).toBe(true); // a 120-second cycle
    expect(stubPrice("BTCUSDT", T0).eq(stubPrice("BTCUSDT", T0 + 7_000))).toBe(false);
  });

  it("stays within 0.2% of the base and is positive for unknown symbols", () => {
    for (let s = 0; s < 120; s++) {
      const price = stubPrice("BTCUSDT", T0 + s * 1000);
      expect(price.gte(dec("49900")) && price.lte(dec("50100"))).toBe(true);
    }
    expect(stubPrice("SOMETHINGUSDT", T0).gt(0)).toBe(true);
  });
});

describe("createStubFeed", () => {
  it("answers tickers for every symbol it is asked for", async () => {
    const feed = createStubFeed(() => T0);
    const tickers = await feed.tickers(["BTCUSDT", "EURUSDT", "PAXGUSDT"]);
    expect(tickers.get("BTCUSDT")?.price.eq(stubPrice("BTCUSDT", T0))).toBe(true);
    expect(tickers.get("EURUSDT")?.price.lt(2)).toBe(true);
    expect(tickers.get("PAXGUSDT")?.change24h).not.toBeNull();
  });

  it("builds candles from the same prices, only closed ones", async () => {
    const feed = createStubFeed(() => T0 + 150_500);
    const minutes = await feed.candles("BTCUSDT", "1m", T0, T0 + 600_000);
    expect(minutes.map((c) => c.openTime)).toEqual([T0, T0 + 60_000]); // the third minute has not closed at +150.5s
    expect(minutes[0].open.eq(stubPrice("BTCUSDT", T0))).toBe(true);
    for (let s = 0; s < 60; s++) {
      const p = stubPrice("BTCUSDT", T0 + s * 1000);
      expect(minutes[0].high.gte(p) && minutes[0].low.lte(p)).toBe(true);
    }
    const seconds = await feed.candles("BTCUSDT", "1s", T0 + 120_000, T0 + 121_000);
    expect(seconds).toHaveLength(1);
    expect(seconds[0].open.eq(stubPrice("BTCUSDT", T0 + 120_000))).toBe(true);
  });
});
```

Create `src/lib/markets/feed.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { feedMode } from "@/lib/markets/feed";

describe("feedMode", () => {
  it("uses the stub only when asked and never in production", () => {
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "development" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "test" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "production" })).toBe("binance");
    expect(feedMode({ PRICE_FEED: "STUB", NODE_ENV: "development" })).toBe("binance");
    expect(feedMode({ NODE_ENV: "development" })).toBe("binance");
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/markets/stub-feed.test.ts src/lib/markets/feed.test.ts`
Expected: FAIL, unresolved imports.

- [ ] **Step 3: Write the stub feed**

Create `src/lib/markets/stub-feed.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { INTERVAL_MS, type Candle, type PriceFeed, type Ticker } from "@/lib/markets/types";

// Base prices for the symbols the e2e tests use. Anything else gets a stable base derived from its name.
const BASE: Record<string, string> = {
  BTCUSDT: "50000", ETHUSDT: "2500", SOLUSDT: "150", XRPUSDT: "0.6", DOGEUSDT: "0.15", USDCUSDT: "1",
  EURUSDT: "1.08", GBPUSDT: "1.27", AUDUSDT: "0.66", PAXGUSDT: "2400",
};

function baseOf(symbol: string): string {
  if (BASE[symbol]) return BASE[symbol];
  let hash = 0;
  for (const char of symbol) hash = (hash * 31 + char.charCodeAt(0)) % 9000;
  return ((hash + 100) / 100).toFixed(2); // 1.00 to 90.99
}

/** A triangle wave in [-1, 1] with a 120-second period. */
function wave(second: number): number {
  const p = ((second % 120) + 120) % 120;
  return p < 60 ? (p - 30) / 30 : (90 - p) / 30;
}

/** Deterministic: the same symbol and second always give the same price, within ±0.2% of the base. */
export function stubPrice(symbol: string, ms: number): Prisma.Decimal {
  const second = Math.floor(ms / 1000);
  return dec(baseOf(symbol)).times(dec(1).plus(dec(wave(second)).times("0.002"))).toDecimalPlaces(8);
}

/** For development and e2e only (PRICE_FEED=stub, never in production). Candles come from the same prices as the tickers. */
export function createStubFeed(now: () => number = Date.now): PriceFeed {
  return {
    name: "stub",
    async tickers(symbols) {
      const at = now();
      const out = new Map<string, Ticker>();
      for (const symbol of symbols) {
        const price = stubPrice(symbol, at);
        const dayAgo = stubPrice(symbol, at - 86_400_000 + 37_000);
        out.set(symbol, { price, change24h: price.div(dayAgo).minus(1).times(100).toDecimalPlaces(3) });
      }
      return out;
    },
    async candles(symbol, interval, startMs, endMs) {
      const step = INTERVAL_MS[interval];
      const closedBy = Math.min(endMs, Math.floor(now() / 1000) * 1000);
      const out: Candle[] = [];
      for (let t = Math.ceil(startMs / step) * step; t + step <= closedBy; t += step) {
        let high = stubPrice(symbol, t);
        let low = high;
        for (let s = t + 1000; s < t + step; s += 1000) {
          const p = stubPrice(symbol, s);
          if (p.gt(high)) high = p;
          if (p.lt(low)) low = p;
        }
        out.push({ openTime: t, open: stubPrice(symbol, t), high, low, close: stubPrice(symbol, t + step - 1000) });
      }
      return out;
    },
  };
}
```

- [ ] **Step 4: Write the feed selection**

Create `src/lib/markets/feed.ts`:

```ts
import { createBinanceFeed } from "@/lib/markets/binance";
import { createStubFeed } from "@/lib/markets/stub-feed";
import type { PriceFeed } from "@/lib/markets/types";

/** PRICE_FEED=stub selects the deterministic stub, except in production where it is ignored. */
export function feedMode(env: Record<string, string | undefined> = process.env): "stub" | "binance" {
  return env.PRICE_FEED === "stub" && env.NODE_ENV !== "production" ? "stub" : "binance";
}

let current: PriceFeed | null = null;

/** One feed per server instance, so its short price cache is shared by every request. */
export function getFeed(): PriceFeed {
  const mode = feedMode();
  if (!current || current.name !== mode) current = mode === "stub" ? createStubFeed() : createBinanceFeed();
  return current;
}
```

- [ ] **Step 5: Write the test feed for database tests**

Create `src/test/fake-feed.ts`:

```ts
import { dec } from "@/lib/ledger/decimal";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

export type FakeFeed = PriceFeed & {
  /** Last price by feed symbol, as a decimal string. A symbol without a price is "not listed". */
  prices: Map<string, string>;
  failTickers: boolean;
  failCandles: boolean;
  tickerCalls: number;
  candleCalls: number;
  candle(symbol: string, interval: Interval, openTime: number, open: string, high?: string, low?: string, close?: string): void;
  flat(symbol: string, interval: Interval, startMs: number, endMs: number, price: string): void;
};

/** An in-memory feed the tests control. A new one per test, so the price service's cache never leaks between tests. */
export function createFakeFeed(): FakeFeed {
  const store = new Map<string, Map<number, Candle>>();
  const feed: FakeFeed = {
    name: "test",
    prices: new Map(),
    failTickers: false,
    failCandles: false,
    tickerCalls: 0,
    candleCalls: 0,
    async tickers(symbols) {
      feed.tickerCalls += 1;
      if (feed.failTickers) throw new FeedError("fake feed is down");
      const out = new Map<string, Ticker>();
      for (const symbol of symbols) {
        const price = feed.prices.get(symbol);
        if (price) out.set(symbol, { price: dec(price), change24h: dec("1.5") });
      }
      return out;
    },
    async candles(symbol, interval, startMs, endMs) {
      feed.candleCalls += 1;
      if (feed.failCandles) throw new FeedError("fake candles are down");
      const step = INTERVAL_MS[interval];
      return [...(store.get(`${symbol}:${interval}`)?.values() ?? [])]
        .filter((candle) => candle.openTime >= startMs && candle.openTime + step <= endMs)
        .sort((a, b) => a.openTime - b.openTime);
    },
    candle(symbol, interval, openTime, open, high = open, low = open, close = open) {
      const key = `${symbol}:${interval}`;
      const rows = store.get(key) ?? new Map<number, Candle>();
      rows.set(openTime, { openTime, open: dec(open), high: dec(high), low: dec(low), close: dec(close) });
      store.set(key, rows);
    },
    flat(symbol, interval, startMs, endMs, price) {
      for (let t = startMs; t < endMs; t += INTERVAL_MS[interval]) feed.candle(symbol, interval, t, price);
    },
  };
  return feed;
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test src/lib/markets/stub-feed.test.ts src/lib/markets/feed.test.ts`
Expected: PASS, 5 tests. (`src/test/fake-feed.ts` is exercised by the DB tests from Task 7 on; `pnpm typecheck` checks it now.)

Run: `pnpm typecheck`
Expected: clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/markets/stub-feed.ts src/lib/markets/stub-feed.test.ts src/lib/markets/feed.ts src/lib/markets/feed.test.ts src/test/fake-feed.ts
git commit -m "feat: deterministic stub feed, production-safe feed selection and an in-memory test feed

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 6: Instrument list, seed and live verification

**Files:**
- Create: `prisma/data/instruments.ts`
- Create: `src/lib/markets/instrument-seed.ts`
- Create: `scripts/verify-instruments.ts`
- Modify: `prisma/seed.ts`, `package.json`, `src/test/fixtures.ts`
- Test: `src/lib/markets/instrument-data.test.ts`, `src/lib/markets/instrument-seed.db.test.ts`

**Interfaces:**
- Consumes: `CATALOG` from `prisma/data/assets.ts`; `BINANCE_HOSTS` (Task 4); `seedCatalog` from `@/lib/catalog-seed`; `runPosting` from `@/lib/ledger/post`.
- Produces: `type InstrumentEntry = { symbol: string; name: string; category: InstrumentCategory; assetSymbol: string | null; feedSymbol: string | null; invert: boolean }`; `LISTED_CRYPTO: Record<string, string>`; `FOREX: InstrumentEntry[]`; `COMMODITIES: InstrumentEntry[]`; `INSTRUMENTS: InstrumentEntry[]`; `seedInstruments(db: PrismaClient, entries?: InstrumentEntry[]): Promise<number>`; test fixtures `seedTestInstruments(): Promise<void>` (instruments `BTC`/`BTCUSDT`, `ETH`/`ETHUSDT`, `EURUSD`/`EURUSDT` without asset, `XAU`/`PAXGUSDT`, `AAPL` stock) and `fund(accountId: string, symbol: string, amount: string): Promise<void>`; script `pnpm markets:verify`.

- [ ] **Step 1: Write the instrument list**

Create `prisma/data/instruments.ts`:

```ts
import type { InstrumentCategory } from "../../src/generated/prisma/enums";
import { CATALOG } from "./assets";

export type InstrumentEntry = {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  /** The catalog asset this instrument prices (crypto, stocks, the base currency of a forex pair), or null. */
  assetSymbol: string | null;
  /** The Binance symbol, or null when there is no feed (stocks). */
  feedSymbol: string | null;
  /** True when the feed quotes units of the asset per USD, so the price must be inverted. */
  invert: boolean;
};

/**
 * Catalog crypto that Binance lists against USDT, in display order, mapped to the Binance symbol.
 * Recorded from `pnpm markets:verify`; re-run it before editing. RNDR trades on Binance as RENDER and MATIC as POL.
 * Catalog crypto not listed here (for example ANC, BORING, XMR, CRO, OKB) are not on Binance against USDT and have no market.
 */
export const LISTED_CRYPTO: Record<string, string> = {
  BTC: "BTCUSDT", ETH: "ETHUSDT", SOL: "SOLUSDT", XRP: "XRPUSDT", DOGE: "DOGEUSDT", ADA: "ADAUSDT", TRX: "TRXUSDT",
  LINK: "LINKUSDT", AVAX: "AVAXUSDT", TON: "TONUSDT", XLM: "XLMUSDT", DOT: "DOTUSDT", BCH: "BCHUSDT", LTC: "LTCUSDT",
  SHIB: "SHIBUSDT", PEPE: "PEPEUSDT", UNI: "UNIUSDT", AAVE: "AAVEUSDT", ICP: "ICPUSDT", ETC: "ETCUSDT", HBAR: "HBARUSDT",
  FET: "FETUSDT", RNDR: "RENDERUSDT", OP: "OPUSDT", VET: "VETUSDT", ALGO: "ALGOUSDT", APE: "APEUSDT", AXS: "AXSUSDT",
  MANA: "MANAUSDT", GRT: "GRTUSDT", SUSHI: "SUSHIUSDT", QNT: "QNTUSDT", XTZ: "XTZUSDT", ZEC: "ZECUSDT", DASH: "DASHUSDT",
  GMT: "GMTUSDT", MATIC: "POLUSDT", USDC: "USDCUSDT",
};

/** Forex majors Binance lists against USDT, priced as the base currency in USD. Recorded from `pnpm markets:verify`. */
export const FOREX: InstrumentEntry[] = [
  { symbol: "EURUSD", name: "Euro / US Dollar", category: "FOREX", assetSymbol: "EUR", feedSymbol: "EURUSDT", invert: false },
  { symbol: "GBPUSD", name: "British Pound / US Dollar", category: "FOREX", assetSymbol: "GBP", feedSymbol: "GBPUSDT", invert: false },
  { symbol: "AUDUSD", name: "Australian Dollar / US Dollar", category: "FOREX", assetSymbol: "AUD", feedSymbol: "AUDUSDT", invert: false },
];

/** Gold, priced from PAX Gold (one token is one fine troy ounce). There is no gold asset in the catalog. */
export const COMMODITIES: InstrumentEntry[] = [
  { symbol: "XAU", name: "Gold", category: "COMMODITY", assetSymbol: null, feedSymbol: "PAXGUSDT", invert: false },
];

const bySymbol = new Map(CATALOG.map((asset) => [asset.symbol, asset]));

export const INSTRUMENTS: InstrumentEntry[] = [
  ...Object.entries(LISTED_CRYPTO).flatMap(([symbol, feedSymbol]) => {
    const asset = bySymbol.get(symbol);
    return asset && asset.kind === "CRYPTO"
      ? [{ symbol, name: asset.name, category: "CRYPTO" as const, assetSymbol: symbol, feedSymbol, invert: false }]
      : [];
  }),
  ...FOREX,
  ...COMMODITIES,
  ...CATALOG.filter((asset) => asset.kind === "STOCK").map((asset) => ({
    symbol: asset.symbol, name: asset.name, category: "STOCK" as const, assetSymbol: asset.symbol, feedSymbol: null, invert: false,
  })),
];
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/markets/instrument-data.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { CATALOG } from "../../../prisma/data/assets";
import { INSTRUMENTS, LISTED_CRYPTO } from "../../../prisma/data/instruments";

describe("the instrument list", () => {
  it("has unique symbols and plain Binance symbols", () => {
    expect(new Set(INSTRUMENTS.map((i) => i.symbol)).size).toBe(INSTRUMENTS.length);
    for (const i of INSTRUMENTS) if (i.feedSymbol) expect(i.feedSymbol, i.symbol).toMatch(/^[A-Z0-9]{2,20}$/);
  });

  it("links every instrument with an asset to a catalog asset of the right kind", () => {
    const kinds = new Map(CATALOG.map((a) => [a.symbol, a.kind]));
    for (const i of INSTRUMENTS) {
      if (!i.assetSymbol) continue;
      const expected = i.category === "FOREX" ? "FIAT" : i.category === "STOCK" ? "STOCK" : "CRYPTO";
      expect(kinds.get(i.assetSymbol), i.symbol).toBe(expected);
    }
  });

  it("includes every listed catalog crypto, every catalog stock without a feed, the forex majors and gold", () => {
    expect(INSTRUMENTS.filter((i) => i.category === "CRYPTO").length).toBe(Object.keys(LISTED_CRYPTO).length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").length).toBe(CATALOG.filter((a) => a.kind === "STOCK").length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").every((i) => i.feedSymbol === null)).toBe(true);
    expect(INSTRUMENTS.find((i) => i.symbol === "XAU")).toMatchObject({ category: "COMMODITY", feedSymbol: "PAXGUSDT", assetSymbol: null });
    expect(INSTRUMENTS.find((i) => i.symbol === "EURUSD")).toMatchObject({ category: "FOREX", assetSymbol: "EUR" });
    expect(INSTRUMENTS.some((i) => i.symbol === "USDT")).toBe(false);
  });
});
```

Create `src/lib/markets/instrument-seed.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { INSTRUMENTS } from "../../../prisma/data/instruments";
import { seedCatalog } from "@/lib/catalog-seed";
import { seedInstruments } from "@/lib/markets/instrument-seed";
import { db, resetDb } from "@/test/db";

beforeEach(async () => {
  await resetDb();
  await seedCatalog(db);
});

describe("seedInstruments", () => {
  it("loads every instrument with its asset link, feed symbol and tradable flag", async () => {
    expect(await seedInstruments(db)).toBe(INSTRUMENTS.length);
    expect(await db.instrument.count()).toBe(INSTRUMENTS.length);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" }, include: { asset: true } });
    expect(btc).toMatchObject({ category: "CRYPTO", feedSymbol: "BTCUSDT", tradable: true, enabled: true, price: null });
    expect(btc.asset?.symbol).toBe("BTC");
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "AAPL" } })).toMatchObject({ category: "STOCK", tradable: false, feedSymbol: null });
    const eur = await db.instrument.findUniqueOrThrow({ where: { symbol: "EURUSD" }, include: { asset: true } });
    expect(eur.asset?.symbol).toBe("EUR");
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "XAU" } })).toMatchObject({ assetId: null, tradable: true });
  });

  it("is idempotent and keeps an admin's enabled switch and the last price", async () => {
    await seedInstruments(db);
    await db.instrument.update({ where: { symbol: "ETH" }, data: { enabled: false, price: "2500", priceUpdatedAt: new Date() } });
    await seedInstruments(db);
    expect(await db.instrument.count()).toBe(INSTRUMENTS.length);
    const eth = await db.instrument.findUniqueOrThrow({ where: { symbol: "ETH" } });
    expect(eth.enabled).toBe(false);
    expect(eth.price?.toFixed()).toBe("2500");
  });

  it("makes an instrument that left the list untradable instead of deleting it", async () => {
    await seedInstruments(db);
    await seedInstruments(db, INSTRUMENTS.filter((i) => i.symbol !== "DOGE"));
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "DOGE" } })).toMatchObject({ tradable: false });
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).toMatchObject({ tradable: true });
  });
});
```

- [ ] **Step 3: Run them to verify they fail**

Run: `pnpm test src/lib/markets/instrument-data.test.ts`
Expected: PASS already for the data file (it exists from Step 1). If any assertion fails, the list is wrong: fix the data, not the test.

Run: `pnpm test:db src/lib/markets/instrument-seed.db.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/markets/instrument-seed"".

- [ ] **Step 4: Write the seed**

Create `src/lib/markets/instrument-seed.ts`:

```ts
import type { PrismaClient } from "@/generated/prisma/client";
import { INSTRUMENTS, type InstrumentEntry } from "../../../prisma/data/instruments";

/**
 * Upserts the instrument list after the asset catalog. Never touches `enabled` (an admin switch) or prices.
 * An instrument that is no longer listed is made untradable rather than deleted, because trades may reference it.
 */
export async function seedInstruments(db: PrismaClient, entries: InstrumentEntry[] = INSTRUMENTS): Promise<number> {
  const assets = await db.asset.findMany({ select: { id: true, symbol: true } });
  const assetId = new Map(assets.map((asset) => [asset.symbol, asset.id]));
  await db.$transaction([
    ...entries.map((entry, index) => {
      const data = {
        name: entry.name,
        category: entry.category,
        assetId: entry.assetSymbol ? (assetId.get(entry.assetSymbol) ?? null) : null,
        feedSymbol: entry.feedSymbol,
        invert: entry.invert,
        tradable: entry.feedSymbol !== null && entry.category !== "STOCK",
        sortOrder: index,
      };
      return db.instrument.upsert({ where: { symbol: entry.symbol }, create: { symbol: entry.symbol, ...data }, update: data });
    }),
    db.instrument.updateMany({ where: { symbol: { notIn: entries.map((entry) => entry.symbol) } }, data: { tradable: false } }),
  ]);
  return entries.length;
}
```

In `prisma/seed.ts`, add the import `import { seedInstruments } from "../src/lib/markets/instrument-seed";` after the `seedCatalog` import, and after the line `console.log(\`Asset catalog ready (${assets} assets)\`);` add:

```ts
  const instruments = await seedInstruments(prisma);
  console.log(`Markets ready (${instruments} instruments)`);
```

- [ ] **Step 5: Add the test fixtures**

In `src/test/fixtures.ts`, add `import { runPosting } from "@/lib/ledger/post";` to the imports and append:

```ts
/** BTC, ETH, EURUSD (no linked asset), XAU and the AAPL stock. Needs seedTestAssets first. */
export async function seedTestInstruments() {
  const assets = await db.asset.findMany({ where: { symbol: { in: ["BTC", "ETH", "AAPL"] } } });
  const id = (symbol: string) => assets.find((asset) => asset.symbol === symbol)?.id ?? null;
  await db.instrument.createMany({
    data: [
      { symbol: "BTC", name: "Bitcoin", category: "CRYPTO", assetId: id("BTC"), feedSymbol: "BTCUSDT", tradable: true, sortOrder: 0 },
      { symbol: "ETH", name: "Ethereum", category: "CRYPTO", assetId: id("ETH"), feedSymbol: "ETHUSDT", tradable: true, sortOrder: 1 },
      { symbol: "EURUSD", name: "Euro / US Dollar", category: "FOREX", feedSymbol: "EURUSDT", tradable: true, sortOrder: 2 },
      { symbol: "XAU", name: "Gold", category: "COMMODITY", feedSymbol: "PAXGUSDT", tradable: true, sortOrder: 3 },
      { symbol: "AAPL", name: "Apple", category: "STOCK", assetId: id("AAPL"), tradable: false, sortOrder: 4 },
    ],
  });
}

/** Puts money into an account's available balance, as a ledger posting. */
export async function fund(accountId: string, symbol: string, amount: string) {
  await runPosting(db, { legs: [{ accountId, symbol, bucket: "AVAILABLE", amount }], type: "ADMIN_ADJUSTMENT", reason: "test funding" });
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/markets/instrument-seed.db.test.ts src/lib/catalog.db.test.ts`
Expected: PASS, 3 new tests and the existing catalog tests.

- [ ] **Step 7: Write the verification script**

Create `scripts/verify-instruments.ts`:

```ts
// One-off check of the instrument list against Binance's live exchange information. Touches the network; never run in tests.
import { CATALOG } from "../prisma/data/assets";
import { INSTRUMENTS, LISTED_CRYPTO } from "../prisma/data/instruments";
import { BINANCE_HOSTS } from "../src/lib/markets/binance";

async function get(path: string): Promise<unknown> {
  for (const host of BINANCE_HOSTS) {
    try {
      const response = await fetch(`${host}${path}`, { signal: AbortSignal.timeout(15_000) });
      if (response.ok) return await response.json();
      console.warn(`${host}${path} answered ${response.status}`);
    } catch (error) {
      console.warn(`${host}${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`Binance could not be reached for ${path}`);
}

type ExchangeInfo = { symbols: { symbol: string; status: string }[] };

async function main() {
  const info = (await get("/api/v3/exchangeInfo")) as ExchangeInfo;
  const trading = new Set(info.symbols.filter((s) => s.status === "TRADING").map((s) => s.symbol));

  let missing = 0;
  for (const instrument of INSTRUMENTS) {
    if (!instrument.feedSymbol) continue;
    const listed = trading.has(instrument.feedSymbol);
    if (!listed) missing += 1;
    console.log(`${listed ? "OK     " : "MISSING"} ${instrument.symbol.padEnd(8)} ${instrument.feedSymbol}`);
  }
  for (const asset of CATALOG) {
    if (asset.kind === "CRYPTO" && asset.symbol !== "USDT" && !LISTED_CRYPTO[asset.symbol] && trading.has(`${asset.symbol}USDT`)) {
      console.log(`ADD?    ${asset.symbol.padEnd(8)} ${asset.symbol}USDT is listed but not in LISTED_CRYPTO`);
    }
  }
  for (const pair of ["EURUSDT", "GBPUSDT", "AUDUSDT", "USDTJPY", "USDTCHF", "USDTCAD", "USDTZAR", "USDTTRY", "USDTBRL"]) {
    console.log(`FOREX   ${pair.padEnd(8)} ${trading.has(pair) ? "listed" : "not listed"}`);
  }

  const oneSecond = await get("/api/v3/klines?symbol=BTCUSDT&interval=1s&limit=2").catch(() => null);
  const served = Array.isArray(oneSecond) && oneSecond.length > 0;
  console.log(`1s klines: ${served ? "served" : "NOT SERVED"}`);
  const sample = await get("/api/v3/ticker/24hr?symbol=BTCUSDT");
  console.log(`Sample ticker (compare its fields with src/lib/markets/fixtures/ticker-eurusdt.json): ${JSON.stringify(sample).slice(0, 400)}`);

  if (missing > 0 || !served) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
```

In `package.json` `scripts`, after `"seed:sample": "tsx scripts/seed-sample.ts",` add:

```json
    "markets:verify": "tsx scripts/verify-instruments.ts",
```

- [ ] **Step 8: Verify the list against live Binance once, and record the result**

This is the only step in the plan that touches the network. Run: `pnpm markets:verify`
Expected: every line `OK`, `1s klines: served`, exit code 0.

Then act on the output:
- `MISSING X`: remove `X` from `LISTED_CRYPTO` or `FOREX` (or correct its Binance symbol if it was renamed: look for the new name in the `ADD?` lines or on Binance) and re-run until clean. If one of the spec's required majors (`EURUSD`, `GBPUSD`, `AUDUSD`) is not listed, remove it and say so in the commit message: the spec asks for the list to be verified and recorded, and the reviewer must know.
- `ADD? X`: add it to `LISTED_CRYPTO` if you want it on Markets (the spec says every listed catalog crypto, so add it).
- `FOREX USDTXXX listed`: an inverted pair is available. It may be added to `FOREX` as `{ symbol: "XXXUSD", name: "…", category: "FOREX", assetSymbol: "XXX", feedSymbol: "USDTXXX", invert: true }` (the price service inverts it); not required.
- `1s klines: NOT SERVED`: stop and report. Expiry pricing and partial-minute scanning depend on 1-second candles.

Re-run `pnpm test src/lib/markets/instrument-data.test.ts` after any edit. Record the date in the `LISTED_CRYPTO` comment (`Recorded from pnpm markets:verify on YYYY-MM-DD`).

- [ ] **Step 9: Seed the dev database**

Run: `pnpm db:seed`
Expected: "Asset catalog ready (168 assets)" then "Markets ready (N instruments)" with N = the length of `INSTRUMENTS`. Run it twice; the count does not change.

- [ ] **Step 10: Commit**

```bash
git add prisma/data/instruments.ts prisma/seed.ts src/lib/markets/instrument-seed.ts src/lib/markets/instrument-seed.db.test.ts src/lib/markets/instrument-data.test.ts scripts/verify-instruments.ts package.json src/test/fixtures.ts
git commit -m "feat: instrument list verified against Binance, idempotent instrument seed and test fixtures

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Price service

**Files:**
- Create: `src/lib/markets/errors.ts`
- Create: `src/lib/markets/prices.ts`
- Test: `src/lib/markets/prices.test.ts` (unit), `src/lib/markets/prices.db.test.ts`

**Interfaces:**
- Consumes: `PriceFeed`, `Ticker`, `Candle`, `Interval`, `FeedError` (Task 3); `createFakeFeed` (Task 5); `seedTestInstruments` (Task 6); `dec` and `LedgerError`, `NotFoundError`, `ValidationError`.
- Produces: `PRICE_UNAVAILABLE = "Price unavailable, try again in a moment"`; `class PriceUnavailableError extends LedgerError`; `FILL_MAX_AGE_MS = 15_000`; `CACHE_MS = 3_000`; `isFresh(at: Date | null, now: Date, maxAgeMs?: number): boolean`; `toInstrumentQuote(ticker: Ticker, invert: boolean): Ticker`; `refreshQuotes(db: Db, feed: PriceFeed, now?: Date): Promise<boolean>` (false when the feed could not be read); `freshInstrumentPrice(db: Db, instrumentId: string, now: Date): Promise<Prisma.Decimal>`; `quoteForFill(db: Db, feed: PriceFeed, symbol: string, now?: Date): Promise<{ instrument: Instrument; price: Prisma.Decimal }>`; `assetUsdPrice(db: Db, asset: Asset, now: Date): Promise<Prisma.Decimal>` (call `refreshQuotes` first); `instrumentCandles(feed: PriceFeed, instrument: { feedSymbol: string | null; invert: boolean }, interval: Interval, startMs: number, endMs: number): Promise<Candle[]>`.

- [ ] **Step 1: Write the failing unit test**

Create `src/lib/markets/prices.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dec } from "@/lib/ledger/decimal";
import { instrumentCandles, isFresh, toInstrumentQuote } from "@/lib/markets/prices";
import { FeedError } from "@/lib/markets/types";
import { createFakeFeed } from "@/test/fake-feed";

const now = new Date("2026-12-07T10:00:00Z");

describe("isFresh", () => {
  it("accepts a price read at most 15 seconds ago", () => {
    expect(isFresh(new Date(now.getTime() - 15_000), now)).toBe(true);
    expect(isFresh(new Date(now.getTime() - 15_001), now)).toBe(false);
    expect(isFresh(null, now)).toBe(false);
  });
});

describe("toInstrumentQuote", () => {
  it("passes a direct quote through", () => {
    const ticker = { price: dec("1.08"), change24h: dec("0.5") };
    expect(toInstrumentQuote(ticker, false)).toBe(ticker);
  });

  it("inverts a quote given as units per USD, including its 24h change", () => {
    const inverted = toInstrumentQuote({ price: dec("150"), change24h: dec("25") }, true);
    expect(inverted.price.toFixed()).toBe("0.006666666666666667");
    expect(inverted.change24h?.toFixed()).toBe("-20");
    expect(toInstrumentQuote({ price: dec("2"), change24h: dec("-100") }, true).change24h).toBeNull();
  });
});

describe("instrumentCandles", () => {
  it("swaps and inverts the high and the low for an inverted instrument", async () => {
    const feed = createFakeFeed();
    feed.candle("USDTJPY", "1m", now.getTime(), "150", "160", "125", "155");
    const [candle] = await instrumentCandles(feed, { feedSymbol: "USDTJPY", invert: true }, "1m", now.getTime(), now.getTime() + 60_000);
    expect(candle.high.toFixed()).toBe("0.008");
    expect(candle.low.toFixed()).toBe("0.00625");
    expect(candle.open.toFixed()).toBe("0.006666666666666667");
  });

  it("refuses an instrument without a feed symbol", async () => {
    await expect(instrumentCandles(createFakeFeed(), { feedSymbol: null, invert: false }, "1m", 0, 60_000)).rejects.toThrow(FeedError);
  });
});
```

- [ ] **Step 2: Write the failing DB test**

Create `src/lib/markets/prices.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { assetUsdPrice, quoteForFill, refreshQuotes } from "@/lib/markets/prices";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
let feed: FakeFeed;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000.5");
  feed.prices.set("ETHUSDT", "2500");
  feed.prices.set("EURUSDT", "1.08");
});

describe("refreshQuotes", () => {
  it("stores the price, the change and the read time on the instrument and on its asset", async () => {
    expect(await refreshQuotes(db, feed, T0)).toBe(true);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.price?.toFixed()).toBe("50000.5");
    expect(btc.change24h?.toFixed()).toBe("1.5");
    expect(btc.priceUpdatedAt).toEqual(T0);
    const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(asset).toMatchObject({ priceSource: "FEED" });
    expect(asset.priceUsd.toFixed()).toBe("50000.5");
    expect((await db.instrument.findUniqueOrThrow({ where: { symbol: "XAU" } })).price).toBeNull(); // not returned by the feed
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "AAPL" } })).priceSource).toBe("SEED");
  });

  it("asks the feed at most once per 3 seconds", async () => {
    await refreshQuotes(db, feed, T0);
    await refreshQuotes(db, feed, at(2));
    expect(feed.tickerCalls).toBe(1);
    await refreshQuotes(db, feed, at(3));
    expect(feed.tickerCalls).toBe(2);
  });

  it("keeps the last good price when the feed is down, and reports the failure", async () => {
    await refreshQuotes(db, feed, T0);
    feed.failTickers = true;
    expect(await refreshQuotes(db, feed, at(10))).toBe(false);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.price?.toFixed()).toBe("50000.5");
    expect(btc.priceUpdatedAt).toEqual(T0);
  });
});

describe("quoteForFill", () => {
  it("returns a freshly read price", async () => {
    const { instrument, price } = await quoteForFill(db, feed, "BTC", T0);
    expect(instrument.symbol).toBe("BTC");
    expect(price.toFixed()).toBe("50000.5");
  });

  it("allows the last good price while it is at most 15 seconds old, and refuses it after", async () => {
    await refreshQuotes(db, feed, T0);
    feed.failTickers = true;
    expect((await quoteForFill(db, feed, "BTC", at(15))).price.toFixed()).toBe("50000.5");
    await expect(quoteForFill(db, feed, "BTC", at(16))).rejects.toThrow(PriceUnavailableError);
    await expect(quoteForFill(db, feed, "BTC", at(16))).rejects.toThrow("Price unavailable, try again in a moment");
  });

  it("refuses an instrument the feed does not list", async () => {
    await expect(quoteForFill(db, feed, "XAU", T0)).rejects.toThrow(PriceUnavailableError);
  });

  it("refuses a stock, a disabled instrument and an unknown symbol", async () => {
    await expect(quoteForFill(db, feed, "AAPL", T0)).rejects.toThrow("AAPL cannot be traded");
    await db.instrument.update({ where: { symbol: "ETH" }, data: { enabled: false } });
    await expect(quoteForFill(db, feed, "ETH", T0)).rejects.toThrow("ETH cannot be traded");
    await expect(quoteForFill(db, feed, "NOPE", T0)).rejects.toThrow(NotFoundError);
  });
});

describe("assetUsdPrice", () => {
  const asset = (symbol: string) => db.asset.findUniqueOrThrow({ where: { symbol } });

  it("prices USD and USDT at exactly 1 and a crypto from its fresh instrument", async () => {
    await refreshQuotes(db, feed, T0);
    expect((await assetUsdPrice(db, await asset("USD"), T0)).toFixed()).toBe("1");
    expect((await assetUsdPrice(db, await asset("USDT"), T0)).toFixed()).toBe("1");
    expect((await assetUsdPrice(db, await asset("BTC"), T0)).toFixed()).toBe("50000.5");
  });

  it("refuses a stock, an asset without a feed and a stale price", async () => {
    await refreshQuotes(db, feed, T0);
    await expect(assetUsdPrice(db, await asset("AAPL"), T0)).rejects.toThrow("Stocks cannot be converted");
    await expect(assetUsdPrice(db, await asset("USDC"), T0)).rejects.toThrow("USDC has no live price and cannot be converted");
    await expect(assetUsdPrice(db, await asset("ETH"), at(20))).rejects.toThrow(PriceUnavailableError);
    await expect(assetUsdPrice(db, await asset("AAPL"), T0)).rejects.toThrow(ValidationError);
  });
});
```

- [ ] **Step 3: Run them to verify they fail**

Run: `pnpm test src/lib/markets/prices.test.ts` then `pnpm test:db src/lib/markets/prices.db.test.ts`
Expected: both FAIL with unresolved imports.

- [ ] **Step 4: Write the error**

Create `src/lib/markets/errors.ts`:

```ts
import { LedgerError } from "@/lib/ledger/errors";

export const PRICE_UNAVAILABLE = "Price unavailable, try again in a moment";

/** No fresh server-side price: a fill is refused rather than made at an old or guessed price. */
export class PriceUnavailableError extends LedgerError {
  constructor() {
    super(PRICE_UNAVAILABLE);
  }
}
```

- [ ] **Step 5: Write the price service**

Create `src/lib/markets/prices.ts`:

```ts
import { Prisma, type Asset, type Instrument } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { FeedError, type Candle, type Interval, type PriceFeed, type Ticker } from "@/lib/markets/types";

/** A fill needs a price read at most this long ago. */
export const FILL_MAX_AGE_MS = 15_000;
/** How long one feed read is shared by every caller of this server instance. */
export const CACHE_MS = 3_000;

/** One feed read, and (once started) the single write of its prices that every caller of this read waits for. */
type Entry = { at: number; promise: Promise<Map<string, Ticker>>; persist: Promise<void> | null };
const cache = new WeakMap<PriceFeed, Entry>();

function cachedTickers(feed: PriceFeed, symbols: string[], nowMs: number): Entry {
  const hit = cache.get(feed);
  if (hit && nowMs - hit.at >= 0 && nowMs - hit.at < CACHE_MS) return hit;
  const entry: Entry = { at: nowMs, promise: feed.tickers(symbols), persist: null };
  cache.set(feed, entry);
  // A failed read must not be served from the cache: the next caller tries again.
  entry.promise.catch(() => {
    if (cache.get(feed) === entry) cache.delete(feed);
  });
  return entry;
}

export function isFresh(at: Date | null, now: Date, maxAgeMs: number = FILL_MAX_AGE_MS): boolean {
  if (!at) return false;
  const age = now.getTime() - at.getTime();
  return age <= maxAgeMs && age >= -5_000; // a little clock skew between server instances is tolerated
}

/** The instrument's price in USD. A feed quoted as units per USD is inverted, and so is its 24-hour change. */
export function toInstrumentQuote(ticker: Ticker, invert: boolean): Ticker {
  if (!invert) return ticker;
  const price = dec(1).div(ticker.price).toDecimalPlaces(18);
  const base = ticker.change24h === null ? null : dec(100).plus(ticker.change24h);
  const change24h = base === null || base.lte(0) ? null : dec(100).div(base).minus(1).times(100).toDecimalPlaces(8);
  return { price, change24h };
}

/**
 * Reads the feed (shared for CACHE_MS) and stores every price it returned on the instrument and on the linked asset
 * (priceSource FEED), stamped with the time of the read. Returns false when the feed could not be read; the last good
 * prices stay, and go stale after FILL_MAX_AGE_MS.
 */
export async function refreshQuotes(db: Db, feed: PriceFeed, now: Date = new Date()): Promise<boolean> {
  const instruments = await db.instrument.findMany({ where: { feedSymbol: { not: null } }, select: { id: true, feedSymbol: true, invert: true } });
  if (instruments.length === 0) return true;
  const entry = cachedTickers(feed, instruments.map((instrument) => instrument.feedSymbol as string), now.getTime());
  let tickers: Map<string, Ticker>;
  try {
    tickers = await entry.promise;
  } catch (error) {
    console.warn("[prices] feed read failed:", error instanceof Error ? error.message : error);
    return false;
  }
  // The first caller writes; everyone sharing this read waits for that write, so nobody reads the old price meanwhile.
  if (!entry.persist) {
    const write = persistQuotes(db, instruments, tickers, new Date(entry.at));
    entry.persist = write;
    write.catch(() => {
      if (entry.persist === write) entry.persist = null;
    });
  }
  await entry.persist;
  return true;
}

async function persistQuotes(
  db: Db,
  instruments: { id: string; feedSymbol: string | null; invert: boolean }[],
  tickers: Map<string, Ticker>,
  readAt: Date,
): Promise<void> {
  const rows = instruments.flatMap((instrument) => {
    const ticker = tickers.get(instrument.feedSymbol as string);
    if (!ticker) return [];
    const quote = toInstrumentQuote(ticker, instrument.invert);
    return [{ id: instrument.id, price: quote.price.toFixed(), change: quote.change24h?.toFixed() ?? null }];
  });
  if (rows.length === 0) return;
  const values = Prisma.join(rows.map((row) => Prisma.sql`(${row.id}, ${row.price}::numeric, ${row.change}::numeric)`));
  await db.$executeRaw`
    UPDATE "Instrument" AS i
    SET "price" = v.price, "change24h" = v.change, "priceUpdatedAt" = ${readAt}
    FROM (VALUES ${values}) AS v(id, price, change)
    WHERE i."id" = v.id AND (i."priceUpdatedAt" IS NULL OR i."priceUpdatedAt" < ${readAt})`;
  await db.$executeRaw`
    UPDATE "Asset" AS a
    SET "priceUsd" = i."price", "priceSource" = 'FEED', "priceUpdatedAt" = i."priceUpdatedAt"
    FROM "Instrument" AS i
    WHERE i."assetId" = a."id" AND i."feedSymbol" IS NOT NULL AND i."price" IS NOT NULL AND i."priceUpdatedAt" = ${readAt}`;
}

/** The stored price, if it was read at most FILL_MAX_AGE_MS before `now`. Otherwise "Price unavailable". */
export async function freshInstrumentPrice(db: Db, instrumentId: string, now: Date): Promise<Prisma.Decimal> {
  const instrument = await db.instrument.findUnique({ where: { id: instrumentId } });
  if (!instrument || !instrument.price || !isFresh(instrument.priceUpdatedAt, now)) throw new PriceUnavailableError();
  return dec(instrument.price);
}

/** The server's own fresh price for opening a trade. Never a price from the browser. */
export async function quoteForFill(
  db: Db,
  feed: PriceFeed,
  symbol: string,
  now: Date = new Date(),
): Promise<{ instrument: Instrument; price: Prisma.Decimal }> {
  await refreshQuotes(db, feed, now);
  const instrument = await db.instrument.findUnique({ where: { symbol } });
  if (!instrument) throw new NotFoundError(`Unknown instrument ${symbol}`);
  if (!instrument.enabled || !instrument.tradable || !instrument.feedSymbol) throw new ValidationError(`${instrument.symbol} cannot be traded`);
  return { instrument, price: await freshInstrumentPrice(db, instrument.id, now) };
}

/** An asset's fresh USD price for Convert. USD and USDT (treated as USD) are exactly 1. Call refreshQuotes first. */
export async function assetUsdPrice(db: Db, asset: Asset, now: Date): Promise<Prisma.Decimal> {
  if (asset.symbol === "USD" || asset.symbol === "USDT") return dec(1);
  if (asset.kind === "STOCK") throw new ValidationError("Stocks cannot be converted");
  const instrument = await db.instrument.findFirst({ where: { assetId: asset.id, feedSymbol: { not: null }, enabled: true } });
  if (!instrument) throw new ValidationError(`${asset.symbol} has no live price and cannot be converted`);
  return freshInstrumentPrice(db, instrument.id, now);
}

/** Candles in the instrument's own terms: for an inverted instrument every price is inverted and the high and low swap. */
export async function instrumentCandles(
  feed: PriceFeed,
  instrument: { feedSymbol: string | null; invert: boolean },
  interval: Interval,
  startMs: number,
  endMs: number,
): Promise<Candle[]> {
  if (!instrument.feedSymbol) throw new FeedError("The instrument has no feed");
  const candles = await feed.candles(instrument.feedSymbol, interval, startMs, endMs);
  if (!instrument.invert) return candles;
  const inv = (value: Prisma.Decimal) => dec(1).div(value).toDecimalPlaces(18);
  return candles.map((candle) => ({ openTime: candle.openTime, open: inv(candle.open), high: inv(candle.low), low: inv(candle.high), close: inv(candle.close) }));
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test src/lib/markets/prices.test.ts`
Expected: PASS, 5 tests.

Run: `pnpm test:db src/lib/markets/prices.db.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 7: Commit**

```bash
git add src/lib/markets/errors.ts src/lib/markets/prices.ts src/lib/markets/prices.test.ts src/lib/markets/prices.db.test.ts
git commit -m "feat: price service with a shared 3-second cache, last-good prices, the 15-second fill rule and inverted pairs

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 8: Opening a trade

**Files:**
- Modify: `src/lib/transfers/rules.ts` (a reference generator with a prefix)
- Modify: `src/lib/transfers/request.ts` (export `requireKey`)
- Create: `src/lib/trades/open.ts`
- Test: `src/lib/trades/open.db.test.ts`

**Interfaces:**
- Consumes: `assertCanTrade(db, userId)` (`@/lib/admin/restrictions`); `ensureTradingAccounts` (`@/lib/accounts`); `getAsset` (`@/lib/catalog`); `parseAmount`, `requirePositive`, `dec`; `post` (`@/lib/ledger/post`); `quoteForFill` (Task 7); `parseDirection`, `parseLeverage`, `parseDuration`, `parseTarget`, `validateTargets`, `expiryOf` (Task 2); `MAX_OPEN_TRADES`, `MIN_STAKE_USD` (Task 2); test helpers `createFakeFeed`, `seedTestInstruments`, `fund`.
- Produces: `newCode(prefix: string): string` in `rules.ts` (`newReference()` is now `newCode("TRX")`); exported `requireKey(key: string | null | undefined): string` in `request.ts`; `type OpenTradeInput = { userId: string; mode: AccountMode; symbol: string; direction: string; stake: string; leverage: string; durationSeconds: string; takeProfit?: string; stopLoss?: string; idempotencyKey: string; now?: Date }`; `openTrade(db: PrismaClient, feed: PriceFeed, input: OpenTradeInput): Promise<{ trade: Trade; replayed: boolean }>`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/open.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const usd = async (accountId: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const open = (extra: Partial<OpenTradeInput> = {}) =>
  openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `open-${++n}`, now: T0, ...extra,
  });
const nothingWritten = async () => {
  expect(await db.trade.count()).toBe(0);
  expect(await usd(demo, "AVAILABLE")).toBe("1000");
  expect(await usd(demo, "LOCKED")).toBe("0");
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "500");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
  feed.prices.set("EURUSDT", "1.08");
});

describe("openTrade", () => {
  it("locks exactly the stake and records the trade at the server's price", async () => {
    const { trade, replayed } = await open();
    expect(replayed).toBe(false);
    expect(trade).toMatchObject({ userId, accountId: demo, direction: "BUY", leverage: 5, durationSeconds: 120, status: "OPEN" });
    expect(trade.reference).toMatch(/^TRD-[A-HJ-NP-Z2-9]{8}$/);
    expect(trade.stake.toFixed()).toBe("100");
    expect(trade.entryPrice.toFixed()).toBe("50000");
    expect(trade.openedAt).toEqual(T0);
    expect(trade.expiresAt).toEqual(new Date(T0.getTime() + 120_000));
    expect(await usd(demo, "AVAILABLE")).toBe("900");
    expect(await usd(demo, "LOCKED")).toBe("100");
    const legs = await db.ledgerEntry.findMany({ where: { type: "TRADE_OPEN" }, orderBy: { legIndex: "asc" } });
    expect(legs.map((leg) => [leg.bucket, leg.amount.toFixed(), leg.idempotencyKey, leg.reference])).toEqual([
      ["AVAILABLE", "-100", `trade:${trade.id}:open`, trade.reference],
      ["LOCKED", "100", `trade:${trade.id}:open`, trade.reference],
    ]);
  });

  it("uses the real account in real mode", async () => {
    const { trade } = await open({ mode: "REAL", symbol: "EURUSD", direction: "SELL", stake: "50" });
    expect(trade.accountId).toBe(real);
    expect(await usd(real, "LOCKED")).toBe("50");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });

  it("refuses more than the available balance, less than $1 and too many decimals, and locks nothing", async () => {
    await expect(open({ stake: "1000.0001" })).rejects.toThrow(InsufficientFundsError);
    await expect(open({ stake: "0.99" })).rejects.toThrow("The minimum stake is $1.00");
    await expect(open({ stake: "1.00001" })).rejects.toThrow("Amount has too many decimal places (maximum 4)");
    await expect(open({ stake: "-5" })).rejects.toThrow(ValidationError);
    await nothingWritten();
  });

  it("refuses a user whose trading is locked, and a suspended user", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    await expect(open()).rejects.toThrow("Trading is locked: risk review");
    await nothingWritten();
    const other = await createUser();
    await restrictUser(db, { actorId: admin, userId: other.user.id, kind: "SUSPENDED", reason: "fraud check" });
    await expect(openTrade(db, feed, {
      userId: other.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "1", leverage: "1", durationSeconds: "120", idempotencyKey: "s-1", now: T0,
    })).rejects.toThrow("Your account is suspended: fraud check");
  });

  it("refuses tampered leverage, duration, direction and a stock, and writes nothing", async () => {
    for (const leverage of ["101", "0", "5.5", "-1", "abc"]) await expect(open({ leverage }), leverage).rejects.toThrow("Leverage must be a whole number from 1 to 100");
    for (const durationSeconds of ["61", "0", "7200"]) await expect(open({ durationSeconds }), durationSeconds).rejects.toThrow("Choose a duration");
    await expect(open({ direction: "HOLD" })).rejects.toThrow("Choose Buy or Sell");
    await expect(open({ symbol: "AAPL" })).rejects.toThrow("AAPL cannot be traded");
    await nothingWritten();
  });

  it("checks the take-profit and stop-loss against the server's entry price", async () => {
    await expect(open({ takeProfit: "49000" })).rejects.toThrow("For a Buy the take-profit must be above the entry price");
    await expect(open({ direction: "SELL", stopLoss: "49000" })).rejects.toThrow("For a Sell the stop-loss must be above the entry price");
    await nothingWritten();
    const { trade } = await open({ takeProfit: "51000", stopLoss: "49000" });
    expect(trade.takeProfit?.toFixed()).toBe("51000");
    expect(trade.stopLoss?.toFixed()).toBe("49000");
  });

  it("refuses a stale or missing price and locks nothing", async () => {
    await expect(open({ symbol: "XAU" })).rejects.toThrow(PriceUnavailableError); // the feed does not list PAXGUSDT
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "50000", priceUpdatedAt: new Date(T0.getTime() - 16_000) } });
    feed.failTickers = true;
    await expect(open()).rejects.toThrow("Price unavailable, try again in a moment");
    await nothingWritten();
  });

  it("replays a repeated key without locking twice, and refuses another user's key", async () => {
    const first = await open({ idempotencyKey: "same" });
    const again = await open({ idempotencyKey: "same" });
    expect(again).toMatchObject({ replayed: true });
    expect(again.trade.id).toBe(first.trade.id);
    expect(await db.trade.count()).toBe(1);
    expect(await usd(demo, "LOCKED")).toBe("100");
    const stranger = await createUser();
    await expect(openTrade(db, feed, {
      userId: stranger.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "1", leverage: "1", durationSeconds: "120", idempotencyKey: "same", now: T0,
    })).rejects.toThrow("This request key was already used for a different request");
  });

  it("allows at most 20 open trades, even when two are opened at the same time", async () => {
    for (let i = 0; i < 19; i++) await open({ stake: "10" });
    const results = await Promise.allSettled([open({ stake: "10" }), open({ stake: "10" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(refused.reason)).toContain("You can have at most 20 open trades");
    expect(await db.trade.count({ where: { status: "OPEN" } })).toBe(20);
    expect(await usd(demo, "LOCKED")).toBe("200");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/trades/open.db.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/open"".

- [ ] **Step 3: Share the reference generator and the key check**

In `src/lib/transfers/rules.ts`, replace the `newReference` function (and its comment) with:

```ts
/** A short code such as TRX-7K2M9QWD. Uniqueness is also enforced by the database. */
export function newCode(prefix: string): string {
  return `${prefix}-` + Array.from(randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** The short code shown in the Reference column of deposits and withdrawals. */
export const newReference = (): string => newCode("TRX");
```

In `src/lib/transfers/request.ts`, change `function requireKey(` to `export function requireKey(`.

Run: `pnpm test src/lib/transfers/rules.test.ts`
Expected: PASS (the `TRX-` tests are unchanged).

- [ ] **Step 4: Write openTrade**

Create `src/lib/trades/open.ts`:

```ts
import { Prisma, type PrismaClient, type Trade } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { quoteForFill } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import type { AccountMode } from "@/lib/mode";
import { MAX_OPEN_TRADES, MIN_STAKE_USD } from "@/lib/trades/labels";
import { expiryOf, parseDirection, parseDuration, parseLeverage, parseTarget, validateTargets } from "@/lib/trades/math";
import { requireKey } from "@/lib/transfers/request";
import { newCode } from "@/lib/transfers/rules";

export type OpenTradeInput = {
  userId: string;
  mode: AccountMode;
  symbol: string;
  direction: string;
  stake: string;
  leverage: string;
  durationSeconds: string;
  takeProfit?: string;
  stopLoss?: string;
  idempotencyKey: string;
  /** Tests only: the moment of the fill. */
  now?: Date;
};

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** A key replays only its own user's trade. */
async function findReplay(db: Db, userId: string, key: string): Promise<Trade | null> {
  const existing = await db.trade.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

/**
 * Opens a timed leveraged trade at the server's fresh price. In one transaction it creates the trade and moves the stake from
 * AVAILABLE to LOCKED (TRADE_OPEN); the ledger's no-overdraft rule refuses a stake above the available balance. The user comes
 * from the session and the mode from the active account, never from the form. Checks run in the order the spec gives.
 */
export async function openTrade(db: PrismaClient, feed: PriceFeed, input: OpenTradeInput): Promise<{ trade: Trade; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { trade: replay, replayed: true };

  await assertCanTrade(db, input.userId);
  const now = input.now ?? new Date();
  const { instrument, price } = await quoteForFill(db, feed, input.symbol.trim().toUpperCase(), now);
  const direction = parseDirection(input.direction);
  const leverage = parseLeverage(input.leverage);
  const durationSeconds = parseDuration(input.durationSeconds);
  const usd = await getAsset(db, "USD");
  const stake = parseAmount(requirePositive(input.stake.trim()), usd.scale);
  if (stake.lt(MIN_STAKE_USD)) throw new ValidationError("The minimum stake is $1.00");
  const takeProfit = parseTarget(input.takeProfit, "take-profit");
  const stopLoss = parseTarget(input.stopLoss, "stop-loss");
  validateTargets({ direction, entry: price, takeProfit, stopLoss });

  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const trade = await db.$transaction(async (tx) => {
      // One user's opens run one at a time, so two simultaneous opens cannot both pass the open-trade cap.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`trades:${input.userId}`}, 0))`;
      const openCount = await tx.trade.count({ where: { userId: input.userId, status: "OPEN" } });
      if (openCount >= MAX_OPEN_TRADES) throw new ValidationError(`You can have at most ${MAX_OPEN_TRADES} open trades. Close one first`);
      const row = await tx.trade.create({
        data: {
          reference: newCode("TRD"), userId: input.userId, accountId, instrumentId: instrument.id, direction, stake, leverage,
          durationSeconds, entryPrice: price, openedAt: now, expiresAt: expiryOf(now, durationSeconds), takeProfit, stopLoss,
          idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: "USD", bucket: "AVAILABLE", amount: dec(stake).neg() },
          { accountId, symbol: "USD", bucket: "LOCKED", amount: stake },
        ],
        type: "TRADE_OPEN",
        actorId: input.userId,
        reason: "Trade opened",
        reference: row.reference,
        idempotencyKey: `trade:${row.id}:open`,
      });
      return row;
    }, TX);
    return { trade, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its trade.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { trade: winner, replayed: true };
    }
    throw error;
  }
}
```

The order follows the spec ("the account is allowed to trade, the instrument is enabled and tradable with a fresh price, direction, leverage, duration, the stake, take-profit and stop-loss, at most 20 open trades"). The tampering test still sees "nothing written" because every check happens before the transaction.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test:db src/lib/trades/open.db.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/transfers/rules.ts src/lib/transfers/request.ts src/lib/trades/open.ts src/lib/trades/open.db.test.ts
git commit -m "feat: open a timed leveraged trade at the server price, locking exactly the stake

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Settlement and closing a trade (atomic claim)

**Files:**
- Create: `src/lib/trades/settle.ts`
- Test: `src/lib/trades/settle.db.test.ts`

**Interfaces:**
- Consumes: `post`, `Leg` (`@/lib/ledger/post`); `refreshQuotes`, `freshInstrumentPrice`, `instrumentCandles` (Task 7); `PriceUnavailableError` (Task 7); `FeedError`, `PriceFeed` (Task 3); `firstTouch`, `priceAt`, `scanWindows` (Task 3); `computePnl` (Task 2); `ALREADY_CLOSED`, `CLOSE_REASON_LABEL` (Task 2); `openTrade` (Task 8, tests).
- Produces:
  - `type TradeWithInstrument = Trade & { instrument: Instrument }`
  - `EXPIRY_GRACE_MS = 5_000`
  - `type CloseOutcome = { reason: TradeCloseReason; exitPrice: Prisma.Decimal | null; pnl: Prisma.Decimal; at: Date; closedBy: string | null; actorId: string | null; simulated: boolean }`
  - `closeInTx(tx: Prisma.TransactionClient, trade: Trade, outcome: CloseOutcome): Promise<Trade>`: the ONLY code that closes a trade; throws `ValidationError(ALREADY_CLOSED)` if another close won.
  - `type SystemDecision = { kind: "close"; reason: "EXPIRY" | "TAKE_PROFIT" | "STOP_LOSS"; exitPrice: Prisma.Decimal; at: Date } | { kind: "open" } | { kind: "wait" } | { kind: "unavailable" }`
  - `resolveSystemClose(feed: PriceFeed, trade: TradeWithInstrument, now: Date): Promise<SystemDecision>`
  - `type SettleResult = "closed" | "already-closed" | "open" | "wait" | "unavailable"`
  - `settleTrade(db: PrismaClient, feed: PriceFeed, tradeId: string, now?: Date): Promise<SettleResult>`
  - `settleDue(db: PrismaClient, feed: PriceFeed, options?: { userId?: string; now?: Date; limit?: number }): Promise<{ checked: number; closed: number; pending: number }>`
  - `settleUserLazily(db: PrismaClient, feed: PriceFeed, userId: string, now?: Date): Promise<void>` (never throws)
  - `closeAtLive(db: PrismaClient, feed: PriceFeed, trade: TradeWithInstrument, options: { reason: "USER" | "ADMIN_LIVE"; actorId: string; now: Date; after?: (tx: Prisma.TransactionClient, closed: Trade) => Promise<void> }): Promise<Trade>`
  - `closeTradeByUser(db: PrismaClient, feed: PriceFeed, input: { userId: string; tradeId: string; now?: Date }): Promise<Trade>`

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/settle.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { NotFoundError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { openTrade, type OpenTradeInput } from "@/lib/trades/open";
import { closeTradeByUser, settleDue, settleTrade, settleUserLazily } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z"); // a whole minute
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let n = 0;

const usd = async (bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: demo, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const openBuy = async (extra: Partial<OpenTradeInput> = {}) =>
  (await openTrade(db, feed, {
    userId, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
    idempotencyKey: `t-${++n}`, now: at(0), ...extra,
  })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });
const closeLegs = (id: string) =>
  db.ledgerEntry.findMany({ where: { type: "TRADE_CLOSE", idempotencyKey: `trade:${id}:close` }, orderBy: { legIndex: "asc" } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

describe("expiry", () => {
  it("closes at the open of the 1-second candle at the expiry moment and credits stake plus P&L", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 119_000, "50900");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000", "51200", "50950", "51100");
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 1, pending: 0 });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "EXPIRY", closedBy: null, simulated: false });
    expect(closed.exitPrice?.toFixed()).toBe("51000");
    expect(closed.pnl?.toFixed()).toBe("10");
    expect(closed.closedAt).toEqual(at(120));
    expect(await usd("AVAILABLE")).toBe("1010");
    expect(await usd("LOCKED")).toBe("0");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"], ["AVAILABLE", "110"]]);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("waits a few seconds after expiry for the candle to be published", async () => {
    const trade = await openBuy();
    expect(await settleDue(db, feed, { now: at(122) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(feed.candleCalls).toBe(0);
  });

  it("uses the last traded price before the moment when that second had no trades", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 118_000, "50400", "50500", "50400", "50500");
    await settleDue(db, feed, { now: at(130) });
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("50500");
  });

  it("stays open while the candle history is down, then settles at the price at expiry, not the price at the retry", async () => {
    const trade = await openBuy();
    feed.failCandles = true;
    expect(await settleDue(db, feed, { now: at(130) })).toEqual({ checked: 1, closed: 0, pending: 1 });
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd("LOCKED")).toBe("100");
    feed.failCandles = false;
    feed.prices.set("BTCUSDT", "60000");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    await settleDue(db, feed, { now: at(900) });
    const closed = await reload(trade.id);
    expect(closed.exitPrice?.toFixed()).toBe("51000");
    expect(closed.closedAt).toEqual(at(120));
  });

  it("stays open when nothing at all is known about the expiry moment", async () => {
    const trade = await openBuy();
    expect(await settleTrade(db, feed, trade.id, at(130))).toBe("unavailable");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });
});

describe("take-profit and stop-loss", () => {
  it("lets a take-profit touched before expiry win over the expiry price", async () => {
    const trade = await openBuy({ takeProfit: "50500", stopLoss: "49000" });
    feed.candle("BTCUSDT", "1m", T0, "50000", "50100", "49900", "50050");
    feed.candle("BTCUSDT", "1m", T0 + 60_000, "50050", "50600", "50000", "50550");
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "52000");
    await settleDue(db, feed, { now: at(130) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "TAKE_PROFIT" });
    expect(closed.exitPrice?.toFixed()).toBe("50500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(closed.closedAt).toEqual(at(60));
    expect(await usd("AVAILABLE")).toBe("1005");
  });

  it("lets the stop-loss win when both are touched inside one candle", async () => {
    const trade = await openBuy({ takeProfit: "50500", stopLoss: "49000" });
    feed.candle("BTCUSDT", "1m", T0, "50000");
    feed.candle("BTCUSDT", "1m", T0 + 60_000, "50000", "50600", "48900", "50000");
    await settleDue(db, feed, { now: at(130) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "STOP_LOSS" });
    expect(closed.exitPrice?.toFixed()).toBe("49000");
    expect(closed.pnl?.toFixed()).toBe("-10");
    expect(await usd("AVAILABLE")).toBe("990");
  });

  it("closes an unexpired trade as soon as a touch is found, using 1-second candles for the current minute", async () => {
    const trade = await openBuy({ takeProfit: "50500" });
    feed.candle("BTCUSDT", "1m", T0, "50000");
    feed.candle("BTCUSDT", "1s", T0 + 70_000, "50300", "50510", "50300", "50400");
    await settleDue(db, feed, { now: at(90) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ closeReason: "TAKE_PROFIT" });
    expect(closed.closedAt).toEqual(at(70));
  });

  it("ignores a touch that happened before the trade opened", async () => {
    const trade = await openBuy({ takeProfit: "50500", now: new Date(T0 + 30_500) });
    feed.candle("BTCUSDT", "1m", T0, "50000", "50600", "50000", "50000"); // the opening minute, mostly before the trade
    feed.flat("BTCUSDT", "1s", T0 + 31_000, T0 + 50_000, "50000");
    expect(await settleTrade(db, feed, trade.id, at(50))).toBe("open");
    expect((await reload(trade.id)).status).toBe("OPEN");
  });
});

describe("the stake cap", () => {
  it("settles a 100x loss of more than the stake at exactly minus the stake, posting no zero leg", async () => {
    const trade = await openBuy({ leverage: "100" });
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "49000"); // -2% at 100x is -200%
    await settleDue(db, feed, { now: at(130) });
    expect((await reload(trade.id)).pnl?.toFixed()).toBe("-100");
    expect(await usd("AVAILABLE")).toBe("900");
    expect(await usd("LOCKED")).toBe("0");
    expect((await closeLegs(trade.id)).map((leg) => [leg.bucket, leg.amount.toFixed()])).toEqual([["LOCKED", "-100"]]);
    expect(await reconcile(db, demo)).toEqual([]);
  });
});

describe("simultaneous closes", () => {
  it("settles once when the sweep runs twice at the same time", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    const results = await Promise.all([settleTrade(db, feed, trade.id, at(130)), settleTrade(db, feed, trade.id, at(130))]);
    expect(results.sort()).toEqual(["already-closed", "closed"]);
    expect(await closeLegs(trade.id)).toHaveLength(2);
    expect(await usd("AVAILABLE")).toBe("1010");
  });

  it("lets one of two simultaneous user closes win; the other is told the trade is already closed", async () => {
    const trade = await openBuy();
    feed.prices.set("BTCUSDT", "50500");
    const results = await Promise.allSettled([
      closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) }),
      closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toContain("This trade is already closed");
    expect(await closeLegs(trade.id)).toHaveLength(2);
    expect(await usd("AVAILABLE")).toBe("1005");
  });
});

describe("closeTradeByUser", () => {
  it("closes at the current live price", async () => {
    const trade = await openBuy({ direction: "SELL" });
    feed.prices.set("BTCUSDT", "49500");
    const closed = await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) });
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "USER", closedBy: null });
    expect(closed.exitPrice?.toFixed()).toBe("49500");
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(closed.closedAt).toEqual(at(30));
    const leg = (await closeLegs(trade.id))[0];
    expect(leg.actorId).toBe(userId);
  });

  it("refuses someone else's trade and an unknown id with the same message", async () => {
    const trade = await openBuy();
    const other = await createUser();
    await expect(closeTradeByUser(db, feed, { userId: other.user.id, tradeId: trade.id, now: at(30) })).rejects.toThrow(NotFoundError);
    await expect(closeTradeByUser(db, feed, { userId, tradeId: "nope", now: at(30) })).rejects.toThrow("Unknown trade");
  });

  it("settles an expired trade at its expiry price instead of closing it at today's price", async () => {
    const trade = await openBuy();
    feed.candle("BTCUSDT", "1s", T0 + 120_000, "51000");
    feed.prices.set("BTCUSDT", "40000");
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(300) })).rejects.toThrow("This trade had already closed (Expired)");
    expect((await reload(trade.id)).exitPrice?.toFixed()).toBe("51000");
  });

  it("refuses without a fresh price and keeps the trade open", async () => {
    const trade = await openBuy();
    feed.failTickers = true;
    await expect(closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(60) })).rejects.toThrow(PriceUnavailableError);
    expect((await reload(trade.id)).status).toBe("OPEN");
  });

  it("still lets a user whose trading is locked close a trade", async () => {
    const trade = await openBuy();
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    feed.prices.set("BTCUSDT", "50000");
    const closed = await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: at(30) });
    expect(closed.status).toBe("CLOSED");
  });
});

describe("settleDue and settleUserLazily", () => {
  it("does not ask the feed about unexpired trades without targets", async () => {
    await openBuy();
    expect(await settleDue(db, feed, { now: at(60) })).toEqual({ checked: 0, closed: 0, pending: 0 });
    expect(feed.candleCalls).toBe(0);
  });

  it("runs at most once per user every 5 seconds", async () => {
    await openBuy();
    feed.failCandles = true;
    await settleUserLazily(db, feed, userId, at(130));
    await settleUserLazily(db, feed, userId, at(133));
    expect(feed.candleCalls).toBe(1);
    await settleUserLazily(db, feed, userId, at(135));
    expect(feed.candleCalls).toBe(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/trades/settle.db.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/settle"".

- [ ] **Step 3: Write the settlement module**

Create `src/lib/trades/settle.ts`:

```ts
import type { Instrument, Prisma, PrismaClient, Trade } from "@/generated/prisma/client";
import type { TradeCloseReason } from "@/generated/prisma/enums";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { post, type Leg } from "@/lib/ledger/post";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { freshInstrumentPrice, instrumentCandles, refreshQuotes } from "@/lib/markets/prices";
import { FeedError, type PriceFeed } from "@/lib/markets/types";
import { firstTouch, priceAt, scanWindows } from "@/lib/trades/candles";
import { ALREADY_CLOSED, CLOSE_REASON_LABEL } from "@/lib/trades/labels";
import { computePnl } from "@/lib/trades/math";

type Tx = Prisma.TransactionClient;
export type TradeWithInstrument = Trade & { instrument: Instrument };

const TX = { maxWait: 10_000, timeout: 20_000 };
/** An expired trade is settled this long after its expiry, so the candle of the expiry second has been published. */
export const EXPIRY_GRACE_MS = 5_000;
const LAZY_INTERVAL_MS = 5_000;

export type CloseOutcome = {
  reason: TradeCloseReason;
  exitPrice: Prisma.Decimal | null;
  pnl: Prisma.Decimal;
  at: Date;
  /** Set for admin closes only. */
  closedBy: string | null;
  /** Who the ledger records as acting: the user, the admin, or null for the system. */
  actorId: string | null;
  simulated: boolean;
};

/**
 * The only code that closes a trade. The UPDATE matches an OPEN row only, so of any number of simultaneous closes exactly one
 * gets past it; the others throw and their whole transaction rolls back. The posting: LOCKED loses the stake and AVAILABLE gains
 * stake + P&L. A total loss posts no AVAILABLE leg (the ledger refuses a zero amount).
 */
export async function closeInTx(tx: Tx, trade: Trade, outcome: CloseOutcome): Promise<Trade> {
  const claimed = await tx.trade.updateMany({
    where: { id: trade.id, status: "OPEN" },
    data: {
      status: "CLOSED", closeReason: outcome.reason, exitPrice: outcome.exitPrice, pnl: outcome.pnl,
      closedAt: outcome.at, closedBy: outcome.closedBy, simulated: outcome.simulated,
    },
  });
  if (claimed.count === 0) throw new ValidationError(ALREADY_CLOSED);
  const stake = dec(trade.stake);
  const payout = stake.plus(outcome.pnl);
  const legs: Leg[] = [{ accountId: trade.accountId, symbol: "USD", bucket: "LOCKED", amount: stake.neg() }];
  if (payout.gt(0)) legs.push({ accountId: trade.accountId, symbol: "USD", bucket: "AVAILABLE", amount: payout });
  await post(tx, {
    legs,
    type: "TRADE_CLOSE",
    actorId: outcome.actorId,
    reason: CLOSE_REASON_LABEL[outcome.reason],
    reference: trade.reference,
    idempotencyKey: `trade:${trade.id}:close`,
  });
  return tx.trade.findUniqueOrThrow({ where: { id: trade.id } });
}

export type SystemDecision =
  | { kind: "close"; reason: "EXPIRY" | "TAKE_PROFIT" | "STOP_LOSS"; exitPrice: Prisma.Decimal; at: Date }
  /** Nothing has happened yet. */
  | { kind: "open" }
  /** Expired moments ago: the expiry candle may not be published yet. */
  | { kind: "wait" }
  /** The candle history could not be read. Retry later; never guess. */
  | { kind: "unavailable" };

/**
 * What the market did to this trade by `now`: the first take-profit or stop-loss touch before expiry, else (once expired)
 * the price at the expiry moment. Reads candles only for trades that can have closed.
 */
export async function resolveSystemClose(feed: PriceFeed, trade: TradeWithInstrument, now: Date): Promise<SystemDecision> {
  const expiresMs = trade.expiresAt.getTime();
  const nowMs = now.getTime();
  const expired = nowMs >= expiresMs;
  if (expired && nowMs < expiresMs + EXPIRY_GRACE_MS) return { kind: "wait" };
  try {
    if (trade.takeProfit || trade.stopLoss) {
      const targets = {
        direction: trade.direction,
        takeProfit: trade.takeProfit ? dec(trade.takeProfit) : null,
        stopLoss: trade.stopLoss ? dec(trade.stopLoss) : null,
      };
      for (const window of scanWindows(trade.openedAt.getTime(), Math.min(nowMs, expiresMs))) {
        const touch = firstTouch(await instrumentCandles(feed, trade.instrument, window.interval, window.start, window.end), targets);
        if (touch) return { kind: "close", reason: touch.reason, exitPrice: touch.price, at: new Date(touch.at) };
      }
    }
    if (!expired) return { kind: "open" };
    const seconds = await instrumentCandles(feed, trade.instrument, "1s", expiresMs - 60_000, expiresMs + 1_000);
    let exit = priceAt(seconds, expiresMs);
    if (!exit) exit = priceAt(await instrumentCandles(feed, trade.instrument, "1m", expiresMs - 3_600_000, expiresMs), expiresMs);
    return exit ? { kind: "close", reason: "EXPIRY", exitPrice: exit, at: trade.expiresAt } : { kind: "unavailable" };
  } catch (error) {
    if (error instanceof FeedError) {
      console.warn(`[trades] candles unavailable for ${trade.reference}: ${error.message}`);
      return { kind: "unavailable" };
    }
    throw error;
  }
}

export type SettleResult = "closed" | "already-closed" | "open" | "wait" | "unavailable";

async function settleWith(
  db: PrismaClient,
  trade: TradeWithInstrument,
  decision: Extract<SystemDecision, { kind: "close" }>,
): Promise<"closed" | "already-closed"> {
  const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: decision.exitPrice });
  try {
    await db.$transaction(
      (tx) => closeInTx(tx, trade, { reason: decision.reason, exitPrice: decision.exitPrice, pnl, at: decision.at, closedBy: null, actorId: null, simulated: false }),
      TX,
    );
    return "closed";
  } catch (error) {
    if (error instanceof ValidationError && error.message === ALREADY_CLOSED) return "already-closed";
    throw error;
  }
}

/** The system's own close of one trade (expiry, take-profit, stop-loss). Idempotent: a closed trade is left alone. */
export async function settleTrade(db: PrismaClient, feed: PriceFeed, tradeId: string, now: Date = new Date()): Promise<SettleResult> {
  const trade = await db.trade.findUnique({ where: { id: tradeId }, include: { instrument: true } });
  if (!trade || trade.status !== "OPEN") return "already-closed";
  const decision = await resolveSystemClose(feed, trade, now);
  if (decision.kind !== "close") return decision.kind;
  return settleWith(db, trade, decision);
}

/** Every open trade that may have closed: expired ones and ones with a take-profit or stop-loss. Used by the cron and the lazy hooks. */
export async function settleDue(
  db: PrismaClient,
  feed: PriceFeed,
  options: { userId?: string; now?: Date; limit?: number } = {},
): Promise<{ checked: number; closed: number; pending: number }> {
  const now = options.now ?? new Date();
  const trades = await db.trade.findMany({
    where: {
      status: "OPEN",
      ...(options.userId ? { userId: options.userId } : {}),
      OR: [{ expiresAt: { lte: now } }, { takeProfit: { not: null } }, { stopLoss: { not: null } }],
    },
    orderBy: { expiresAt: "asc" },
    take: options.limit ?? 100,
    select: { id: true },
  });
  let closed = 0;
  let pending = 0;
  for (const { id } of trades) {
    try {
      const result = await settleTrade(db, feed, id, now);
      if (result === "closed") closed += 1;
      else if (result === "wait" || result === "unavailable") pending += 1;
    } catch (error) {
      pending += 1;
      console.error(`[trades] settlement of ${id} failed`, error);
    }
  }
  return { checked: trades.length, closed, pending };
}

const lastLazyRun = new Map<string, number>();

/** Settles one user's due trades, at most every 5 seconds per server instance. Never throws: a read must not fail because of it. */
export async function settleUserLazily(db: PrismaClient, feed: PriceFeed, userId: string, now: Date = new Date()): Promise<void> {
  const last = lastLazyRun.get(userId);
  if (last !== undefined && now.getTime() >= last && now.getTime() - last < LAZY_INTERVAL_MS) return;
  if (lastLazyRun.size > 10_000) lastLazyRun.clear();
  lastLazyRun.set(userId, now.getTime());
  try {
    await settleDue(db, feed, { userId, now, limit: 25 });
  } catch (error) {
    console.error("[trades] lazy settlement failed", error);
  }
}

/**
 * Closes at the current live price (the owner, or an admin on any account). First asks what the market already did: a trade
 * whose take-profit or stop-loss was touched, or which expired, is settled by the system instead, so a live close can never
 * replace a result that already happened.
 */
export async function closeAtLive(
  db: PrismaClient,
  feed: PriceFeed,
  trade: TradeWithInstrument,
  options: { reason: "USER" | "ADMIN_LIVE"; actorId: string; now: Date; after?: (tx: Tx, closed: Trade) => Promise<void> },
): Promise<Trade> {
  if (trade.status !== "OPEN") throw new ValidationError(ALREADY_CLOSED);
  const decision = await resolveSystemClose(feed, trade, options.now);
  if (decision.kind === "close") {
    const result = await settleWith(db, trade, decision);
    throw new ValidationError(result === "closed" ? `This trade had already closed (${CLOSE_REASON_LABEL[decision.reason]})` : ALREADY_CLOSED);
  }
  if (decision.kind === "wait") throw new ValidationError("This trade has expired and is being settled. Refresh in a moment");
  if (decision.kind === "unavailable") throw new PriceUnavailableError();

  await refreshQuotes(db, feed, options.now);
  const price = await freshInstrumentPrice(db, trade.instrumentId, options.now);
  const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: price });
  return db.$transaction(async (tx) => {
    const closed = await closeInTx(tx, trade, {
      reason: options.reason, exitPrice: price, pnl, at: options.now,
      closedBy: options.reason === "ADMIN_LIVE" ? options.actorId : null, actorId: options.actorId, simulated: false,
    });
    if (options.after) await options.after(tx, closed);
    return closed;
  }, TX);
}

/** "Close now" from My trades. Trading locks do not stop a user closing: closing only reduces risk. */
export async function closeTradeByUser(db: PrismaClient, feed: PriceFeed, input: { userId: string; tradeId: string; now?: Date }): Promise<Trade> {
  const trade = await db.trade.findUnique({ where: { id: input.tradeId }, include: { instrument: true } });
  if (!trade || trade.userId !== input.userId) throw new NotFoundError("Unknown trade");
  return closeAtLive(db, feed, trade, { reason: "USER", actorId: input.userId, now: input.now ?? new Date() });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test:db src/lib/trades/settle.db.test.ts`
Expected: PASS, 19 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/trades/settle.ts src/lib/trades/settle.db.test.ts
git commit -m "feat: settle trades at expiry, take-profit or stop-loss from candles, and close at the live price, all through one atomic claim

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 10: Convert (swap)

**Files:**
- Create: `src/lib/trades/swap.ts`
- Test: `src/lib/trades/swap.db.test.ts`

**Interfaces:**
- Consumes: `assertCanTrade`; `ensureTradingAccounts`; `getAsset`; `parseAmount`, `requirePositive`, `dec`; `post`; `requireKey` (Task 8); `refreshQuotes`, `assetUsdPrice` (Task 7); `convertAmount` (Task 2); `MIN_SWAP_USD` (Task 2).
- Produces: `type ConvertInput = { userId: string; mode: AccountMode; from: string; to: string; amount: string; idempotencyKey: string; now?: Date }`; `convert(db: PrismaClient, feed: PriceFeed, input: ConvertInput): Promise<{ swap: Swap; replayed: boolean }>`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/swap.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { convert, type ConvertInput } from "@/lib/trades/swap";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const held = async (accountId: string, symbol: string) =>
  (await db.balance.findFirst({ where: { accountId, bucket: "AVAILABLE", asset: { symbol } } }))?.amount.toFixed() ?? "0";
const swap = (extra: Partial<ConvertInput> = {}) =>
  convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: `c-${++n}`, now: T0, ...extra });
const nothingWritten = async () => {
  expect(await db.swap.count()).toBe(0);
  expect(await db.ledgerEntry.count({ where: { type: "SWAP" } })).toBe(0);
  expect(await held(demo, "USD")).toBe("1000");
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(demo, "BTC", "0.01");
  await fund(real, "USD", "200");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "30000");
  feed.prices.set("ETHUSDT", "2500");
});

describe("convert", () => {
  it("posts both legs and a swap row, rounding the received amount down to the asset's scale", async () => {
    const { swap: row, replayed } = await swap();
    expect(replayed).toBe(false);
    expect(row.fromAmount.toFixed()).toBe("100");
    expect(row.toAmount.toFixed()).toBe("0.00333333");
    expect(row.fromPriceUsd.toFixed()).toBe("1");
    expect(row.toPriceUsd.toFixed()).toBe("30000");
    expect(await held(demo, "USD")).toBe("900");
    expect(await held(demo, "BTC")).toBe("0.01333333");
    const legs = await db.ledgerEntry.findMany({ where: { type: "SWAP" }, orderBy: { legIndex: "asc" }, include: { asset: true } });
    expect(legs.map((leg) => [leg.asset.symbol, leg.bucket, leg.amount.toFixed(), leg.idempotencyKey])).toEqual([
      ["USD", "AVAILABLE", "-100", `swap:c-${n}`],
      ["BTC", "AVAILABLE", "0.00333333", `swap:c-${n}`],
    ]);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("converts crypto to fiat at 4 decimals and crypto to crypto", async () => {
    feed.prices.set("BTCUSDT", "50000.5");
    await swap({ from: "BTC", to: "USD", amount: "0.00012345" });
    expect(await held(demo, "USD")).toBe("1006.1728"); // 6.172811725 rounded down
    await swap({ from: "BTC", to: "ETH", amount: "0.001", now: new Date(T0.getTime() + 5_000) });
    expect(await held(demo, "ETH")).toBe("0.0200002"); // 0.001 x 50000.5 / 2500
  });

  it("treats USDT as exactly one dollar", async () => {
    await fund(demo, "USDT", "10");
    await swap({ from: "USDT", to: "USD", amount: "10" });
    expect(await held(demo, "USD")).toBe("1010");
  });

  it("uses the real account in real mode", async () => {
    await swap({ mode: "REAL", amount: "50" });
    expect(await held(real, "USD")).toBe("150");
    expect(await held(demo, "USD")).toBe("1000");
  });

  it("refuses less than $1, an amount that rounds to nothing, too many decimals and the same asset twice", async () => {
    await expect(swap({ amount: "0.99" })).rejects.toThrow("The minimum conversion is $1.00");
    await expect(swap({ from: "BTC", to: "USD", amount: "0.00001" })).rejects.toThrow("The minimum conversion is $1.00"); // $0.30
    feed.prices.set("ETHUSDT", "100000000000");
    // A later moment, so the price service reads the feed again instead of serving its 3-second cache.
    await expect(swap({ to: "ETH", amount: "1", now: new Date(T0.getTime() + 5_000) })).rejects.toThrow("That amount is too small to convert");
    await expect(swap({ amount: "1.00001" })).rejects.toThrow("Amount has too many decimal places (maximum 4)");
    await expect(swap({ to: "USD" })).rejects.toThrow("Choose two different assets");
    await nothingWritten();
  });

  it("refuses a stock, an asset without a live price and a stale price", async () => {
    await expect(swap({ to: "AAPL" })).rejects.toThrow("Stocks cannot be converted");
    await expect(swap({ to: "USDC" })).rejects.toThrow("USDC has no live price and cannot be converted");
    await db.instrument.update({ where: { symbol: "BTC" }, data: { price: "30000", priceUpdatedAt: new Date(T0.getTime() - 16_000) } });
    feed.failTickers = true;
    await expect(swap()).rejects.toThrow(PriceUnavailableError);
    await nothingWritten();
  });

  it("refuses more than the available balance and a user whose trading is locked", async () => {
    await expect(swap({ amount: "1000.0001" })).rejects.toThrow(InsufficientFundsError);
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "risk review" });
    await expect(swap()).rejects.toThrow("Trading is locked: risk review");
    await nothingWritten();
  });

  it("replays a repeated key without converting twice", async () => {
    const first = await swap({ idempotencyKey: "once" });
    const again = await swap({ idempotencyKey: "once" });
    expect(again.replayed).toBe(true);
    expect(again.swap.id).toBe(first.swap.id);
    expect(await held(demo, "USD")).toBe("900");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/trades/swap.db.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/swap"".

- [ ] **Step 3: Write convert**

Create `src/lib/trades/swap.ts`:

```ts
import { Prisma, type PrismaClient, type Swap } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { assertCanTrade } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { assetUsdPrice, refreshQuotes } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import type { AccountMode } from "@/lib/mode";
import { MIN_SWAP_USD } from "@/lib/trades/labels";
import { convertAmount } from "@/lib/trades/math";
import { requireKey } from "@/lib/transfers/request";

export type ConvertInput = {
  userId: string;
  mode: AccountMode;
  from: string;
  to: string;
  amount: string;
  idempotencyKey: string;
  /** Tests only. */
  now?: Date;
};

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

async function findReplay(db: Db, userId: string, key: string): Promise<Swap | null> {
  const existing = await db.swap.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

/**
 * Converts between two enabled fiat or crypto assets at the server's fresh USD prices, from the available balance only.
 * The received amount is rounded down to the target asset's scale. Two SWAP legs and the Swap row commit together.
 */
export async function convert(db: PrismaClient, feed: PriceFeed, input: ConvertInput): Promise<{ swap: Swap; replayed: boolean }> {
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { swap: replay, replayed: true };
  await assertCanTrade(db, input.userId);

  const fromSymbol = input.from.trim().toUpperCase();
  const toSymbol = input.to.trim().toUpperCase();
  if (!fromSymbol || !toSymbol) throw new ValidationError("Choose two assets");
  if (fromSymbol === toSymbol) throw new ValidationError("Choose two different assets");
  const [fromAsset, toAsset] = await Promise.all([getAsset(db, fromSymbol), getAsset(db, toSymbol)]);
  for (const asset of [fromAsset, toAsset]) {
    if (asset.kind === "STOCK") throw new ValidationError("Stocks cannot be converted");
    if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  }
  const fromAmount = parseAmount(requirePositive(input.amount.trim()), fromAsset.scale);

  const now = input.now ?? new Date();
  await refreshQuotes(db, feed, now);
  const fromPriceUsd = await assetUsdPrice(db, fromAsset, now);
  const toPriceUsd = await assetUsdPrice(db, toAsset, now);
  if (dec(fromAmount).times(fromPriceUsd).lt(MIN_SWAP_USD)) throw new ValidationError("The minimum conversion is $1.00");
  const toAmount = convertAmount(fromAmount, fromPriceUsd, toPriceUsd, toAsset.scale);
  if (!toAmount.gt(0)) throw new ValidationError("That amount is too small to convert");

  const accountId = (await ensureTradingAccounts(db, input.userId))[input.mode];
  try {
    const swap = await db.$transaction(async (tx) => {
      const row = await tx.swap.create({
        data: {
          userId: input.userId, accountId, fromAssetId: fromAsset.id, toAssetId: toAsset.id,
          fromAmount, toAmount, fromPriceUsd, toPriceUsd, idempotencyKey: key,
        },
      });
      await post(tx, {
        legs: [
          { accountId, symbol: fromAsset.symbol, bucket: "AVAILABLE", amount: dec(fromAmount).neg() },
          { accountId, symbol: toAsset.symbol, bucket: "AVAILABLE", amount: toAmount },
        ],
        type: "SWAP",
        actorId: input.userId,
        reason: `Convert ${fromAsset.symbol} to ${toAsset.symbol}`,
        idempotencyKey: `swap:${key}`,
      });
      return row;
    }, TX);
    return { swap, replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { swap: winner, replayed: true };
    }
    throw error;
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test:db src/lib/trades/swap.db.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/trades/swap.ts src/lib/trades/swap.db.test.ts
git commit -m "feat: convert between assets at fresh server prices with round-down and a \$1 minimum

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Admin closes, the trade queue and the authorization matrix

**Files:**
- Create: `src/lib/trades/admin.ts`
- Modify: `src/lib/admin/authz.db.test.ts`
- Test: `src/lib/trades/admin.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin` (`@/lib/ledger/guard`); `requireReason` (`@/lib/ledger/admin`); `writeAudit` (`@/lib/audit`); `closeAtLive`, `closeInTx` (Task 9); `parseResult`, `computePnl` (Task 2); `isFresh` (Task 7); `RESULT_DEMO_ONLY`, `ALREADY_CLOSED` (Task 2).
- Produces:
  - `closeTradeAtLivePrice(db: PrismaClient, feed: PriceFeed, input: { actorId: string; tradeId: string; now?: Date }): Promise<{ reference: string }>`
  - `closeTradeWithResult(db: PrismaClient, input: { actorId: string; tradeId: string; pnl: string; reason: string; now?: Date }): Promise<{ reference: string }>`
  - `type QueueTrade = { id: string; reference: string; userId: string; userName: string; userEmail: string; mode: AccountMode; symbol: string; direction: "BUY" | "SELL"; stake: string; leverage: number; durationSeconds: number; entryPrice: string; openedAt: Date; expiresAt: Date; status: "OPEN" | "CLOSED"; closeReason: TradeCloseReason | null; exitPrice: string | null; pnl: string | null; closedAt: Date | null; simulated: boolean; livePnl: string | null }`
  - `listTradeQueue(db: PrismaClient, actorId: string, now?: Date): Promise<{ open: QueueTrade[]; closed: QueueTrade[] }>`
  - `openTradeCount(db: PrismaClient, actorId: string): Promise<number>`
  - `signedUsd(value: Prisma.Decimal | string): string` (for messages: `+5`, `-10`, `0`)

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/admin.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError } from "@/lib/ledger/errors";
import { refreshQuotes } from "@/lib/markets/prices";
import { closeTradeAtLivePrice, closeTradeWithResult, listTradeQueue, openTradeCount } from "@/lib/trades/admin";
import { openTrade } from "@/lib/trades/open";
import { closeTradeByUser } from "@/lib/trades/settle";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let admin: string;
let admin2: string;
let userId: string;
let demo: string;
let real: string;
let n = 0;

const usd = async (accountId: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const openOn = async (mode: "DEMO" | "REAL") =>
  (await openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: `a-${++n}`, now: at(0) })).trade;
const reload = (id: string) => db.trade.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  admin2 = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});

describe("closeTradeAtLivePrice", () => {
  it("closes any account's trade at the live price, with audit and notification in the same change", async () => {
    const trade = await openOn("REAL");
    feed.prices.set("BTCUSDT", "50500");
    expect(await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: trade.id, now: at(60) })).toEqual({ reference: trade.reference });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_LIVE", closedBy: admin, simulated: false });
    expect(closed.pnl?.toFixed()).toBe("5");
    expect(await usd(real, "AVAILABLE")).toBe("1005");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade was closed");
    expect(note.body).toContain(trade.reference);
    expect(note.body).toContain("+5 USD");
    expect(await db.auditLog.count({ where: { action: "trade.close_live", targetId: trade.id, actorId: admin } })).toBe(1);
    const leg = await db.ledgerEntry.findFirstOrThrow({ where: { type: "TRADE_CLOSE", bucket: "LOCKED" } });
    expect(leg.actorId).toBe(admin);
  });

  it("settles once when two admins, or an admin and the owner, close at the same time", async () => {
    const first = await openOn("DEMO");
    const second = await openOn("DEMO");
    const pair = await Promise.allSettled([
      closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: first.id, now: at(60) }),
      closeTradeAtLivePrice(db, feed, { actorId: admin2, tradeId: first.id, now: at(60) }),
    ]);
    expect(pair.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((pair.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toContain("This trade is already closed");
    expect(await db.auditLog.count({ where: { action: "trade.close_live" } })).toBe(1);
    expect(await db.notification.count()).toBe(1);

    const mixed = await Promise.allSettled([
      closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: second.id, now: at(61) }),
      closeTradeByUser(db, feed, { userId, tradeId: second.id, now: at(61) }),
    ]);
    expect(mixed.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.ledgerEntry.count({ where: { type: "TRADE_CLOSE", reference: second.reference } })).toBe(2);
    expect(await usd(demo, "AVAILABLE")).toBe("1000");
    expect(await usd(demo, "LOCKED")).toBe("0");
  });
});

describe("closeTradeWithResult", () => {
  it("is refused on a REAL account and writes nothing", async () => {
    const trade = await openOn("REAL");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "test" })).rejects.toThrow("Results can only be set on demo accounts");
    expect((await reload(trade.id)).status).toBe("OPEN");
    expect(await usd(real, "LOCKED")).toBe("100");
    expect(await db.auditLog.count()).toBe(0);
    expect(await db.notification.count()).toBe(0);
  });

  it("closes a DEMO trade with the entered result, marked simulated, with audit and notification", async () => {
    const trade = await openOn("DEMO");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "25", reason: "Demo session", now: at(30) });
    const closed = await reload(trade.id);
    expect(closed).toMatchObject({ status: "CLOSED", closeReason: "ADMIN_RESULT", simulated: true, closedBy: admin, exitPrice: null });
    expect(closed.pnl?.toFixed()).toBe("25");
    expect(await usd(demo, "AVAILABLE")).toBe("1025");
    expect(await usd(demo, "LOCKED")).toBe("0");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your trade was closed with a simulated result");
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "trade.close_result" } });
    expect(audit).toMatchObject({ actorId: admin, targetId: trade.id, userId });
    expect(audit.meta).toMatchObject({ reference: trade.reference, pnl: "25", reason: "Demo session", mode: "DEMO" });
  });

  it("accepts a loss of the whole stake but not more, and needs a reason", async () => {
    const trade = await openOn("DEMO");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-100.01", reason: "x" })).rejects.toThrow("A loss cannot be more than the stake (100 USD)");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-10", reason: "  " })).rejects.toThrow("A reason is required");
    await closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "-100", reason: "x" });
    expect(await usd(demo, "AVAILABLE")).toBe("900");
    expect(await usd(demo, "LOCKED")).toBe("0");
    await expect(closeTradeWithResult(db, { actorId: admin, tradeId: trade.id, pnl: "1", reason: "x" })).rejects.toThrow("This trade is already closed");
  });
});

describe("the queue", () => {
  it("lists open trades first with live P&L, then closed ones, and counts the open ones", async () => {
    const open = await openOn("DEMO");
    const done = await openOn("REAL");
    await closeTradeAtLivePrice(db, feed, { actorId: admin, tradeId: done.id, now: at(1) });
    feed.prices.set("BTCUSDT", "51000");
    await refreshQuotes(db, feed, at(10));
    const queue = await listTradeQueue(db, admin, at(10));
    expect(queue.open.map((row) => [row.reference, row.mode, row.symbol, row.livePnl])).toEqual([[open.reference, "DEMO", "BTC", "10"]]);
    expect(queue.closed.map((row) => [row.reference, row.mode, row.closeReason])).toEqual([[done.reference, "REAL", "ADMIN_LIVE"]]);
    expect(queue.open[0]).toMatchObject({ userId, userEmail: expect.stringContaining("@example.com"), stake: "100", leverage: 5 });
    expect(await openTradeCount(db, admin)).toBe(1);
  });

  it("is admin only", async () => {
    await expect(listTradeQueue(db, userId)).rejects.toThrow(NotAdminError);
    await expect(openTradeCount(db, userId)).rejects.toThrow(NotAdminError);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/trades/admin.db.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/trades/admin"".

- [ ] **Step 3: Write the admin functions**

Create `src/lib/trades/admin.ts`:

```ts
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AccountMode, TradeCloseReason } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { isFresh, refreshQuotes } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import { ALREADY_CLOSED, RESULT_DEMO_ONLY } from "@/lib/trades/labels";
import { computePnl, parseResult } from "@/lib/trades/math";
import { closeAtLive, closeInTx } from "@/lib/trades/settle";

const TX = { maxWait: 10_000, timeout: 20_000 };

/** A signed amount for messages: +5, -10, 0. */
export function signedUsd(value: Prisma.Decimal | string): string {
  const amount = dec(value);
  return amount.gt(0) ? `+${amount.toFixed()}` : amount.toFixed();
}

/** Any account, demo or real. Runs the same system check and atomic claim as every other close. */
export async function closeTradeAtLivePrice(
  db: PrismaClient,
  feed: PriceFeed,
  input: { actorId: string; tradeId: string; now?: Date },
): Promise<{ reference: string }> {
  await assertAdmin(db, input.actorId);
  const trade = await db.trade.findUnique({ where: { id: input.tradeId }, include: { instrument: true } });
  if (!trade) throw new NotFoundError("Unknown trade");
  const closed = await closeAtLive(db, feed, trade, {
    reason: "ADMIN_LIVE",
    actorId: input.actorId,
    now: input.now ?? new Date(),
    after: async (tx, row) => {
      const pnl = signedUsd(row.pnl ?? "0");
      await tx.notification.create({
        data: {
          userId: row.userId, createdBy: input.actorId, popup: false, title: "Your trade was closed",
          body: `An administrator closed your trade ${row.reference} at the live price of ${row.exitPrice?.toFixed()} USD. Result: ${pnl} USD.`,
        },
      });
      await writeAudit(tx, {
        actorId: input.actorId, action: "trade.close_live", targetType: "Trade", targetId: row.id, userId: row.userId,
        meta: { reference: row.reference, exitPrice: row.exitPrice?.toFixed() ?? null, pnl: row.pnl?.toFixed() ?? null },
      });
    },
  });
  return { reference: closed.reference };
}

/**
 * Closes a DEMO trade with a P&L the admin enters. Refused on a REAL account, in the domain code, whatever the form says:
 * the standing ruling against fabricated results on real accounts. The user sees the result marked as simulated.
 */
export async function closeTradeWithResult(
  db: PrismaClient,
  input: { actorId: string; tradeId: string; pnl: string; reason: string; now?: Date },
): Promise<{ reference: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const trade = await tx.trade.findUnique({ where: { id: input.tradeId }, include: { account: true } });
    if (!trade) throw new NotFoundError("Unknown trade");
    if (trade.account.mode !== "DEMO") throw new ValidationError(RESULT_DEMO_ONLY);
    if (trade.status !== "OPEN") throw new ValidationError(ALREADY_CLOSED);
    const pnl = parseResult(input.pnl, trade.stake, trade.leverage);
    const closed = await closeInTx(tx, trade, {
      reason: "ADMIN_RESULT", exitPrice: null, pnl, at: input.now ?? new Date(), closedBy: input.actorId, actorId: input.actorId, simulated: true,
    });
    await tx.notification.create({
      data: {
        userId: trade.userId, createdBy: input.actorId, popup: false, title: "Your trade was closed with a simulated result",
        body: `Trade ${trade.reference} on your demo account was closed by an administrator with a simulated result of ${signedUsd(pnl)} USD.`,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "trade.close_result", targetType: "Trade", targetId: trade.id, userId: trade.userId,
      meta: { reference: trade.reference, pnl: pnl.toFixed(), reason, mode: "DEMO" },
    });
    return { reference: closed.reference };
  }, TX);
}

export type QueueTrade = {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  mode: AccountMode;
  symbol: string;
  direction: "BUY" | "SELL";
  stake: string;
  leverage: number;
  durationSeconds: number;
  entryPrice: string;
  openedAt: Date;
  expiresAt: Date;
  status: "OPEN" | "CLOSED";
  closeReason: TradeCloseReason | null;
  exitPrice: string | null;
  pnl: string | null;
  closedAt: Date | null;
  simulated: boolean;
  livePnl: string | null;
};

const include = {
  user: { select: { id: true, name: true, email: true } },
  account: { select: { mode: true } },
  instrument: { select: { symbol: true, price: true, priceUpdatedAt: true } },
} satisfies Prisma.TradeInclude;

function toRow(row: Prisma.TradeGetPayload<{ include: typeof include }>, now: Date): QueueTrade {
  const price = row.instrument.price;
  const live = row.status === "OPEN" && price && isFresh(row.instrument.priceUpdatedAt, now)
    ? computePnl({ stake: row.stake, leverage: row.leverage, direction: row.direction, entry: row.entryPrice, exit: price }).toFixed()
    : null;
  return {
    id: row.id, reference: row.reference, userId: row.user.id, userName: row.user.name, userEmail: row.user.email, mode: row.account.mode,
    symbol: row.instrument.symbol, direction: row.direction, stake: row.stake.toFixed(), leverage: row.leverage, durationSeconds: row.durationSeconds,
    entryPrice: row.entryPrice.toFixed(), openedAt: row.openedAt, expiresAt: row.expiresAt, status: row.status, closeReason: row.closeReason,
    exitPrice: row.exitPrice?.toFixed() ?? null, pnl: row.pnl?.toFixed() ?? null, closedAt: row.closedAt, simulated: row.simulated, livePnl: live,
  };
}

/** Open trades (soonest expiry first), then the 50 most recently closed. */
export async function listTradeQueue(db: PrismaClient, actorId: string, now: Date = new Date()): Promise<{ open: QueueTrade[]; closed: QueueTrade[] }> {
  await assertAdmin(db, actorId);
  const [open, closed] = await Promise.all([
    db.trade.findMany({ where: { status: "OPEN" }, include, orderBy: [{ expiresAt: "asc" }, { id: "asc" }], take: 200 }),
    db.trade.findMany({ where: { status: "CLOSED" }, include, orderBy: [{ closedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { open: open.map((row) => toRow(row, now)), closed: closed.map((row) => toRow(row, now)) };
}

export async function openTradeCount(db: PrismaClient, actorId: string): Promise<number> {
  await assertAdmin(db, actorId);
  return db.trade.count({ where: { status: "OPEN" } });
}

/** For the admin page: fresh prices first, so live P&L is current. Never throws. */
export async function refreshForQueue(db: PrismaClient, feed: PriceFeed): Promise<void> {
  try {
    await refreshQuotes(db, feed);
  } catch (error) {
    console.error("[trades] price refresh for the queue failed", error);
  }
}
```

`listTradeQueue` never reads the feed: the admin page refreshes prices first (`refreshForQueue`), which is why the queue test calls `refreshQuotes` itself before listing.

- [ ] **Step 4: Add the new admin functions to the authorization matrix**

In `src/lib/admin/authz.db.test.ts`:

Add imports after the existing `@/lib/transfers/queue` import:

```ts
import { closeTradeAtLivePrice, closeTradeWithResult, listTradeQueue, openTradeCount } from "@/lib/trades/admin";
import { createFakeFeed } from "@/test/fake-feed";
```

Inside `calls`, after the `pendingCounts` entry, add:

```ts
    closeTradeAtLivePrice: () => closeTradeAtLivePrice(db, createFakeFeed(), { actorId, tradeId: "t" }),
    closeTradeWithResult: () => closeTradeWithResult(db, { actorId, tradeId: "t", pnl: "1", reason: "x" }),
    listTradeQueue: () => listTradeQueue(db, actorId),
    openTradeCount: () => openTradeCount(db, actorId),
```

After `expect(await db.bankDetail.count()).toBe(0);` add:

```ts
  expect(await db.trade.count()).toBe(0);
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/trades/admin.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: PASS, 7 tests in the new file and the matrix test.

- [ ] **Step 6: Commit**

```bash
git add src/lib/trades/admin.ts src/lib/trades/admin.db.test.ts src/lib/admin/authz.db.test.ts
git commit -m "feat: admin close at live price, demo-only close with result, trade queue; authorization matrix

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Trade and market queries, the watchlist, and activity labels

**Files:**
- Create: `src/lib/trades/queries.ts`
- Modify: `src/lib/assets/view.ts`, `src/lib/assets/view.test.ts`, `src/app/(app)/manage/users/[id]/balances/page.tsx`
- Test: `src/lib/trades/queries.db.test.ts`, `src/lib/assets/view.db.test.ts` (one new test)

**Interfaces:**
- Consumes: `isFresh` (Task 7); `computePnl` (Task 2); `ensureTradingAccounts`; `listEntries` (`@/lib/ledger/history`).
- Produces (`queries.ts`, all decimals as strings so pages can pass them to client components):
  - `type MarketRow = { symbol: string; name: string; category: InstrumentCategory; feedSymbol: string | null; price: string | null; change24h: string | null; stale: boolean; tradable: boolean; starred: boolean }`
  - `listMarkets(db: Db, userId: string, now?: Date): Promise<MarketRow[]>`
  - `toggleWatch(db: Db, input: { userId: string; symbol: string }): Promise<boolean>` (true when now starred)
  - `type TradeRow = { id: string; reference: string; symbol: string; direction: "BUY" | "SELL"; stake: string; leverage: number; durationSeconds: number; entryPrice: string; exitPrice: string | null; takeProfit: string | null; stopLoss: string | null; openedAt: Date; expiresAt: Date; closedAt: Date | null; closeReason: TradeCloseReason | null; pnl: string | null; simulated: boolean; livePnl: string | null }`
  - `listMyTrades(db: Db, userId: string, mode: AccountMode, now?: Date): Promise<{ open: TradeRow[]; closed: TradeRow[] }>`
  - `type SwapRow = { id: string; createdAt: Date; from: string; to: string; fromAmount: string; toAmount: string; fromPriceUsd: string; toPriceUsd: string }`
  - `listSwaps(db: Db, userId: string, mode: AccountMode): Promise<SwapRow[]>`
  - `type TicketInstrument = { symbol: string; name: string; category: InstrumentCategory; feedSymbol: string; price: string | null; stale: boolean }`
  - `type ConvertAsset = { symbol: string; name: string; scale: number; available: string; priceUsd: string | null; quoteSymbol: string | null }`
  - `type TicketData = { usdAvailable: string; instruments: TicketInstrument[]; convertAssets: ConvertAsset[] }`
  - `getTicketData(db: Db, userId: string, mode: AccountMode, now?: Date): Promise<TicketData>`
  - `type LiveQuote = { price: string | null; change24h: string | null; stale: boolean }`
  - `type PricePayload = { at: string; instruments: Record<string, LiveQuote>; trades: Record<string, { pnl: string | null }>; openIds: string[] }`
  - `pricePayload(db: Db, userId: string, mode: AccountMode, now?: Date): Promise<PricePayload>`
- Produces (`view.ts`): `activityLabel(type: LedgerEntryType, amount: Prisma.Decimal, bucket: Bucket): string | null` (new third parameter).

- [ ] **Step 1: Write the failing tests**

Create `src/lib/trades/queries.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { refreshQuotes } from "@/lib/markets/prices";
import { closeTradeByUser } from "@/lib/trades/settle";
import { openTrade } from "@/lib/trades/open";
import { getTicketData, listMarkets, listMyTrades, listSwaps, pricePayload, toggleWatch } from "@/lib/trades/queries";
import { convert } from "@/lib/trades/swap";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);
let feed: FakeFeed;
let userId: string;
let demo: string;
let n = 0;

const open = async (mode: "DEMO" | "REAL" = "DEMO") =>
  (await openTrade(db, feed, { userId, mode, symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: `q-${++n}`, now: at(0) })).trade;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "1000");
  await fund(u.accountIds.REAL, "USD", "1000");
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
  feed.prices.set("ETHUSDT", "2500");
});

describe("listMarkets and toggleWatch", () => {
  it("lists enabled instruments with live or indicative prices, staleness and stars", async () => {
    await refreshQuotes(db, feed, at(0));
    await db.instrument.update({ where: { symbol: "XAU" }, data: { enabled: false } });
    expect(await toggleWatch(db, { userId, symbol: "ETH" })).toBe(true);
    const rows = await listMarkets(db, userId, at(5));
    expect(rows.map((row) => row.symbol)).toEqual(["BTC", "ETH", "EURUSD", "AAPL"]);
    expect(rows[0]).toMatchObject({ category: "CRYPTO", price: "50000", change24h: "1.5", stale: false, tradable: true, starred: false, feedSymbol: "BTCUSDT" });
    expect(rows[1]).toMatchObject({ starred: true });
    expect(rows[2]).toMatchObject({ price: null, stale: true }); // the feed did not price EURUSDT
    expect(rows[3]).toMatchObject({ category: "STOCK", price: "300", change24h: null, stale: false, tradable: false });
    expect((await listMarkets(db, userId, at(30)))[0].stale).toBe(true);
  });

  it("toggles a star on and off and refuses an unknown symbol", async () => {
    expect(await toggleWatch(db, { userId, symbol: "BTC" })).toBe(true);
    expect(await toggleWatch(db, { userId, symbol: "BTC" })).toBe(false);
    expect(await db.watchlist.count()).toBe(0);
    await expect(toggleWatch(db, { userId, symbol: "NOPE" })).rejects.toThrow("Unknown instrument");
  });
});

describe("listMyTrades and pricePayload", () => {
  it("splits the active account's trades into open (with live P&L) and closed", async () => {
    const stillOpen = await open();
    const done = await open();
    await open("REAL");
    feed.prices.set("BTCUSDT", "51000");
    await closeTradeByUser(db, feed, { userId, tradeId: done.id, now: at(10) });
    const { open: openRows, closed } = await listMyTrades(db, userId, "DEMO", at(11));
    expect(openRows.map((row) => [row.reference, row.symbol, row.livePnl])).toEqual([[stillOpen.reference, "BTC", "10"]]);
    expect(closed.map((row) => [row.reference, row.closeReason, row.pnl, row.exitPrice])).toEqual([[done.reference, "USER", "10", "51000"]]);
    expect((await listMyTrades(db, userId, "REAL", at(11))).open).toHaveLength(1);
  });

  it("returns quotes for every fed instrument and live P&L for the caller's open trades only", async () => {
    const mine = await open();
    const other = await createUser();
    await fund(other.accountIds.DEMO, "USD", "100");
    await openTrade(db, feed, { userId: other.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "10", leverage: "1", durationSeconds: "600", idempotencyKey: "other", now: at(0) });
    const payload = await pricePayload(db, userId, "DEMO", at(2));
    expect(payload.instruments.BTC).toEqual({ price: "50000", change24h: "1.5", stale: false });
    expect(payload.instruments.AAPL).toBeUndefined();
    expect(payload.openIds).toEqual([mine.id]);
    expect(payload.trades).toEqual({ [mine.id]: { pnl: "0" } });
  });
});

describe("getTicketData and listSwaps", () => {
  it("offers tradable non-stock instruments and convertible assets with balances", async () => {
    await refreshQuotes(db, feed, at(0));
    await fund(demo, "BTC", "0.5");
    const data = await getTicketData(db, userId, "DEMO", at(1));
    expect(data.usdAvailable).toBe("1000");
    expect(data.instruments.map((i) => i.symbol)).toEqual(["BTC", "ETH", "EURUSD", "XAU"]);
    expect(data.convertAssets.map((a) => a.symbol).sort()).toEqual(["BTC", "ETH", "USD", "USDT"]);
    expect(data.convertAssets.find((a) => a.symbol === "BTC")).toMatchObject({ available: "0.5", priceUsd: "50000", quoteSymbol: "BTC", scale: 8 });
    expect(data.convertAssets.find((a) => a.symbol === "USD")).toMatchObject({ available: "1000", priceUsd: "1", quoteSymbol: null });
  });

  it("lists the active account's swaps, newest first", async () => {
    await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "s1", now: at(0) });
    await convert(db, feed, { userId, mode: "DEMO", from: "USD", to: "ETH", amount: "50", idempotencyKey: "s2", now: at(1) });
    const rows = await listSwaps(db, userId, "DEMO");
    expect(rows.map((row) => [row.from, row.to, row.fromAmount, row.toAmount])).toEqual([["USD", "ETH", "50", "0.02"], ["USD", "BTC", "100", "0.002"]]);
    expect(await listSwaps(db, userId, "REAL")).toEqual([]);
  });
});
```

Replace the `describe("activityLabel", …)` block in `src/lib/assets/view.test.ts` with:

```ts
describe("activityLabel", () => {
  it("names user-visible entries and hides the internal hold, release and trade-open moves", () => {
    expect(activityLabel("DEPOSIT", d("1"), "AVAILABLE")).toBe("Deposit");
    expect(activityLabel("WITHDRAWAL", d("-1"), "LOCKED")).toBe("Withdrawal");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("5"), "AVAILABLE")).toBe("Balance credit");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("-5"), "AVAILABLE")).toBe("Balance debit");
    expect(activityLabel("DEMO_RESET", d("-5"), "AVAILABLE")).toBe("Demo reset");
    expect(activityLabel("HOLD", d("-5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("RELEASE", d("5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("TRADE_OPEN", d("-5"), "AVAILABLE")).toBeNull();
    expect(activityLabel("TRADE_OPEN", d("5"), "LOCKED")).toBeNull();
  });

  it("shows the payout leg of a closed trade and both legs of a swap", () => {
    expect(activityLabel("TRADE_CLOSE", d("110"), "AVAILABLE")).toBe("Trade closed");
    expect(activityLabel("TRADE_CLOSE", d("-100"), "LOCKED")).toBeNull();
    expect(activityLabel("SWAP", d("-100"), "AVAILABLE")).toBe("Swap");
    expect(activityLabel("SWAP", d("0.002"), "AVAILABLE")).toBe("Swap");
  });
});
```

Add to `src/lib/assets/view.db.test.ts`, inside its outer `describe` (it already has `db`, `resetDb`, a `userId` and `real` set up in `beforeEach`; add the imports `import { openTrade } from "@/lib/trades/open";`, `import { closeTradeByUser } from "@/lib/trades/settle";`, `import { createFakeFeed } from "@/test/fake-feed";` and `seedTestInstruments` to the fixtures import):

```ts
  it("shows a closed trade's payout and hides the trade's internal moves", async () => {
    await seedTestInstruments();
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "1000", reason: "x" });
    const feed = createFakeFeed();
    feed.prices.set("BTCUSDT", "50000");
    const now = new Date("2026-12-07T10:00:00Z");
    const { trade } = await openTrade(db, feed, { userId, mode: "REAL", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "600", idempotencyKey: "v-1", now });
    feed.prices.set("BTCUSDT", "50500");
    await closeTradeByUser(db, feed, { userId, tradeId: trade.id, now: new Date(now.getTime() + 10_000) });
    const { activity } = await loadAssetsView(db, userId, "REAL");
    expect(activity.map((a) => [a.label, a.amount])).toEqual([["Trade closed", "105"], ["Balance credit", "1000"]]);
  });
```

(If `view.db.test.ts` names its variables differently, read its `beforeEach` first and use its names for the admin id, the user id and the REAL account id; it creates an admin, a user and seeds the test assets.)

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/assets/view.test.ts` and `pnpm test:db src/lib/trades/queries.db.test.ts src/lib/assets/view.db.test.ts`
Expected: FAIL: `activityLabel` returns null for `TRADE_CLOSE`/`SWAP`, the new view test sees no "Trade closed", and `@/lib/trades/queries` does not resolve.

- [ ] **Step 3: Extend the activity panel**

In `src/lib/assets/view.ts`:

Change the enums import to `import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";`. Replace `activityLabel` and `VISIBLE` with:

```ts
/**
 * What the user sees for a ledger entry. Holds, releases and the stake moving into a trade are internal moves, so they are not
 * shown. A closed trade shows its payout (the AVAILABLE leg) as "Trade closed"; a total loss has no payout leg and shows nothing
 * here (My trades shows it). Each side of a conversion shows as "Swap".
 */
export function activityLabel(type: LedgerEntryType, amount: Prisma.Decimal, bucket: Bucket): string | null {
  switch (type) {
    case "DEPOSIT": return "Deposit";
    case "WITHDRAWAL": return "Withdrawal";
    case "ADMIN_ADJUSTMENT": return amount.gt(0) ? "Balance credit" : "Balance debit";
    case "DEMO_RESET": return "Demo reset";
    case "TRADE_CLOSE": return bucket === "AVAILABLE" ? "Trade closed" : null;
    case "SWAP": return "Swap";
    default: return null;
  }
}

const VISIBLE: LedgerEntryType[] = ["DEPOSIT", "WITHDRAWAL", "ADMIN_ADJUSTMENT", "DEMO_RESET", "TRADE_CLOSE", "SWAP"];
const ACTIVITY_ROWS = 10;
```

In `loadAssetsView`, change `listEntries(db, accountId, { limit: 10, types: VISIBLE })` to `listEntries(db, accountId, { limit: ACTIVITY_ROWS * 2, types: VISIBLE })`, and replace the `const activity = entries.flatMap(…);` statement with:

```ts
  const activity = entries
    .flatMap((entry) => {
      const label = activityLabel(entry.type, entry.amount, entry.bucket);
      return label
        ? [{ id: entry.id, createdAt: entry.createdAt, label, symbol: entry.asset.symbol, amount: entry.amount.toFixed(), valueUsd: dec(entry.amount).abs().times(dec(entry.usdPrice)).toFixed() }]
        : [];
    })
    .slice(0, ACTIVITY_ROWS);
```

In `src/app/(app)/manage/users/[id]/balances/page.tsx`, add three entries to the `LABEL` record after `RELEASE: "Release",`:

```ts
  TRADE_OPEN: "Trade opened (stake locked)",
  TRADE_CLOSE: "Trade closed",
  SWAP: "Swap",
```

- [ ] **Step 4: Write the queries**

Create `src/lib/trades/queries.ts`:

```ts
import type { InstrumentCategory, TradeCloseReason } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { isFresh } from "@/lib/markets/prices";
import type { AccountMode } from "@/lib/mode";
import { computePnl } from "@/lib/trades/math";

export type MarketRow = {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  feedSymbol: string | null;
  price: string | null;
  change24h: string | null;
  stale: boolean;
  tradable: boolean;
  starred: boolean;
};

/** Every enabled instrument. Stocks show their asset's indicative price and are never stale or tradable. */
export async function listMarkets(db: Db, userId: string, now: Date = new Date()): Promise<MarketRow[]> {
  const [instruments, stars] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true }, include: { asset: { select: { priceUsd: true } } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    db.watchlist.findMany({ where: { userId }, select: { instrumentId: true } }),
  ]);
  const starred = new Set(stars.map((star) => star.instrumentId));
  return instruments.map((instrument) => {
    const stock = instrument.category === "STOCK";
    return {
      symbol: instrument.symbol,
      name: instrument.name,
      category: instrument.category,
      feedSymbol: instrument.feedSymbol,
      price: stock ? (instrument.asset?.priceUsd.toFixed() ?? null) : (instrument.price?.toFixed() ?? null),
      change24h: stock ? null : (instrument.change24h?.toFixed() ?? null),
      stale: !stock && !isFresh(instrument.priceUpdatedAt, now),
      tradable: !stock && instrument.tradable && instrument.feedSymbol !== null,
      starred: starred.has(instrument.id),
    };
  });
}

/** Stars or un-stars an instrument for the user. Returns true when it is starred afterwards. */
export async function toggleWatch(db: Db, input: { userId: string; symbol: string }): Promise<boolean> {
  const instrument = await db.instrument.findUnique({ where: { symbol: input.symbol } });
  if (!instrument) throw new NotFoundError("Unknown instrument");
  const removed = await db.watchlist.deleteMany({ where: { userId: input.userId, instrumentId: instrument.id } });
  if (removed.count > 0) return false;
  await db.watchlist.createMany({ data: [{ userId: input.userId, instrumentId: instrument.id }], skipDuplicates: true });
  return true;
}

export type TradeRow = {
  id: string;
  reference: string;
  symbol: string;
  direction: "BUY" | "SELL";
  stake: string;
  leverage: number;
  durationSeconds: number;
  entryPrice: string;
  exitPrice: string | null;
  takeProfit: string | null;
  stopLoss: string | null;
  openedAt: Date;
  expiresAt: Date;
  closedAt: Date | null;
  closeReason: TradeCloseReason | null;
  pnl: string | null;
  simulated: boolean;
  livePnl: string | null;
};

type WithInstrument = {
  id: string; reference: string; direction: "BUY" | "SELL"; stake: { toFixed(): string }; leverage: number; durationSeconds: number;
  entryPrice: { toFixed(): string }; exitPrice: { toFixed(): string } | null; takeProfit: { toFixed(): string } | null;
  stopLoss: { toFixed(): string } | null; openedAt: Date; expiresAt: Date; closedAt: Date | null; closeReason: TradeCloseReason | null;
  pnl: { toFixed(): string } | null; simulated: boolean; status: "OPEN" | "CLOSED";
  instrument: { symbol: string; price: { toFixed(): string } | null; priceUpdatedAt: Date | null };
};

function livePnl(trade: WithInstrument, now: Date): string | null {
  const price = trade.instrument.price;
  if (trade.status !== "OPEN" || !price || !isFresh(trade.instrument.priceUpdatedAt, now)) return null;
  return computePnl({ stake: trade.stake.toFixed(), leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice.toFixed(), exit: price.toFixed() }).toFixed();
}

function toTradeRow(trade: WithInstrument, now: Date): TradeRow {
  return {
    id: trade.id, reference: trade.reference, symbol: trade.instrument.symbol, direction: trade.direction, stake: trade.stake.toFixed(),
    leverage: trade.leverage, durationSeconds: trade.durationSeconds, entryPrice: trade.entryPrice.toFixed(),
    exitPrice: trade.exitPrice?.toFixed() ?? null, takeProfit: trade.takeProfit?.toFixed() ?? null, stopLoss: trade.stopLoss?.toFixed() ?? null,
    openedAt: trade.openedAt, expiresAt: trade.expiresAt, closedAt: trade.closedAt, closeReason: trade.closeReason,
    pnl: trade.pnl?.toFixed() ?? null, simulated: trade.simulated, livePnl: livePnl(trade, now),
  };
}

const instrumentSelect = { select: { symbol: true, price: true, priceUpdatedAt: true } } as const;

/** The active account's open trades (newest first) and its 50 most recently closed trades. */
export async function listMyTrades(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<{ open: TradeRow[]; closed: TradeRow[] }> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [open, closed] = await Promise.all([
    db.trade.findMany({ where: { accountId, status: "OPEN" }, include: { instrument: instrumentSelect }, orderBy: [{ openedAt: "desc" }, { id: "desc" }] }),
    db.trade.findMany({ where: { accountId, status: "CLOSED" }, include: { instrument: instrumentSelect }, orderBy: [{ closedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { open: open.map((t) => toTradeRow(t, now)), closed: closed.map((t) => toTradeRow(t, now)) };
}

export type SwapRow = { id: string; createdAt: Date; from: string; to: string; fromAmount: string; toAmount: string; fromPriceUsd: string; toPriceUsd: string };

export async function listSwaps(db: Db, userId: string, mode: AccountMode): Promise<SwapRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.swap.findMany({
    where: { accountId },
    include: { fromAsset: { select: { symbol: true } }, toAsset: { select: { symbol: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  });
  return rows.map((row) => ({
    id: row.id, createdAt: row.createdAt, from: row.fromAsset.symbol, to: row.toAsset.symbol, fromAmount: row.fromAmount.toFixed(),
    toAmount: row.toAmount.toFixed(), fromPriceUsd: row.fromPriceUsd.toFixed(), toPriceUsd: row.toPriceUsd.toFixed(),
  }));
}

export type TicketInstrument = { symbol: string; name: string; category: InstrumentCategory; feedSymbol: string; price: string | null; stale: boolean };
export type ConvertAsset = { symbol: string; name: string; scale: number; available: string; priceUsd: string | null; quoteSymbol: string | null };
export type TicketData = { usdAvailable: string; instruments: TicketInstrument[]; convertAssets: ConvertAsset[] };

/** Everything the Buy, Sell and Convert ticket needs, for the active account. Prices here are display hints only. */
export async function getTicketData(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<TicketData> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [instruments, balances, assets] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true, tradable: true, feedSymbol: { not: null }, category: { not: "STOCK" } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    db.balance.findMany({ where: { accountId, bucket: "AVAILABLE" }, include: { asset: { select: { symbol: true } } } }),
    db.asset.findMany({
      where: { enabled: true, kind: { in: ["FIAT", "CRYPTO"] } },
      include: { instruments: { where: { enabled: true, feedSymbol: { not: null } }, take: 1 } },
      orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }],
    }),
  ]);
  const available = new Map(balances.map((row) => [row.asset.symbol, row.amount.toFixed()]));
  const convertAssets: ConvertAsset[] = assets.flatMap((asset) => {
    const pinned = asset.symbol === "USD" || asset.symbol === "USDT";
    const instrument = asset.instruments[0];
    if (!pinned && !instrument) return [];
    const price = pinned ? "1" : instrument.price && isFresh(instrument.priceUpdatedAt, now) ? instrument.price.toFixed() : null;
    return [{ symbol: asset.symbol, name: asset.name, scale: asset.scale, available: available.get(asset.symbol) ?? "0", priceUsd: price, quoteSymbol: pinned ? null : instrument.symbol }];
  });
  return {
    usdAvailable: available.get("USD") ?? "0",
    instruments: instruments.map((i) => ({
      symbol: i.symbol, name: i.name, category: i.category, feedSymbol: i.feedSymbol as string,
      price: i.price?.toFixed() ?? null, stale: !isFresh(i.priceUpdatedAt, now),
    })),
    convertAssets,
  };
}

export type LiveQuote = { price: string | null; change24h: string | null; stale: boolean };
export type PricePayload = { at: string; instruments: Record<string, LiveQuote>; trades: Record<string, { pnl: string | null }>; openIds: string[] };

/** What GET /api/prices returns: quotes for every fed instrument, and live P&L for the caller's open trades in the active mode. */
export async function pricePayload(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<PricePayload> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [instruments, open] = await Promise.all([
    db.instrument.findMany({ where: { enabled: true, feedSymbol: { not: null } } }),
    db.trade.findMany({ where: { accountId, status: "OPEN" }, include: { instrument: instrumentSelect }, orderBy: [{ openedAt: "desc" }, { id: "desc" }] }),
  ]);
  return {
    at: now.toISOString(),
    instruments: Object.fromEntries(
      instruments.map((i) => [i.symbol, { price: i.price?.toFixed() ?? null, change24h: i.change24h?.toFixed() ?? null, stale: !isFresh(i.priceUpdatedAt, now) }]),
    ),
    trades: Object.fromEntries(open.map((trade) => [trade.id, { pnl: livePnl(trade, now) }])),
    openIds: open.map((trade) => trade.id),
  };
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test src/lib/assets/view.test.ts`
Expected: PASS.

Run: `pnpm test:db src/lib/trades/queries.db.test.ts src/lib/assets/view.db.test.ts`
Expected: PASS (6 new query tests, the view tests including the new one).

Run: `pnpm typecheck`
Expected: clean (the balances page's `LABEL` is a `Record<string, string>`, so it compiles either way; the new labels make the admin history readable).

- [ ] **Step 6: Commit**

```bash
git add src/lib/trades/queries.ts src/lib/trades/queries.db.test.ts src/lib/assets/view.ts src/lib/assets/view.test.ts src/lib/assets/view.db.test.ts "src/app/(app)/manage/users/[id]/balances/page.tsx"
git commit -m "feat: markets, watchlist, my trades, swaps, ticket and live price queries; trade and swap activity labels

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 13: Server actions, the price route, the cron route and its schedule

**Files:**
- Create: `src/actions/trades.ts`, `src/actions/admin/trades.ts`
- Create: `src/lib/trades/cron-auth.ts`
- Create: `src/app/api/prices/route.ts`, `src/app/api/cron/settle-trades/route.ts`
- Create: `vercel.json`
- Modify: `src/lib/public-paths.ts`, `src/lib/public-paths.test.ts`, `.env.example`
- Test: `src/actions/trades.test.ts`, `src/lib/trades/cron-auth.test.ts`, `src/app/api/prices/route.test.ts`, `src/app/api/cron/settle-trades/route.test.ts`

**Interfaces:**
- Consumes: `runUserAction` (`@/lib/user-action`); `runAdminAction` (`@/lib/admin/run-action`); `text`, `keyOf` (`@/lib/admin/form`); `getAccountMode` (`@/lib/mode-server`); `getSessionUser` (`@/lib/session`); `getFeed` (Task 5); `refreshQuotes` (Task 7); `openTrade` (Task 8); `closeTradeByUser`, `settleDue`, `settleUserLazily` (Task 9); `convert` (Task 10); `closeTradeAtLivePrice`, `closeTradeWithResult` (Task 11); `toggleWatch`, `pricePayload` (Task 12).
- Produces: server actions `openTradeAction(fd)`, `closeTradeAction(fd)`, `convertAction(fd)`, `toggleWatchAction(fd)` (form fields: `symbol`, `direction`, `stake`, `leverage`, `durationSeconds`, `useTargets` = `"on"`, `takeProfit`, `stopLoss`, `tradeId`, `from`, `to`, `amount`, `idempotencyKey`), `closeTradeAtLiveAction(fd)` and `closeTradeWithResultAction(fd)` (fields `tradeId`, `pnl`, `reason`), all returning `Promise<ActionResult>`; `isCronAuthorized(header: string | null, secret: string | undefined): boolean`; `GET /api/prices` → `{ feed: "binance" | "stub" | "test" } & PricePayload` (401 without a session); `GET /api/cron/settle-trades` → `{ checked, closed, pending }` (401 without the secret).

- [ ] **Step 1: Write the failing tests**

Create `src/lib/trades/cron-auth.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { isCronAuthorized } from "@/lib/trades/cron-auth";

const SECRET = "s3cret-value-of-32-characters-xx";

describe("isCronAuthorized", () => {
  it("accepts exactly Bearer and the secret", () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("refuses a missing, wrong or differently formatted header", () => {
    for (const header of [null, "", SECRET, `bearer ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(0, -1)}`, "Bearer "]) {
      expect(isCronAuthorized(header, SECRET), String(header)).toBe(false);
    }
  });

  it("fails closed when the secret is unset or too short", () => {
    expect(isCronAuthorized("Bearer ", undefined)).toBe(false);
    expect(isCronAuthorized("Bearer ", "")).toBe(false);
    expect(isCronAuthorized("Bearer short", "short")).toBe(false);
  });
});
```

Create `src/app/api/cron/settle-trades/route.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settleDue = vi.fn();
const refreshQuotes = vi.fn();
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "test" }) }));
vi.mock("@/lib/markets/prices", () => ({ refreshQuotes: (...args: unknown[]) => refreshQuotes(...args) }));
vi.mock("@/lib/trades/settle", () => ({ settleDue: (...args: unknown[]) => settleDue(...args) }));

import { GET } from "@/app/api/cron/settle-trades/route";

const SECRET = "a-long-enough-cron-secret-123456";
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/settle-trades", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  settleDue.mockReset().mockResolvedValue({ checked: 2, closed: 1, pending: 1 });
  refreshQuotes.mockReset().mockResolvedValue(true);
  process.env.CRON_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/settle-trades", () => {
  it("refuses a missing or wrong secret with 401 and settles nothing", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(settleDue).not.toHaveBeenCalled();
    expect(refreshQuotes).not.toHaveBeenCalled();
  });

  it("refuses everything when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(settleDue).not.toHaveBeenCalled();
  });

  it("settles due trades with the right secret and reports the counts", async () => {
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ checked: 2, closed: 1, pending: 1 });
    expect(settleDue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "test" }), { limit: 100 });
  });
});
```

Create `src/app/api/prices/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const settleUserLazily = vi.fn();
const pricePayload = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/mode-server", () => ({ getAccountMode: async () => "REAL" }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "stub" }) }));
vi.mock("@/lib/markets/prices", () => ({ refreshQuotes: async () => true }));
vi.mock("@/lib/trades/settle", () => ({ settleUserLazily: (...args: unknown[]) => settleUserLazily(...args) }));
vi.mock("@/lib/trades/queries", () => ({ pricePayload: (...args: unknown[]) => pricePayload(...args) }));

import { GET } from "@/app/api/prices/route";

beforeEach(() => {
  getSessionUser.mockReset();
  settleUserLazily.mockReset().mockResolvedValue(undefined);
  pricePayload.mockReset().mockResolvedValue({ at: "x", instruments: {}, trades: {}, openIds: [] });
});

describe("GET /api/prices", () => {
  it("needs a signed-in, non-suspended user", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: new Date() });
    expect((await GET()).status).toBe(401);
    expect(pricePayload).not.toHaveBeenCalled();
  });

  it("settles the caller's due trades and returns prices for the active mode, uncached", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(settleUserLazily).toHaveBeenCalledWith(expect.anything(), expect.anything(), "u");
    expect(pricePayload).toHaveBeenCalledWith(expect.anything(), "u", "REAL");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ feed: "stub", openIds: [] });
  });
});
```

Create `src/actions/trades.test.ts` (the user and the mode come from the session and the account cookie, never the form):

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const openTrade = vi.fn();
const convert = vi.fn();
vi.mock("@/lib/user-action", () => ({
  runUserAction: async (fn: (user: { id: string }) => Promise<string>) => ({ ok: true, message: await fn({ id: "session-user" }) }),
}));
vi.mock("@/lib/mode-server", () => ({ getAccountMode: async () => "DEMO" }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "test" }) }));
vi.mock("@/lib/trades/open", () => ({ openTrade: (...args: unknown[]) => openTrade(...args) }));
vi.mock("@/lib/trades/swap", () => ({ convert: (...args: unknown[]) => convert(...args) }));
vi.mock("@/lib/trades/settle", () => ({ closeTradeByUser: vi.fn() }));
vi.mock("@/lib/trades/queries", () => ({ toggleWatch: vi.fn() }));

import { convertAction, openTradeAction } from "@/actions/trades";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
};

beforeEach(() => {
  openTrade.mockReset().mockResolvedValue({ trade: { reference: "TRD-ABCDEFGH", direction: "BUY", entryPrice: { toFixed: () => "50000" } }, replayed: false });
  convert.mockReset().mockResolvedValue({ swap: { toAmount: { toFixed: () => "0.002" } }, replayed: false });
});

describe("openTradeAction", () => {
  it("ignores a user id or mode in the form and passes the rest through", async () => {
    const result = await openTradeAction(form({
      userId: "someone-else", mode: "REAL", symbol: "btc", direction: "BUY", stake: " 100 ", leverage: "5", durationSeconds: "120",
      takeProfit: "51000", stopLoss: "49000", idempotencyKey: "k1",
    }));
    expect(result).toEqual({ ok: true, message: "Buy trade TRD-ABCDEFGH opened at 50000 USD." });
    expect(openTrade).toHaveBeenCalledWith({}, { name: "test" }, {
      userId: "session-user", mode: "DEMO", symbol: "btc", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
      takeProfit: undefined, stopLoss: undefined, idempotencyKey: "k1",
    });
  });

  it("sends the take-profit and stop-loss only when Use TP/SL is ticked", async () => {
    await openTradeAction(form({ symbol: "BTC", direction: "SELL", stake: "5", leverage: "1", durationSeconds: "600", useTargets: "on", takeProfit: "49000", stopLoss: " ", idempotencyKey: "k2" }));
    expect(openTrade.mock.calls[0][2]).toMatchObject({ takeProfit: "49000", stopLoss: undefined });
  });
});

describe("convertAction", () => {
  it("uses the session user and the active mode", async () => {
    await convertAction(form({ from: "USD", to: "BTC", amount: "100", mode: "REAL", idempotencyKey: "k3" }));
    expect(convert).toHaveBeenCalledWith({}, { name: "test" }, { userId: "session-user", mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "k3" });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/trades/cron-auth.test.ts src/app/api/cron/settle-trades/route.test.ts src/app/api/prices/route.test.ts src/actions/trades.test.ts`
Expected: FAIL, unresolved imports.

- [ ] **Step 3: Write the cron check, the routes and the schedule**

Create `src/lib/trades/cron-auth.ts`:

```ts
import { timingSafeEqual } from "node:crypto";

export const MIN_SECRET_LENGTH = 16;

/**
 * Vercel's cron sends `Authorization: Bearer <CRON_SECRET>`. Fails closed: no secret configured, or one shorter than 16
 * characters, refuses every caller. The comparison takes the same time whatever the header holds.
 */
export function isCronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

Create `src/app/api/cron/settle-trades/route.ts`:

```ts
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { isCronAuthorized } from "@/lib/trades/cron-auth";
import { settleDue } from "@/lib/trades/settle";

/** Called every minute by Vercel (vercel.json). Settles expired trades and touched take-profits and stop-losses. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const feed = getFeed();
  await refreshQuotes(prisma, feed);
  const result = await settleDue(prisma, feed, { limit: 100 });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
```

Create `src/app/api/prices/route.ts`:

```ts
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { getAccountMode } from "@/lib/mode-server";
import { getSessionUser } from "@/lib/session";
import { pricePayload } from "@/lib/trades/queries";
import { settleUserLazily } from "@/lib/trades/settle";

/** Polled by Markets and Trade every few seconds while visible. Also the moment a user's due trades are settled lazily. */
export async function GET() {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return Response.json({ error: "Sign in required" }, { status: 401 });
  const feed = getFeed();
  await refreshQuotes(prisma, feed);
  await settleUserLazily(prisma, feed, user.id);
  const payload = await pricePayload(prisma, user.id, await getAccountMode());
  return Response.json({ feed: feed.name, ...payload }, { headers: { "Cache-Control": "private, no-store" } });
}
```

Create `vercel.json` at the repository root:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "crons": [{ "path": "/api/cron/settle-trades", "schedule": "* * * * *" }]
}
```

In `src/lib/public-paths.ts`, change the list to (the cron route checks its own secret; without this the cookie gate in `src/proxy.ts` would redirect Vercel to `/login`):

```ts
const PUBLIC_PREFIXES = ["/login", "/register", "/reset-password", "/api/cron"];
```

In `src/lib/public-paths.test.ts`, add `"/api/cron/settle-trades"` to the first test's list, and `"/api/cronx"` and `"/api/prices"` to the second test's list.

Append to `.env.example`:

```
# Trading (sub-project 4).
# CRON_SECRET: 16 or more random characters. Vercel sends it to /api/cron/settle-trades; without it the route refuses everything.
CRON_SECRET=""
# PRICE_FEED: set to "stub" for offline development and e2e (deterministic prices). Ignored when NODE_ENV is production.
PRICE_FEED=""
```

- [ ] **Step 4: Write the server actions**

Create `src/actions/trades.ts`:

```ts
"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { getAccountMode } from "@/lib/mode-server";
import { DIRECTION_LABEL } from "@/lib/trades/labels";
import { openTrade } from "@/lib/trades/open";
import { toggleWatch } from "@/lib/trades/queries";
import { closeTradeByUser } from "@/lib/trades/settle";
import { convert } from "@/lib/trades/swap";
import { runUserAction } from "@/lib/user-action";

const optional = (fd: FormData, key: string) => text(fd, key).trim() || undefined;

/** The user comes from the session and the mode from the active account cookie; a `userId` or `mode` field is ignored. */
export async function openTradeAction(fd: FormData) {
  return runUserAction(async (user) => {
    const targets = text(fd, "useTargets") === "on";
    const { trade, replayed } = await openTrade(prisma, getFeed(), {
      userId: user.id,
      mode: await getAccountMode(),
      symbol: text(fd, "symbol"),
      direction: text(fd, "direction"),
      stake: text(fd, "stake").trim(),
      leverage: text(fd, "leverage").trim(),
      durationSeconds: text(fd, "durationSeconds").trim(),
      takeProfit: targets ? optional(fd, "takeProfit") : undefined,
      stopLoss: targets ? optional(fd, "stopLoss") : undefined,
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed
      ? `Trade ${trade.reference} was already opened.`
      : `${DIRECTION_LABEL[trade.direction]} trade ${trade.reference} opened at ${trade.entryPrice.toFixed()} USD.`;
  });
}

export async function closeTradeAction(fd: FormData) {
  return runUserAction(async (user) => {
    const trade = await closeTradeByUser(prisma, getFeed(), { userId: user.id, tradeId: text(fd, "tradeId") });
    return `Trade ${trade.reference} closed. Result: ${trade.pnl?.toFixed() ?? "0"} USD.`;
  });
}

export async function convertAction(fd: FormData) {
  return runUserAction(async (user) => {
    const to = text(fd, "to").trim().toUpperCase();
    const { swap, replayed } = await convert(prisma, getFeed(), {
      userId: user.id,
      mode: await getAccountMode(),
      from: text(fd, "from").trim().toUpperCase(),
      to,
      amount: text(fd, "amount").trim(),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This conversion was already made." : `Converted. You received ${swap.toAmount.toFixed()} ${to}.`;
  });
}

export async function toggleWatchAction(fd: FormData) {
  return runUserAction(async (user) => {
    const starred = await toggleWatch(prisma, { userId: user.id, symbol: text(fd, "symbol").trim().toUpperCase() });
    return starred ? "Added to your watchlist" : "Removed from your watchlist";
  });
}
```

Create `src/actions/admin/trades.ts`:

```ts
"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { closeTradeAtLivePrice, closeTradeWithResult } from "@/lib/trades/admin";

export async function closeTradeAtLiveAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeAtLivePrice(prisma, getFeed(), { actorId: admin.id, tradeId: text(fd, "tradeId") });
    return `Trade ${reference} closed at the live price`;
  });
}

/** The domain function refuses a REAL-account trade, so a crafted post cannot set a result there either. */
export async function closeTradeWithResultAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeWithResult(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), pnl: text(fd, "pnl"), reason: text(fd, "reason"),
    });
    return `Trade ${reference} closed with a simulated result`;
  });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test src/lib/trades/cron-auth.test.ts src/app/api/cron/settle-trades/route.test.ts src/app/api/prices/route.test.ts src/actions/trades.test.ts src/lib/public-paths.test.ts`
Expected: PASS (3 + 3 + 2 + 3 tests, and the public-paths tests).

Run: `pnpm typecheck && pnpm lint`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add src/actions/trades.ts src/actions/trades.test.ts src/actions/admin/trades.ts src/lib/trades/cron-auth.ts src/lib/trades/cron-auth.test.ts src/app/api/prices src/app/api/cron vercel.json src/lib/public-paths.ts src/lib/public-paths.test.ts .env.example
git commit -m "feat: trade, convert and watchlist actions, the price poll route, and a secret-protected settlement cron

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Shared client pieces (formatting, polling, countdown, chart, auto-refresh)

**Files:**
- Create: `src/lib/trades/format.ts` (browser-safe)
- Create: `src/components/markets/use-prices.ts`
- Create: `src/components/trade/countdown.tsx`, `src/components/trade/tradingview-chart.tsx`
- Create: `src/components/manage/auto-refresh.tsx`
- Test: `src/lib/trades/format.test.ts`

**Interfaces:**
- Consumes: `formatMoney` (`@/lib/money`, browser-safe); type `PricePayload` (Task 12, type-only import).
- Produces: `formatRemaining(ms: number): string`; `formatPrice(value: string | null): string`; `formatSignedUsd(value: string | null): string`; `formatPercent(value: string | null): string`; `pnlTone(value: string | null): string` (a Tailwind text class); hook `usePrices(intervalMs?: number): LivePrices | null` where `LivePrices = PricePayload & { feed: string }`; components `<Countdown until={Date} />`, `<TradingViewChart symbol="BINANCE:BTCUSDT" />`, `<AutoRefresh seconds={10} />`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/trades/format.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatPercent, formatPrice, formatRemaining, formatSignedUsd, pnlTone } from "@/lib/trades/format";

describe("formatRemaining", () => {
  it("shows minutes and seconds, hours, and days", () => {
    expect(formatRemaining(119_001)).toBe("02:00");
    expect(formatRemaining(61_000)).toBe("01:01");
    expect(formatRemaining(3_600_000)).toBe("1:00:00");
    expect(formatRemaining(86_400_000)).toBe("1d 00:00:00");
  });

  it("says the trade is settling once the time is up", () => {
    expect(formatRemaining(0)).toBe("Settling…");
    expect(formatRemaining(-5)).toBe("Settling…");
  });
});

describe("price and money formatting", () => {
  it("shows prices with sensible precision", () => {
    expect(formatPrice("50000")).toBe("$50,000.00");
    expect(formatPrice("1.0812")).toBe("$1.0812");
    expect(formatPrice("0.00000123")).toBe("$0.00000123");
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice("abc")).toBe("—");
  });

  it("signs a profit or loss", () => {
    expect(formatSignedUsd("5")).toBe("+$5.00");
    expect(formatSignedUsd("-10.5")).toBe("-$10.50");
    expect(formatSignedUsd("0.3333")).toBe("+$0.3333");
    expect(formatSignedUsd("0")).toBe("$0.00");
    expect(formatSignedUsd(null)).toBe("—");
  });

  it("signs a 24h change and picks a colour", () => {
    expect(formatPercent("1.25")).toBe("+1.25%");
    expect(formatPercent("-0.8")).toBe("-0.80%");
    expect(formatPercent(null)).toBe("—");
    expect(pnlTone("1")).toBe("text-emerald-400");
    expect(pnlTone("-1")).toBe("text-destructive");
    expect(pnlTone("0")).toBe("text-muted-foreground");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/trades/format.test.ts`
Expected: FAIL, unresolved import.

- [ ] **Step 3: Write the formatting helpers**

Create `src/lib/trades/format.ts`:

```ts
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
  return `${n > 0 ? "+" : "-"}${formatMoney(Math.abs(n))}`;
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test src/lib/trades/format.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Write the polling hook**

Create `src/components/markets/use-prices.ts`:

```ts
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
```

- [ ] **Step 6: Write the countdown, the chart and the auto-refresh**

Create `src/components/trade/countdown.tsx`:

```tsx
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
```

Create `src/components/trade/tradingview-chart.tsx`:

```tsx
"use client";

import { useEffect, useRef } from "react";

// TradingView's official embed script. The only third-party script in the app, and only rendered on /trade.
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
```

Create `src/components/manage/auto-refresh.tsx`:

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the server page every few seconds while the tab is visible (live P&L and time left in the admin queue). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
```

- [ ] **Step 7: Check and commit**

Run: `pnpm typecheck && pnpm lint`
Expected: clean. (These components are exercised by the e2e tests in Task 18; the repository has no component-test setup.)

```bash
git add src/lib/trades/format.ts src/lib/trades/format.test.ts src/components/markets/use-prices.ts src/components/trade/countdown.tsx src/components/trade/tradingview-chart.tsx src/components/manage/auto-refresh.tsx
git commit -m "feat: price polling hook, countdown, TradingView chart embed, admin auto-refresh and display formatting

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 15: The Markets page

**Files:**
- Create: `src/components/markets/markets-table.tsx` (client)
- Create: `src/components/pages/markets-view.tsx` (server, subject-aware)
- Modify: `src/app/(app)/markets/page.tsx` (replace ComingSoon)

**Interfaces:**
- Consumes: `listMarkets`, `MarketRow` (Task 12); `refreshQuotes` (Task 7); `getFeed` (Task 5); `toggleWatchAction` (Task 13); `usePrices` (Task 14); `formatPrice`, `formatPercent`, `pnlTone` (Task 14); `CATEGORY_LABEL`, `MARKET_TABS`, `STOCK_NOTE`, `FOREX_NOTE` (Task 2); `Subject` (`@/components/pages/notifications-view`).
- Produces: `<MarketsView subject={{ userId }} />`; `<MarketsTable rows={MarketRow[]} />` with test ids `markets-table`, `market-<SYMBOL>`, tabs as `role="tab"` named Crypto, Stock, Forex, Commodities, a search box labelled "Search markets", star buttons labelled `Star <SYMBOL>` with `aria-pressed`.

- [ ] **Step 1: Write the table**

Create `src/components/markets/markets-table.tsx`:

```tsx
"use client";

import { Search, Star } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toggleWatchAction } from "@/actions/trades";
import { usePrices } from "@/components/markets/use-prices";
import { Input } from "@/components/ui/input";
import type { InstrumentCategory } from "@/generated/prisma/enums";
import { formatPercent, formatPrice, pnlTone } from "@/lib/trades/format";
import { CATEGORY_LABEL, FOREX_NOTE, MARKET_TABS, STOCK_NOTE } from "@/lib/trades/labels";
import type { MarketRow } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

const th = "px-4 py-3 font-medium";

export function MarketsTable({ rows }: { rows: MarketRow[] }) {
  const live = usePrices();
  const [tab, setTab] = useState<InstrumentCategory>("CRYPTO");
  const [q, setQ] = useState("");
  const [stars, setStars] = useState(() => new Set(rows.filter((row) => row.starred).map((row) => row.symbol)));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function flip(set: Set<string>, symbol: string, on: boolean): Set<string> {
    const next = new Set(set);
    if (on) next.add(symbol);
    else next.delete(symbol);
    return next;
  }

  function toggle(symbol: string) {
    const was = stars.has(symbol);
    setStars((current) => flip(current, symbol, !was));
    setError(null);
    const fd = new FormData();
    fd.set("symbol", symbol);
    startTransition(async () => {
      const result = await toggleWatchAction(fd).catch(() => ({ ok: false as const, error: "Could not update your watchlist. Try again." }));
      if (!result.ok) {
        setStars((current) => flip(current, symbol, was));
        setError(result.error);
      }
    });
  }

  const needle = q.trim().toLowerCase();
  // Starred instruments first; otherwise the catalog order (Array.prototype.sort is stable).
  const shown = rows
    .filter((row) => row.category === tab && (!needle || row.symbol.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle)))
    .sort((a, b) => Number(stars.has(b.symbol)) - Number(stars.has(a.symbol)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Markets" className="flex gap-1 rounded-xl bg-secondary p-1">
          {MARKET_TABS.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={tab === category}
              onClick={() => setTab(category)}
              className={cn("rounded-lg px-4 py-2 text-sm font-medium", tab === category ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {CATEGORY_LABEL[category]}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search markets" aria-label="Search markets" className="h-11 w-56 bg-background pl-9" />
        </div>
      </div>
      {tab === "STOCK" && <p className="text-sm text-muted-foreground" data-testid="stock-note">{STOCK_NOTE}.</p>}
      {(tab === "FOREX" || tab === "COMMODITY") && <p className="text-sm text-muted-foreground">{FOREX_NOTE}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="markets-table">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className={th}>Name</th>
              <th className={`${th} text-right`}>Price (USD)</th>
              <th className={`${th} text-right`}>24h change</th>
              <th className={`${th} w-12`}><span className="sr-only">Watchlist</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const quote = row.category === "STOCK" ? undefined : live?.instruments[row.symbol];
              const price = quote?.price ?? row.price;
              const change = quote?.change24h ?? row.change24h;
              const stale = quote ? quote.stale : row.stale;
              const starred = stars.has(row.symbol);
              return (
                <tr key={row.symbol} className="border-t border-border" data-testid={`market-${row.symbol}`}>
                  <td className="px-4 py-3">
                    {row.tradable ? (
                      <Link href={`/trade?symbol=${encodeURIComponent(row.symbol)}`} className="font-medium hover:text-primary">{row.symbol}</Link>
                    ) : (
                      <span className="font-medium">{row.symbol}</span>
                    )}
                    <span className="ml-2 text-muted-foreground">{row.name}</span>
                    {row.category === "STOCK" && <p className="text-xs text-muted-foreground">{STOCK_NOTE}</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatPrice(price)}
                    {stale && price !== null && <span className="ml-2 text-xs text-amber-400" title="The live feed is not answering; this is the last good price">stale</span>}
                  </td>
                  <td className={cn("px-4 py-3 text-right tabular-nums", pnlTone(change))}>{formatPercent(change)}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      aria-label={`Star ${row.symbol}`}
                      aria-pressed={starred}
                      onClick={() => toggle(row.symbol)}
                      className="rounded-md p-1 text-muted-foreground hover:text-foreground"
                    >
                      <Star className={cn("size-4", starred && "fill-amber-400 text-amber-400")} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="px-4 py-10 text-sm text-muted-foreground">No markets match your search.</p>}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Write the view and the page**

Create `src/components/pages/markets-view.tsx`:

```tsx
import { MarketsTable } from "@/components/markets/markets-table";
import type { Subject } from "@/components/pages/notifications-view";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { listMarkets } from "@/lib/trades/queries";

/** Live markets with tabs, search and the subject's watchlist. Prices then refresh by polling. */
export async function MarketsView({ subject }: { subject: Subject }) {
  try {
    await refreshQuotes(prisma, getFeed());
  } catch (error) {
    console.error("[markets] price refresh failed", error);
  }
  const rows = await listMarkets(prisma, subject.userId);
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <div>
        <h1 className="text-xl font-semibold">Markets</h1>
        <p className="mt-1 text-sm text-muted-foreground">Live prices in USD (USDT pairs are shown as USD). Star an instrument to keep it at the top.</p>
      </div>
      <div className="rounded-2xl bg-background p-6">
        <MarketsTable rows={rows} />
      </div>
    </section>
  );
}
```

Replace the whole of `src/app/(app)/markets/page.tsx` with:

```tsx
import type { Metadata } from "next";
import { MarketsView } from "@/components/pages/markets-view";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Markets" };

export default async function Page() {
  const user = await requireUser();
  return <MarketsView subject={{ userId: user.id }} />;
}
```

- [ ] **Step 3: Check it by hand against the stub feed**

Run: `pnpm typecheck && pnpm lint`
Expected: clean.

Start the dev server with the stub (PowerShell: `$env:PRICE_FEED="stub"; pnpm dev`; Git Bash: `PRICE_FEED=stub pnpm dev`), sign in, open `http://localhost:3000/markets`.
Expected: Crypto tab lists BTC first at about $50,000 with a 24h change; prices change every few seconds; Stock tab shows AAPL with "Indicative price, trading not available" and no link; Forex shows EURUSD; Commodities shows XAU; the star toggles and survives a reload; clicking BTC opens `/trade?symbol=BTC` (still the placeholder until Task 16). `e2e/auth.spec.ts` and `e2e/shell.spec.ts` still only check the URL `/markets`.

- [ ] **Step 4: Commit**

```bash
git add src/components/markets/markets-table.tsx src/components/pages/markets-view.tsx "src/app/(app)/markets/page.tsx"
git commit -m "feat: Markets page with category tabs, search, live polled prices and a starred watchlist

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 16: The Trade page (chart, ticket, convert, my trades)

**Files:**
- Create: `src/components/trade/trade-ticket.tsx`, `src/components/trade/convert-form.tsx`, `src/components/trade/my-trades.tsx`, `src/components/trade/trade-workspace.tsx` (client)
- Create: `src/components/pages/trade-view.tsx` (server, subject-aware)
- Modify: `src/app/(app)/trade/page.tsx` (replace ComingSoon)

**Interfaces:**
- Consumes: `getTicketData`, `listMyTrades`, `listSwaps`, `TicketData`, `TradeRow`, `SwapRow`, `ConvertAsset`, `LiveQuote` (Task 12); `settleUserLazily` (Task 9); `refreshQuotes` (Task 7); `getFeed` (Task 5); `openTradeAction`, `closeTradeAction`, `convertAction` (Task 13); `usePrices`, `Countdown`, `TradingViewChart`, format helpers (Task 14); labels (Task 2); `ActionForm` (`@/components/manage/action-form`), `SelectField`, `TextField`, `Badge`, `Button`; `RestrictionBanner`; `getActiveRestrictions`.
- Produces: `<TradeView subject mode symbol? readOnly? />` (read-only renders only the history); `<MyTrades open closed swaps live readOnly? />`. Test ids: `demo-banner`, `trade-ticket`, `order-form`, `convert-form`, `usd-available`, `ticket-price`, `leverage-value`, `convert-estimate`, `tv-chart` (`data-symbol`), `my-trades`, `open-trades`, `closed-trades`, `swaps-table`, `trade-<REFERENCE>`, `pnl-<REFERENCE>` (with `data-pnl`), `countdown`, `swap-<id>`.

- [ ] **Step 1: Write My trades**

Create `src/components/trade/my-trades.tsx`:

```tsx
"use client";

import { useState } from "react";
import { closeTradeAction } from "@/actions/trades";
import { ActionForm } from "@/components/manage/action-form";
import { Countdown } from "@/components/trade/countdown";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import { formatPrice, formatSignedUsd, pnlTone } from "@/lib/trades/format";
import { CLOSE_REASON_LABEL, DIRECTION_LABEL, SHORT_DURATION, SIMULATED_LABEL, type DurationSeconds } from "@/lib/trades/labels";
import type { SwapRow, TradeRow } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Props = {
  open: TradeRow[];
  closed: TradeRow[];
  swaps: SwapRow[];
  /** Live P&L by trade id from the price poll; null in a read-only view or before the first poll. */
  live: Record<string, { pnl: string | null }> | null;
  readOnly?: boolean;
};

const th = "px-3 py-3 font-medium";
const td = "px-3 py-3";
const label = (row: TradeRow) => `${row.symbol} · ${row.leverage}x · ${SHORT_DURATION[row.durationSeconds as DurationSeconds] ?? `${row.durationSeconds}s`}`;
const directionTone = (row: TradeRow) => (row.direction === "BUY" ? "text-emerald-400" : "text-destructive");

export function MyTrades({ open, closed, swaps, live, readOnly = false }: Props) {
  const [tab, setTab] = useState<"all" | "swaps">("all");
  return (
    <div className="space-y-5" data-testid="my-trades">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">My trades</h2>
        <div role="tablist" aria-label="History" className="flex gap-1 rounded-xl bg-secondary p-1">
          {(["all", "swaps"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn("rounded-lg px-4 py-1.5 text-sm font-medium", tab === id ? "bg-background" : "text-muted-foreground")}>
              {id === "all" ? "All" : "Swaps"}
            </button>
          ))}
        </div>
      </div>

      {tab === "all" ? (
        <>
          <div>
            <h3 className="text-sm font-medium">Open ({open.length})</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="open-trades">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className={th}>Date</th><th className={th}>Trade</th><th className={th}>Direction</th>
                    <th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Entry price</th>
                    <th className={`${th} text-right`}>Profit</th><th className={th}>Time left</th><th className={th}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {open.map((row) => {
                    const pnl = live?.[row.id]?.pnl ?? row.livePnl;
                    return (
                      <tr key={row.id} className="border-t border-border" data-testid={`trade-${row.reference}`}>
                        <td className={`${td} text-muted-foreground`}>{formatDateTime(row.openedAt)}</td>
                        <td className={td}>{label(row)}</td>
                        <td className={cn(td, "font-medium", directionTone(row))}>{DIRECTION_LABEL[row.direction]}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatMoney(Number(row.stake))}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatPrice(row.entryPrice)}</td>
                        <td className={cn(td, "text-right tabular-nums", pnlTone(pnl))} data-testid={`pnl-${row.reference}`} data-pnl={pnl ?? ""}>{formatSignedUsd(pnl)}</td>
                        <td className={td}><Countdown until={row.expiresAt} /></td>
                        <td className={td}>
                          {readOnly ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <ActionForm action={closeTradeAction} submitLabel="Close now" variant="secondary" resetOnSuccess={false} className="w-32 space-y-1">
                              <input type="hidden" name="tradeId" value={row.id} />
                            </ActionForm>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {open.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground">No open trades.</p>}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-medium">Closed</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="closed-trades">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className={th}>Date</th><th className={th}>Trade</th><th className={th}>Direction</th>
                    <th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Entry price</th>
                    <th className={`${th} text-right`}>Exit price</th><th className={`${th} text-right`}>Profit</th><th className={th}>Closed</th>
                  </tr>
                </thead>
                <tbody>
                  {closed.map((row) => (
                    <tr key={row.id} className="border-t border-border" data-testid={`trade-${row.reference}`}>
                      <td className={`${td} text-muted-foreground`}>{row.closedAt ? formatDateTime(row.closedAt) : ""}</td>
                      <td className={td}>{label(row)}</td>
                      <td className={cn(td, "font-medium", directionTone(row))}>{DIRECTION_LABEL[row.direction]}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatMoney(Number(row.stake))}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatPrice(row.entryPrice)}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatPrice(row.exitPrice)}</td>
                      <td className={cn(td, "text-right tabular-nums", pnlTone(row.pnl))} data-testid={`pnl-${row.reference}`} data-pnl={row.pnl ?? ""}>
                        {formatSignedUsd(row.pnl)}
                        {row.simulated && <Badge variant="secondary" className="ml-2" title={SIMULATED_LABEL}>Simulated</Badge>}
                        {row.simulated && <p className="text-xs text-muted-foreground">{SIMULATED_LABEL}</p>}
                      </td>
                      <td className={`${td} text-muted-foreground`}>{row.closeReason ? CLOSE_REASON_LABEL[row.closeReason] : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {closed.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground">No closed trades yet.</p>}
            </div>
          </div>
        </>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="swaps-table">
            <thead className="text-xs text-muted-foreground">
              <tr><th className={th}>Date</th><th className={th}>From</th><th className={th}>To</th><th className={`${th} text-right`}>Rate</th></tr>
            </thead>
            <tbody>
              {swaps.map((row) => (
                <tr key={row.id} className="border-t border-border" data-testid={`swap-${row.id}`}>
                  <td className={`${td} text-muted-foreground`}>{formatDateTime(row.createdAt)}</td>
                  <td className={`${td} tabular-nums`}>-{row.fromAmount} {row.from}</td>
                  <td className={`${td} tabular-nums text-emerald-400`}>+{row.toAmount} {row.to}</td>
                  <td className={`${td} text-right text-muted-foreground`}>{row.from} {formatPrice(row.fromPriceUsd)} · {row.to} {formatPrice(row.toPriceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {swaps.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground">No conversions yet.</p>}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write the Convert form**

Create `src/components/trade/convert-form.tsx`:

```tsx
"use client";

import { ArrowDownUp } from "lucide-react";
import { useState } from "react";
import { convertAction } from "@/actions/trades";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import type { ConvertAsset, LiveQuote } from "@/lib/trades/queries";

const AMOUNT = /^\d+(\.\d+)?$/;

/** The estimate is a display hint from polled prices; the server converts at its own fresh prices and rounds down. */
export function ConvertForm({ assets, live, disabled }: { assets: ConvertAsset[]; live: Record<string, LiveQuote> | null; disabled: boolean }) {
  const [from, setFrom] = useState(() => assets.find((a) => a.symbol === "USD")?.symbol ?? assets[0]?.symbol ?? "");
  const [to, setTo] = useState(() => assets.find((a) => a.symbol === "BTC")?.symbol ?? assets.find((a) => a.symbol !== from)?.symbol ?? "");
  const [amount, setAmount] = useState("");

  const priceOf = (asset: ConvertAsset | undefined): number => {
    if (!asset) return 0;
    const raw = asset.quoteSymbol ? (live?.[asset.quoteSymbol]?.price ?? asset.priceUsd) : asset.priceUsd;
    return raw ? Number(raw) : 0;
  };
  const fromAsset = assets.find((a) => a.symbol === from);
  const toAsset = assets.find((a) => a.symbol === to);
  const units = AMOUNT.test(amount.trim()) ? Number(amount) : 0;
  const fromPrice = priceOf(fromAsset);
  const toPrice = priceOf(toAsset);
  const estimate = units > 0 && fromPrice > 0 && toPrice > 0 ? (units * fromPrice) / toPrice : 0;

  if (assets.length < 2) return <p className="text-sm text-muted-foreground">Nothing can be converted right now.</p>;
  return (
    <ActionForm action={convertAction} submitLabel="Convert" resetOnSuccess={false} disabled={disabled || units <= 0 || from === to} testId="convert-form" onSuccess={() => setAmount("")}>
      <SelectField label="From" name="from" value={from} onChange={(event) => setFrom(event.target.value)}>
        {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol} · {a.name}</option>)}
      </SelectField>
      <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <p className="text-xs text-muted-foreground">Available: {fromAsset?.available ?? "0"} {from}</p>
      <div className="flex justify-center">
        <Button type="button" variant="secondary" size="icon" aria-label="Swap direction" onClick={() => { setFrom(to); setTo(from); setAmount(""); }}>
          <ArrowDownUp />
        </Button>
      </div>
      <SelectField label="To" name="to" value={to} onChange={(event) => setTo(event.target.value)}>
        {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol} · {a.name}</option>)}
      </SelectField>
      <p className="rounded-lg bg-secondary/40 p-3 text-sm">
        You receive about <span className="tabular-nums" data-testid="convert-estimate">{estimate.toFixed(Math.min(toAsset?.scale ?? 8, 8))}</span> {to}
      </p>
      {from === to && <p className="text-xs text-destructive">Choose two different assets.</p>}
    </ActionForm>
  );
}
```

- [ ] **Step 3: Write the ticket**

Create `src/components/trade/trade-ticket.tsx`:

```tsx
"use client";

import { useState } from "react";
import { openTradeAction } from "@/actions/trades";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { ConvertForm } from "@/components/trade/convert-form";
import type { InstrumentCategory } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/money";
import { formatPrice } from "@/lib/trades/format";
import { CATEGORY_LABEL, DURATIONS, DURATION_LABEL, LEVERAGE, TICKET_CATEGORIES, type DurationSeconds } from "@/lib/trades/labels";
import type { LiveQuote, TicketData } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Side = "BUY" | "SELL" | "CONVERT";
type Props = { ticket: TicketData; symbol: string | null; onSymbol: (symbol: string) => void; live: Record<string, LiveQuote> | null; lockedReason: string | null };

const AMOUNT = /^\d+(\.\d+)?$/;
const TABS: { id: Side; label: string }[] = [{ id: "BUY", label: "Buy" }, { id: "SELL", label: "Sell" }, { id: "CONVERT", label: "Convert" }];

export function TradeTicket({ ticket, symbol, onSymbol, live, lockedReason }: Props) {
  const [side, setSide] = useState<Side>("BUY");
  return (
    <div className="space-y-5" data-testid="trade-ticket">
      <div role="tablist" aria-label="Order" className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1">
        {TABS.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={side === tab.id} onClick={() => setSide(tab.id)}
            className={cn("rounded-lg py-2 text-sm font-medium",
              side === tab.id ? (tab.id === "SELL" ? "bg-destructive/20 text-destructive" : "bg-primary text-primary-foreground") : "text-muted-foreground")}>
            {tab.label}
          </button>
        ))}
      </div>
      {lockedReason && <p role="status" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{lockedReason}</p>}
      {side === "CONVERT" ? (
        <ConvertForm assets={ticket.convertAssets} live={live} disabled={lockedReason !== null} />
      ) : (
        <OrderForm key={side} direction={side} ticket={ticket} symbol={symbol} onSymbol={onSymbol} live={live} disabled={lockedReason !== null} />
      )}
    </div>
  );
}

type OrderProps = { direction: "BUY" | "SELL"; ticket: TicketData; symbol: string | null; onSymbol: (symbol: string) => void; live: Record<string, LiveQuote> | null; disabled: boolean };

function OrderForm({ direction, ticket, symbol, onSymbol, live, disabled }: OrderProps) {
  const current = ticket.instruments.find((i) => i.symbol === symbol) ?? ticket.instruments[0];
  const [stake, setStake] = useState("");
  const [leverage, setLeverage] = useState<number>(LEVERAGE.default);
  const [useTargets, setUseTargets] = useState(false);
  const [duration, setDuration] = useState<DurationSeconds>(DURATIONS[0]);

  if (!current) return <p className="text-sm text-muted-foreground">No instrument can be traded right now.</p>;
  const quote = live?.[current.symbol];
  const price = quote?.price ?? current.price;
  const stale = quote ? quote.stale : current.stale;
  const stakeNumber = AMOUNT.test(stake.trim()) ? Number(stake) : 0;
  const priceNumber = price ? Number(price) : 0;
  const units = stakeNumber > 0 && priceNumber > 0 ? (stakeNumber * leverage) / priceNumber : 0;
  const word = direction === "BUY" ? "Buy" : "Sell";
  const categories = TICKET_CATEGORIES.filter((c) => ticket.instruments.some((i) => i.category === c));
  const choices = ticket.instruments.filter((i) => i.category === current.category);

  function chooseCategory(next: InstrumentCategory) {
    const first = ticket.instruments.find((i) => i.category === next);
    if (first) onSymbol(first.symbol);
  }

  return (
    <ActionForm
      action={openTradeAction}
      submitLabel={`${word} ${current.symbol}`}
      variant={direction === "SELL" ? "destructive" : "default"}
      resetOnSuccess={false}
      disabled={disabled || stale || stakeNumber <= 0}
      testId="order-form"
      confirm={{ message: "Open a {directionLabel} trade on {symbol} of {stakeLabel} at {leverage}x, about {units} units. The most you can lose is {stakeLabel}." }}
      onSuccess={() => setStake("")}
    >
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="directionLabel" value={word} />
      <input type="hidden" name="stakeLabel" value={formatMoney(stakeNumber)} />
      <input type="hidden" name="units" value={units > 0 ? units.toPrecision(6) : "0"} />
      <SelectField label="Trade type" value={current.category} onChange={(event) => chooseCategory(event.target.value as InstrumentCategory)}>
        {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
      </SelectField>
      <SelectField label="Instrument" name="symbol" value={current.symbol} onChange={(event) => onSymbol(event.target.value)}>
        {choices.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol} · {i.name}</option>)}
      </SelectField>
      <TextField label="Amount (USD)" name="stake" inputMode="decimal" autoComplete="off" value={stake} onChange={(event) => setStake(event.target.value)} />
      <p className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>Available: <span data-testid="usd-available">{formatMoney(Number(ticket.usdAvailable))}</span></span>
        <span>Price: <span data-testid="ticket-price">{formatPrice(price)}</span>{stale && " (waiting for a fresh price)"}</span>
      </p>
      <div className="space-y-1.5">
        <div className="flex justify-between text-sm">
          <label htmlFor="leverage">Leverage</label>
          <span data-testid="leverage-value" className="tabular-nums">{leverage}x</span>
        </div>
        <input id="leverage" name="leverage" type="range" min={LEVERAGE.min} max={LEVERAGE.max} step={1} value={leverage}
          onChange={(event) => setLeverage(Number(event.target.value))} className="w-full accent-primary" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="useTargets" checked={useTargets} onChange={(event) => setUseTargets(event.target.checked)} />
        Use TP/SL
      </label>
      {useTargets && (
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Take profit" name="takeProfit" inputMode="decimal" autoComplete="off" />
          <TextField label="Stop loss" name="stopLoss" inputMode="decimal" autoComplete="off" />
        </div>
      )}
      <SelectField label="Duration" name="durationSeconds" value={String(duration)} onChange={(event) => setDuration(Number(event.target.value) as DurationSeconds)}>
        {DURATIONS.map((d) => <option key={d} value={d}>{DURATION_LABEL[d]}</option>)}
      </SelectField>
      {units > 0 && (
        <p className="text-xs text-muted-foreground">About {units.toPrecision(6)} {current.symbol} of exposure. The most you can lose is {formatMoney(stakeNumber)}.</p>
      )}
    </ActionForm>
  );
}
```

- [ ] **Step 4: Write the workspace, the view and the page**

Create `src/components/trade/trade-workspace.tsx`:

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePrices } from "@/components/markets/use-prices";
import { MyTrades } from "@/components/trade/my-trades";
import { TradeTicket } from "@/components/trade/trade-ticket";
import { TradingViewChart } from "@/components/trade/tradingview-chart";
import type { SwapRow, TicketData, TradeRow } from "@/lib/trades/queries";

type Props = { ticket: TicketData; initialSymbol: string | null; open: TradeRow[]; closed: TradeRow[]; swaps: SwapRow[]; lockedReason: string | null };

export function TradeWorkspace({ ticket, initialSymbol, open, closed, swaps, lockedReason }: Props) {
  const live = usePrices();
  const router = useRouter();
  const [symbol, setSymbol] = useState(initialSymbol);
  const instrument = ticket.instruments.find((i) => i.symbol === symbol) ?? null;

  // When the server has settled a trade (expiry, take-profit, stop-loss, an admin), the poll's open list changes: reload the lists.
  const shownIds = open.map((trade) => trade.id).join(",");
  const liveIds = live ? live.openIds.join(",") : null;
  useEffect(() => {
    if (liveIds !== null && liveIds !== shownIds) router.refresh();
  }, [liveIds, shownIds, router]);

  function choose(next: string) {
    setSymbol(next);
    window.history.replaceState(null, "", `/trade?symbol=${encodeURIComponent(next)}`);
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="rounded-2xl bg-background p-3">
          {instrument ? <TradingViewChart symbol={`BINANCE:${instrument.feedSymbol}`} /> : <p className="p-6 text-sm text-muted-foreground">No instrument can be traded right now.</p>}
        </div>
        <div className="rounded-2xl bg-background p-5">
          <TradeTicket ticket={ticket} symbol={symbol} onSymbol={choose} live={live?.instruments ?? null} lockedReason={lockedReason} />
        </div>
      </div>
      <div className="rounded-2xl bg-background p-5">
        <MyTrades open={open} closed={closed} swaps={swaps} live={live?.trades ?? null} />
      </div>
    </div>
  );
}
```

Create `src/components/pages/trade-view.tsx`:

```tsx
import type { Subject } from "@/components/pages/notifications-view";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { MyTrades } from "@/components/trade/my-trades";
import { TradeWorkspace } from "@/components/trade/trade-workspace";
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import type { AccountMode } from "@/lib/mode";
import { DEMO_BANNER } from "@/lib/trades/labels";
import { getTicketData, listMyTrades, listSwaps } from "@/lib/trades/queries";
import { settleUserLazily } from "@/lib/trades/settle";

type Props = { subject: Subject; mode: AccountMode; symbol?: string; readOnly?: boolean };

/**
 * The trade page for the subject. Read-only (an admin viewing a user) shows the history only: no chart, no ticket, no
 * Close now, and no settlement side effects.
 */
export async function TradeView({ subject, mode, symbol, readOnly = false }: Props) {
  if (readOnly) {
    const [trades, swaps] = await Promise.all([listMyTrades(prisma, subject.userId, mode), listSwaps(prisma, subject.userId, mode)]);
    return (
      <section className="space-y-6" data-subject={subject.userId}>
        <h1 className="text-xl font-semibold">Trades ({mode === "DEMO" ? "demo" : "real"} account)</h1>
        <div className="rounded-2xl bg-background p-5">
          <MyTrades open={trades.open} closed={trades.closed} swaps={swaps} live={null} readOnly />
        </div>
      </section>
    );
  }

  const feed = getFeed();
  await settleUserLazily(prisma, feed, subject.userId);
  try {
    await refreshQuotes(prisma, feed);
  } catch (error) {
    console.error("[trade] price refresh failed", error);
  }
  const [ticket, trades, swaps, restrictions] = await Promise.all([
    getTicketData(prisma, subject.userId, mode),
    listMyTrades(prisma, subject.userId, mode),
    listSwaps(prisma, subject.userId, mode),
    getActiveRestrictions(prisma, subject.userId),
  ]);
  const lock = restrictions.find((r) => r.kind === "TRADING_LOCKED");
  const wanted = symbol?.trim().toUpperCase();
  const selected = ticket.instruments.find((i) => i.symbol === wanted) ?? ticket.instruments[0] ?? null;
  const unavailable = wanted && !ticket.instruments.some((i) => i.symbol === wanted) ? `${wanted} is not available to trade.` : null;

  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <h1 className="sr-only">Trade</h1>
      <RestrictionBanner userId={subject.userId} kind="TRADING_LOCKED" />
      {mode === "DEMO" && (
        <p role="status" data-testid="demo-banner" className="rounded-xl border border-primary/40 bg-primary/10 p-3 text-sm">{DEMO_BANNER}</p>
      )}
      {unavailable && <p role="status" className="text-sm text-muted-foreground">{unavailable}</p>}
      <TradeWorkspace
        ticket={ticket}
        initialSymbol={selected?.symbol ?? null}
        open={trades.open}
        closed={trades.closed}
        swaps={swaps}
        lockedReason={lock ? `Trading is locked: ${lock.reason}` : null}
      />
    </section>
  );
}
```

Replace the whole of `src/app/(app)/trade/page.tsx` with:

```tsx
import type { Metadata } from "next";
import { TradeView } from "@/components/pages/trade-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Trade" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { symbol } = await searchParams;
  return <TradeView subject={{ userId: user.id }} mode={await getAccountMode()} symbol={symbol} />;
}
```

- [ ] **Step 5: Check it by hand against the stub feed**

Run: `pnpm typecheck && pnpm lint`
Expected: clean. If the build-time check later reports a server module in a client bundle, the culprit is a client component importing something other than `labels.ts`, `format.ts`, `@/lib/money`, `@/lib/admin/format`, `@/lib/utils` or a type-only import.

With the dev server running with `PRICE_FEED=stub`, fund your demo account (`pnpm ledger:credit --email <you> --mode DEMO --asset USD --amount 1000 --reason "manual test"`) and open `/trade?symbol=BTC`.
Expected: the demo banner; the TradingView chart for `BINANCE:BTCUSDT` (needs internet in the browser); the ticket shows the available $1,000.00 and a price near $50,000; the leverage slider starts at 5x; Buy asks for confirmation with the maximum loss, then the trade appears under Open with a countdown and a changing profit; Close now moves it to Closed; Convert USD to BTC shows an estimate and then appears under Swaps; `/trade?symbol=AAPL` says "AAPL is not available to trade." and shows BTC.

- [ ] **Step 6: Commit**

```bash
git add src/components/trade src/components/pages/trade-view.tsx "src/app/(app)/trade/page.tsx"
git commit -m "feat: Trade page with the TradingView chart, Buy and Sell ticket, Convert, and My trades with live P&L

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 17: Admin trades page, Manage tab badge, view-as trades and navigation

**Files:**
- Create: `src/components/manage/trade-queue.tsx`
- Create: `src/app/(app)/manage/trades/page.tsx`
- Create: `src/app/view/[userId]/trades/page.tsx`
- Modify: `src/components/manage/manage-tabs.tsx`, `src/app/(app)/manage/layout.tsx`, `src/components/shell/view-shell.tsx`, `src/lib/admin/page-guards.test.ts`

**Interfaces:**
- Consumes: `listTradeQueue`, `openTradeCount`, `refreshForQueue`, `QueueTrade` (Task 11); `settleDue` (Task 9); `getFeed` (Task 5); `closeTradeAtLiveAction`, `closeTradeWithResultAction` (Task 13); `AutoRefresh`, `Countdown` (Task 14); `TradeView` (Task 16); `ActionDialog`, `TextField`, `TextareaField`; `loadViewSubject`; `oneOf`.
- Produces: `/manage/trades` (test ids `trades-open`, `trades-closed`, `trade-row-<id>`, `no-result`); `PendingCounts = { deposits: number; withdrawals: number; openTrades: number }` with tab test id `count-trades`; `/view/[userId]/trades?mode=REAL|DEMO`.

- [ ] **Step 1: Make the page-guard test expect the two new pages**

In `src/lib/admin/page-guards.test.ts` change `expect(files.length).toBeGreaterThanOrEqual(10);` to `expect(files.length).toBeGreaterThanOrEqual(20);`.

Run: `pnpm test src/lib/admin/page-guards.test.ts`
Expected: FAIL, "expected 18 to be greater than or equal to 20".

- [ ] **Step 2: Write the queue component**

Create `src/components/manage/trade-queue.tsx`:

```tsx
import Link from "next/link";
import { closeTradeAtLiveAction, closeTradeWithResultAction } from "@/actions/admin/trades";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { Countdown } from "@/components/trade/countdown";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import type { QueueTrade } from "@/lib/trades/admin";
import { formatPrice, formatSignedUsd, pnlTone } from "@/lib/trades/format";
import { CLOSE_REASON_LABEL, DIRECTION_LABEL, RESULT_DEMO_ONLY, SHORT_DURATION, type DurationSeconds } from "@/lib/trades/labels";
import { cn } from "@/lib/utils";

function Actions({ row }: { row: QueueTrade }) {
  const id = <input type="hidden" name="tradeId" value={row.id} />;
  return (
    <div className="flex w-48 flex-col gap-2">
      <ActionDialog
        trigger="Close at live price"
        title="Close at live price"
        description={`Closes ${row.reference} at the current market price. The user is credited the stake plus the result and is notified.`}
        action={closeTradeAtLiveAction}
        submitLabel="Close trade"
        resetOnSuccess={false}
      >
        {id}
      </ActionDialog>
      {row.mode === "DEMO" ? (
        <ActionDialog
          trigger="Close with result"
          triggerVariant="outline"
          title="Close with a simulated result"
          description={`Demo account only. Enter the profit, or a loss as a negative amount (at most the stake of ${row.stake} USD). The user sees "Simulated result set by admin".`}
          action={closeTradeWithResultAction}
          submitLabel="Close with result"
          resetOnSuccess={false}
        >
          {id}
          <TextField label="Result (USD)" name="pnl" inputMode="decimal" autoComplete="off" required />
          <TextareaField label="Reason" name="reason" required maxLength={500} />
        </ActionDialog>
      ) : (
        <p className="text-xs text-muted-foreground" data-testid="no-result">{RESULT_DEMO_ONLY}</p>
      )}
    </div>
  );
}

function Row({ row }: { row: QueueTrade }) {
  const open = row.status === "OPEN";
  return (
    <li data-testid={`trade-row-${row.id}`} className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            {row.reference} <Badge variant={row.mode === "REAL" ? "default" : "secondary"} className="ml-1">{row.mode === "REAL" ? "Real" : "Demo"}</Badge>
          </p>
          <p className="text-sm">
            <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
            <span className="text-muted-foreground">{row.userEmail}</span>
          </p>
          <p className="text-sm tabular-nums">
            <span className={row.direction === "BUY" ? "text-emerald-400" : "text-destructive"}>{DIRECTION_LABEL[row.direction]}</span>{" "}
            {row.symbol} · {formatMoney(Number(row.stake))} at {row.leverage}x · {SHORT_DURATION[row.durationSeconds as DurationSeconds] ?? `${row.durationSeconds}s`} · entry {formatPrice(row.entryPrice)}
          </p>
          {open ? (
            <p className="text-sm">
              Live P&amp;L <span className={cn("tabular-nums", pnlTone(row.livePnl))}>{formatSignedUsd(row.livePnl)}</span> · time left <Countdown until={row.expiresAt} />
            </p>
          ) : (
            <p className="text-sm">
              {row.closeReason ? CLOSE_REASON_LABEL[row.closeReason] : ""} · exit {formatPrice(row.exitPrice)} ·{" "}
              <span className={cn("tabular-nums", pnlTone(row.pnl))}>{formatSignedUsd(row.pnl)}</span>
              {row.simulated && <Badge variant="secondary" className="ml-2">Simulated</Badge>}
            </p>
          )}
          <p className="text-xs text-muted-foreground">Opened {formatDateTime(row.openedAt)}{row.closedAt ? ` · closed ${formatDateTime(row.closedAt)}` : ""}</p>
        </div>
        {open && <Actions row={row} />}
      </div>
    </li>
  );
}

export function TradeQueue({ open, closed }: { open: QueueTrade[]; closed: QueueTrade[] }) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-medium">Open trades ({open.length})</h2>
        <ul className="mt-3 space-y-3" data-testid="trades-open">
          {open.map((row) => <Row key={row.id} row={row} />)}
          {open.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">No open trades.</li>}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Recently closed</h2>
        <ul className="mt-3 space-y-3" data-testid="trades-closed">
          {closed.map((row) => <Row key={row.id} row={row} />)}
          {closed.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">No closed trades yet.</li>}
        </ul>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Write the admin page and the view-as page**

Create `src/app/(app)/manage/trades/page.tsx`:

```tsx
import type { Metadata } from "next";
import { AutoRefresh } from "@/components/manage/auto-refresh";
import { TradeQueue } from "@/components/manage/trade-queue";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { requireAdmin } from "@/lib/session";
import { listTradeQueue, refreshForQueue } from "@/lib/trades/admin";
import { settleDue } from "@/lib/trades/settle";

export const metadata: Metadata = { title: "Trades" };

export default async function TradesPage() {
  const admin = await requireAdmin();
  const feed = getFeed();
  await refreshForQueue(prisma, feed);
  try {
    await settleDue(prisma, feed, { limit: 50 });
  } catch (error) {
    console.error("[manage] settlement before listing failed", error);
  }
  const { open, closed } = await listTradeQueue(prisma, admin.id);
  return (
    <section className="space-y-6">
      <AutoRefresh seconds={10} />
      <div>
        <h1 className="text-xl font-semibold">Trades</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every user&apos;s trades, open first. Close any trade at the live price. On demo accounts only, you may close a trade with a result you enter; the user sees it marked as simulated.
        </p>
      </div>
      <TradeQueue open={open} closed={closed} />
    </section>
  );
}
```

Create `src/app/view/[userId]/trades/page.tsx`:

```tsx
import Link from "next/link";
import { loadViewSubject } from "@/app/view/[userId]/load";
import { TradeView } from "@/components/pages/trade-view";
import { oneOf } from "@/lib/admin/form";
import { cn } from "@/lib/utils";

export default async function ViewTrades({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  return (
    <div className="space-y-4">
      <nav aria-label="Account" className="flex gap-2">
        {(["REAL", "DEMO"] as const).map((m) => (
          <Link key={m} href={`/view/${subject.id}/trades?mode=${m}`} aria-current={m === mode ? "page" : undefined}
            className={cn("rounded-lg px-3 py-2 text-sm", m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground")}>
            {m === "REAL" ? "Real" : "Demo"}
          </Link>
        ))}
      </nav>
      <TradeView subject={{ userId: subject.id }} mode={mode} readOnly />
    </div>
  );
}
```

- [ ] **Step 4: Add the tab, its badge and the view-as link**

In `src/components/manage/manage-tabs.tsx`, change the type to `export type PendingCounts = { deposits: number; withdrawals: number; openTrades: number };` and add after the Withdrawals tab:

```tsx
    { label: "Trades", href: "/manage/trades", count: counts.openTrades, id: "trades" },
```

Replace `src/app/(app)/manage/layout.tsx` with:

```tsx
import { ManageTabs } from "@/components/manage/manage-tabs";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { openTradeCount } from "@/lib/trades/admin";
import { pendingCounts } from "@/lib/transfers/queue";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  // A failed count must never take the console down: show no badge instead.
  const [counts, openTrades] = await Promise.all([
    pendingCounts(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count pending transfers", error);
      return { deposits: 0, withdrawals: 0 };
    }),
    openTradeCount(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count open trades", error);
      return 0;
    }),
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ManageTabs counts={{ ...counts, openTrades }} />
      {children}
    </div>
  );
}
```

In `src/components/shell/view-shell.tsx`, after the line `<Link className={link} href={\`/view/${userId}/assets\`}>Assets</Link>` add:

```tsx
            <Link className={link} href={`/view/${userId}/trades`}>Trades</Link>
```

The user sidebar already lists Markets and Trade under the Trade group (`src/config/nav.ts`), and the dashboard's Move money menu already links to `/trade`; nothing changes there.

- [ ] **Step 5: Run the checks**

Run: `pnpm test src/lib/admin/page-guards.test.ts`
Expected: PASS (20 pages, each with `requireAdmin` or `loadViewSubject`).

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: clean; all unit tests pass.

By hand (dev server with `PRICE_FEED=stub`): as the admin open `/manage/trades`. Expected: a Trades tab with the open-trade count; open trades with user, instrument, direction, stake, leverage, entry, live P&L and time left; "Close with result" only on Demo rows and "Results can only be set on demo accounts" on Real rows. `/view/<userId>/trades` shows the history with no Close now buttons.

- [ ] **Step 6: Commit**

```bash
git add src/components/manage/trade-queue.tsx "src/app/(app)/manage/trades/page.tsx" "src/app/view/[userId]/trades/page.tsx" src/components/manage/manage-tabs.tsx "src/app/(app)/manage/layout.tsx" src/components/shell/view-shell.tsx src/lib/admin/page-guards.test.ts
git commit -m "feat: admin Trades queue with live close and demo-only result, open-trade badge, and read-only trades in view-as

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---
### Task 18: End-to-end tests with the stub feed, and docs

**Files:**
- Create: `e2e/trade.spec.ts`
- Modify: `playwright.config.ts`, `README.md`

**Interfaces:**
- Consumes: everything above through the browser; `e2e/helpers.ts` (`ADMIN`, `login`, `register`); `pnpm ledger:credit` (supports `--mode DEMO`).
- Produces: e2e coverage of the spec's list; docs.

- [ ] **Step 1: Start the e2e dev server with the stub feed**

In `playwright.config.ts`, add `env` to `webServer` (Playwright merges it over `process.env` when it starts the server):

```ts
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    timeout: 180_000,
    // Deterministic prices: no e2e test touches the network. A server you started yourself must have PRICE_FEED=stub too.
    env: { PRICE_FEED: "stub" },
  },
```

- [ ] **Step 2: Write the e2e tests**

Create `e2e/trade.spec.ts`:

```ts
import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, login, register } from "./helpers";

// Several tests drive two signed-in browsers through slow dev-server pages and server actions.
test.describe.configure({ timeout: 180_000 });

/** The chart is a third-party script: block it so the tests stay offline. */
async function offline(page: Page) {
  await page.context().route("https://s3.tradingview.com/**", (route) => route.abort());
}

/** A server started without PRICE_FEED=stub would read live Binance prices: fail loudly instead. */
async function expectStubFeed(page: Page) {
  const response = await page.request.get("/api/prices");
  expect(response.status()).toBe(200);
  expect((await response.json()).feed, "Start the dev server with PRICE_FEED=stub (pnpm e2e starts one so when none is running)").toBe("stub");
}

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

function fund(email: string, mode: "DEMO" | "REAL", asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode ${mode} --asset ${asset} --amount ${amount} --reason "e2e funding"`, { stdio: "pipe" });
}

async function useMode(page: Page, mode: "DEMO" | "REAL") {
  await page.getByTestId("account-switcher").click();
  await page.getByTestId(`mode-${mode}`).click();
  await expect(page.getByTestId("active-mode")).toHaveText(mode);
}

/** Opens a BTC trade from the ticket, through the confirmation, and returns its reference. */
async function placeTrade(page: Page, amount: string, direction: "Buy" | "Sell" = "Buy"): Promise<string> {
  await page.goto("/trade?symbol=BTC");
  await page.getByTestId("trade-ticket").getByRole("tab", { name: direction }).click();
  const form = page.getByTestId("order-form");
  await expect(form.getByTestId("ticket-price")).not.toHaveText("—");
  await form.getByLabel("Amount (USD)").fill(amount);
  await form.getByRole("button", { name: `${direction} BTC` }).click();
  await expect(form.locator("p[role='alert']")).toContainText(`The most you can lose is $${Number(amount).toFixed(2)}`);
  await form.getByRole("button", { name: "Confirm" }).click();
  const status = form.locator("p[role='status']");
  await expect(status).toContainText(`${direction} trade TRD-`);
  const reference = ((await status.textContent()) ?? "").match(/TRD-[A-Z0-9]{8}/)?.[0];
  if (!reference) throw new Error("No trade reference in the confirmation");
  return reference;
}

/** Exact decimal addition for the balance check (4 decimal places, like USD in the ledger). */
const units = (value: string) => {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const n = BigInt(whole) * 10_000n + BigInt((fraction + "0000").slice(0, 4));
  return negative ? -n : n;
};
const plain = (n: bigint) => {
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const fraction = (abs % 10_000n).toString().padStart(4, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${abs / 10_000n}${fraction ? `.${fraction}` : ""}`;
};

test("Markets: tabs, search, a star that stays, live prices and the link to Trade", async ({ page }) => {
  await register(page);
  await expectStubFeed(page);
  await page.goto("/markets");
  await expect(page.getByRole("tab", { name: "Crypto" })).toHaveAttribute("aria-selected", "true");
  const btc = page.getByTestId("market-BTC");
  await expect(btc).toContainText("$");
  // Prices refresh by polling: the stub price moves every second.
  const first = await btc.locator("td").nth(1).textContent();
  await expect.poll(async () => btc.locator("td").nth(1).textContent(), { timeout: 15_000 }).not.toBe(first);

  await page.getByRole("tab", { name: "Stock" }).click();
  await expect(page.getByTestId("market-AAPL")).toContainText("Indicative price, trading not available");
  await expect(page.getByTestId("market-AAPL").getByRole("link")).toHaveCount(0);
  // EURUSD and XAU are in the recorded instrument list (Task 6); if the verification removed EURUSD, use another listed major.
  await page.getByRole("tab", { name: "Forex" }).click();
  await expect(page.getByTestId("market-EURUSD")).toBeVisible();
  await page.getByRole("tab", { name: "Commodities" }).click();
  await expect(page.getByTestId("market-XAU")).toBeVisible();

  await page.getByRole("tab", { name: "Crypto" }).click();
  await page.getByLabel("Search markets").fill("ethereum");
  await expect(page.getByTestId("market-ETH")).toBeVisible();
  await expect(page.getByTestId("market-BTC")).toHaveCount(0);
  await page.getByLabel("Search markets").fill("");

  await page.getByRole("button", { name: "Star ETH" }).click();
  await expect(page.getByRole("button", { name: "Star ETH" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("markets-table").locator("tbody tr").first()).toHaveAttribute("data-testid", "market-ETH");
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("button", { name: "Star ETH" })).toHaveAttribute("aria-pressed", "true", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });

  await page.getByTestId("market-BTC").getByRole("link", { name: "BTC" }).click();
  await expect(page).toHaveURL(/\/trade\?symbol=BTC$/);
});

test("a trade locks its stake, shows under Open, and Close now pays the result into the balance", async ({ page }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "1000");

  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("demo-banner")).toHaveText("Demo account: results are simulated");
  await expect(page.getByTestId("tv-chart")).toHaveAttribute("data-symbol", "BINANCE:BTCUSDT");
  await expect(page.getByTestId("usd-available")).toHaveText("$1,000.00");
  await expect(page.getByTestId("leverage-value")).toHaveText("5x");

  const reference = await placeTrade(page, "100");
  const openRow = page.getByTestId("open-trades").getByTestId(`trade-${reference}`);
  await expect(openRow).toContainText("BTC · 5x · 2m");
  await expect(openRow.getByTestId("countdown")).not.toHaveText("…");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1000 USD");
  await expect(page.getByTestId("asset-USD")).toContainText("100 locked");

  await page.goto("/trade");
  await page.getByTestId("open-trades").getByTestId(`trade-${reference}`).getByRole("button", { name: "Close now" }).click();
  const closedRow = page.getByTestId("closed-trades").getByTestId(`trade-${reference}`);
  await expect(closedRow).toContainText("Closed by you");
  const pnl = (await closedRow.getByTestId(`pnl-${reference}`).getAttribute("data-pnl")) ?? "";
  expect(pnl).toMatch(/^-?\d+(\.\d{1,4})?$/);

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText(`${plain(units("1000") + units(pnl))} USD`);
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await expect(page.getByTestId("activity-list")).toContainText("Trade closed");
});

test("an admin closes a demo trade with a result the user sees as simulated, and cannot on a real trade", async ({ page, browser }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "1000");
  fund(email, "REAL", "USD", "1000");
  const demoRef = await placeTrade(page, "50");
  await useMode(page, "REAL");
  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  const realRef = await placeTrade(page, "50", "Sell");

  const admin = await adminPage(browser);
  await admin.goto("/manage/trades");
  await expect(admin.getByTestId("count-trades")).toBeVisible();
  const openRow = (ref: string) => admin.getByTestId("trades-open").getByTestId(/^trade-row-/).filter({ hasText: ref });
  await expect(openRow(realRef)).toContainText(email);
  await expect(openRow(realRef)).toContainText("Results can only be set on demo accounts");
  await expect(openRow(realRef).getByRole("button", { name: "Close with result" })).toHaveCount(0);

  await openRow(demoRef).getByRole("button", { name: "Close with result" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Result (USD)").fill("25");
  await dialog.getByLabel("Reason").fill("demo coaching session");
  await dialog.getByRole("button", { name: "Close with result" }).click();
  await expect(openRow(demoRef)).toHaveCount(0);
  await expect(admin.getByTestId("trades-closed").getByTestId(/^trade-row-/).filter({ hasText: demoRef })).toContainText("Simulated");

  await openRow(realRef).getByRole("button", { name: "Close at live price" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Close trade" }).click();
  await expect(openRow(realRef)).toHaveCount(0);

  await useMode(page, "DEMO");
  await page.goto("/trade");
  const closed = page.getByTestId("closed-trades").getByTestId(`trade-${demoRef}`);
  await expect(closed).toContainText("Simulated");
  await expect(closed).toContainText("Simulated result set by admin");
  await expect(closed.getByTestId(`pnl-${demoRef}`)).toHaveAttribute("data-pnl", "25");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("1025 USD");

  // The admin's read-only view shows the history without any way to act on it.
  const userHref = (await admin.getByTestId("trades-closed").getByTestId(/^trade-row-/).filter({ hasText: demoRef }).getByRole("link").first().getAttribute("href")) ?? "";
  await admin.goto(`/view/${userHref.split("/").pop()}/trades?mode=DEMO`);
  await expect(admin.getByTestId("view-banner")).toBeVisible();
  await expect(admin.getByTestId("closed-trades")).toContainText("Simulated");
  await expect(admin.getByRole("button", { name: "Close now" })).toHaveCount(0);
  await expect(admin.getByTestId("trade-ticket")).toHaveCount(0);
});

test("Convert swaps two assets, appears under Swaps and moves the balances", async ({ page }) => {
  const { email } = await register(page);
  await offline(page);
  await expectStubFeed(page);
  fund(email, "DEMO", "USD", "500");

  await page.goto("/trade");
  await page.getByTestId("trade-ticket").getByRole("tab", { name: "Convert" }).click();
  const form = page.getByTestId("convert-form");
  await form.getByLabel("From").selectOption("USD");
  await form.getByLabel("To").selectOption("BTC");
  await form.getByLabel("Amount").fill("100");
  await expect(form.getByTestId("convert-estimate")).not.toHaveText("0.00000000");
  await form.getByRole("button", { name: "Convert" }).click();
  await expect(form.locator("p[role='status']")).toContainText("Converted. You received");

  await page.getByTestId("my-trades").getByRole("tab", { name: "Swaps" }).click();
  await expect(page.getByTestId("swaps-table").locator("tbody tr").first()).toContainText("-100 USD");
  await expect(page.getByTestId("swaps-table").locator("tbody tr").first()).toContainText("BTC");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("holding-BTC")).toBeVisible();
  await expect(page.getByTestId("activity-list")).toContainText("Swap");
});

test("a trading lock shows its reason and blocks the ticket", async ({ page, browser }) => {
  const { email } = await register(page);
  await offline(page);
  fund(email, "DEMO", "USD", "100");
  const admin = await adminPage(browser);
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  await admin.getByRole("navigation", { name: "User sections" }).getByRole("link", { name: "Actions", exact: true }).click();
  await admin.getByRole("button", { name: "Lock trading" }).click();
  await admin.getByLabel("Reason").fill("risk review");
  await admin.getByRole("button", { name: "Lock trading" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Restriction applied");

  await page.goto("/trade?symbol=BTC");
  await expect(page.getByTestId("restriction-banner")).toContainText("risk review");
  await expect(page.getByTestId("trade-ticket")).toContainText("Trading is locked: risk review");
  const form = page.getByTestId("order-form");
  await form.getByLabel("Amount (USD)").fill("10");
  await expect(form.getByRole("button", { name: "Buy BTC" })).toBeDisabled();
  await page.getByTestId("trade-ticket").getByRole("tab", { name: "Convert" }).click();
  await page.getByTestId("convert-form").getByLabel("Amount").fill("10");
  await expect(page.getByTestId("convert-form").getByRole("button", { name: "Convert" })).toBeDisabled();
});
```

- [ ] **Step 3: Run the new e2e file**

Stop any dev server you started without the stub (or restart it with `PRICE_FEED=stub`), keep the machine otherwise idle, then run: `pnpm e2e e2e/trade.spec.ts`
Expected: 5 passed. If `expectStubFeed` fails, the running server is not using the stub: restart it with `PRICE_FEED=stub pnpm dev` (Git Bash) or `$env:PRICE_FEED="stub"; pnpm dev` (PowerShell), or stop it and let Playwright start one. If a step times out on the dev server's first compile of `/trade`, check the page loaded (`await expect(page.getByTestId("trade-ticket")).toBeVisible()`) before raising timeouts.

- [ ] **Step 4: Run the whole e2e suite**

Run: `pnpm e2e`
Expected: all pass. `e2e/auth.spec.ts` and `e2e/shell.spec.ts` only check the `/markets` URL; `e2e/transfers.spec.ts` still sees "Trade" in the Move money menu; `e2e/admin.spec.ts` is unaffected by the extra Manage tab.

- [ ] **Step 5: Document the feature**

In `README.md`, add a section after "## Deposits, withdrawals and assets" (and its bullets):

```markdown
## Markets and trade

- **Markets:** `/markets`. Tabs Crypto, Stock, Forex, Commodities, search and a star watchlist. Prices are Binance public market data (USDT pairs shown as USD), polled every few seconds through `GET /api/prices`. Stocks show an indicative price and cannot be traded.
- **Trade:** `/trade`. TradingView chart (the only third-party script, loaded only here), a Buy, Sell and Convert ticket, and My trades (All and Swaps; Open with live P&L and a countdown, and Closed). Trades are timed (2 minutes to 1 day), leveraged 1x to 100x, paid in USD from the active account (demo or real), with an optional take-profit and stop-loss. A loss is capped at the stake. Every fill uses the server's own price, which must be at most 15 seconds old.
- **Settlement:** expiry, take-profit and stop-loss are settled from Binance candles; a trade whose price history cannot be read stays open and is retried, never settled on a guess. Settlement runs whenever the user's trades or prices are read and from `GET /api/cron/settle-trades`, which `vercel.json` schedules every minute and which needs `CRON_SECRET` (Vercel sends it as `Authorization: Bearer …`). Vercel's Hobby plan only runs crons daily; the on-read settlement still covers active users.
- **Admin:** `/manage/trades` lists open trades first. "Close at live price" works on any account. "Close with result" works on demo accounts only and is refused on real accounts in the domain code; the user sees "Simulated result set by admin".
- **Instruments:** `prisma/data/instruments.ts`, loaded by `pnpm db:seed`. Before changing the list run `pnpm markets:verify` (the only command that calls Binance) and record what it reports.
- **Offline development and tests:** `PRICE_FEED=stub` selects a deterministic price feed (ignored in production). `pnpm e2e` starts the dev server with it; a dev server you start yourself for e2e needs it too.
- **Migrations:** apply schema changes with hand-written migrations and `pnpm db:deploy`, then `pnpm db:generate`. Do not use `pnpm db:migrate` (`prisma migrate dev`) on an existing database: it wants to drop the raw-SQL trigram indexes `user_name_trgm` and `user_email_trgm`.
```

In the "## First run" block of `README.md`, replace the line `    pnpm db:migrate             # apply the schema` with `    pnpm db:deploy              # apply the migrations`. In the Scripts table, add a row after `pnpm seed:sample`:

```markdown
| `pnpm markets:verify` | Check the instrument list against Binance's live exchange information (network; run before editing the list) |
```

- [ ] **Step 6: Commit**

```bash
git add e2e/trade.spec.ts playwright.config.ts README.md
git commit -m "test: end-to-end markets, trading, admin results, convert and trading lock on the stub feed; docs

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 19: Full verification

**Files:** none (verification only).

- [ ] **Step 1: Static checks and unit tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: clean; all unit tests pass (including math, candles, binance, stub feed, feed selection, prices, format, cron auth, both routes, the actions, page guards, public paths and the instrument data).

- [ ] **Step 2: Database tests**

Run: `pnpm test:db`
Expected: all pass: the existing suites plus schema, instrument seed, prices, open, settle, swap, admin, queries, the assets view and the authorization matrix.

- [ ] **Step 3: Migrations are clean on a fresh database**

Run: `pnpm test:db src/test/harness.db.test.ts` after dropping the test database (`docker exec primestone-db psql -U primestone -c "DROP DATABASE primestone_test"`).
Expected: the global setup recreates it and `prisma migrate deploy` applies every migration, including the two new ones, without error.

- [ ] **Step 4: Production build**

Stop the dev server, then run: `pnpm build`
Expected: success, with `/markets`, `/trade`, `/manage/trades`, `/view/[userId]/trades`, `/api/prices` and `/api/cron/settle-trades` in the route list. A Server-to-Client prop error means a `Decimal` or a function reached a client component; a Node-module error in a client bundle means a client component imported a server module (client components may import only `@/lib/trades/labels`, `@/lib/trades/format`, `@/lib/money`, `@/lib/admin/format`, `@/lib/utils` and type-only imports).

- [ ] **Step 5: End-to-end**

Start the dev server with `PRICE_FEED=stub` (or let Playwright start it) and run: `pnpm e2e`
Expected: all pass.

- [ ] **Step 6: Hand off to the final review**

The executing skill's final whole-branch review follows. Give the reviewer the Review Focus list at the top of this plan verbatim, and the output of `pnpm markets:verify` from Task 6.

---

## Self-review

**Spec coverage.**
- Goal, decisions 1 to 8: live Binance prices for crypto, forex majors and gold (Tasks 4, 6, 7); stocks listed but not tradable (Tasks 6, 12, 15); TradingView chart, no stock charts (Tasks 14, 16); timed leveraged Buy/Sell with stake, leverage 1 to 100, TP/SL and five durations (Tasks 2, 8, 16); Convert and the Swaps tab (Tasks 10, 16); paid from the active account's USD, no fees (Task 8); tabs, search, watchlist (Tasks 12, 15); real price movement (Task 9); admin live close on any account and demo-only result (Task 11). Decision 9 (deposit and withdraw unchanged): nothing in this plan touches them.
- Data: `Instrument`, `Watchlist`, `Trade`, `Swap`, the three ledger types, the two Trade indexes (Task 1); the seed and its verification (Task 6).
- Prices: hosts and fallback (Task 4), short cache and last good price on Instrument and Asset with `FEED` (Task 7), polling route with a session (Task 13), fill freshness of 15 seconds and the exact message (Tasks 7, 8, 10), stale marking (Tasks 12, 15, 16), stub feed ignored in production (Task 5), no test touches the network (fake feed in DB tests, stub in e2e with the chart blocked).
- Money rules: opening checks in the spec's order and one transaction with `trade:<id>:open` (Task 8); P&L and the clamp (Task 2); the atomic claim and the posting with `trade:<id>:close` (Task 9); every close reason with its exit price and actor (Tasks 9, 11); TP/SL beats expiry, stop-loss wins a tie, no guessed settlement (Tasks 3, 9); lazy settlement and the secret-protected cron with `vercel.json` (Tasks 9, 13, 16, 17); Convert formula, rounding, minimum, AVAILABLE only, stocks refused, `swap:<key>` (Task 10); admin result demo-only with reason, audit, notification and `simulated` (Task 11).
- User screens: `/markets` (Task 15); `/trade` with the restriction banner, the demo banner, the chart, the ticket (trade type, instrument, amount with balance and price, leverage slider from 1x default 5x, Use TP/SL, duration, the confirmation with expected units and maximum loss), Convert, and My trades with All/Swaps, Open/Closed, Close now, live P&L and countdown (Task 16); subject-aware views with read-only history in view-as (Tasks 16, 17).
- Admin screens: `/manage/trades` with both actions and the open-trade count in the Manage navigation (Task 17); every action through `runAdminAction` with `assertAdmin`, audit and notification in the same transaction (Tasks 11, 13).
- Safety and errors: user, actor and mode from the session and cookie (Task 13 test); friendly typed errors (all are `LedgerError` subclasses or `ValidationError` messages, surfaced by `toActionError`); funds move only through open, close and swap; page guards and the authorization matrix (Tasks 11, 17); the cron fails closed (Task 13); the chart is the only third-party script, only on `/trade` (Tasks 14, 16).
- Testing: every unit, DB and e2e item in the spec's Testing section maps to a test above; existing gates stay green (Task 19).
- Assumptions to confirm: the slider starts at 1x (Task 16); forex from USDT pairs with an on-screen note (`FOREX_NOTE`, Task 15 and the Markets subtitle); stocks not tradable (Tasks 6, 12).

**Placeholder scan.** No "TBD", "TODO" or "similar to Task N"; every code step has complete code. The one data step that depends on the live world (Task 6, Step 8) says exactly what to run and how to act on each possible output.

**Type consistency.** Checked across tasks: `PriceFeed`/`Ticker`/`Candle`/`Interval` (Task 3) used unchanged by Tasks 4, 5, 7, 9; `quoteForFill(db, feed, symbol, now)` (Task 7) as called in Task 8; `closeInTx(tx, trade, CloseOutcome)` and `closeAtLive(db, feed, trade, { reason, actorId, now, after })` (Task 9) as called in Task 11; `TradeRow`, `SwapRow`, `TicketData`, `ConvertAsset`, `LiveQuote`, `PricePayload`, `MarketRow` (Task 12) as consumed in Tasks 13 to 17; `QueueTrade` (Task 11) in Task 17; `PendingCounts` gains `openTrades` in Task 17 together with its only producer (the manage layout); `activityLabel` gains its `bucket` parameter in Task 12 together with its only callers.

**Review Focus.** Each of the twelve lines at the top has its pinning test in the task named there: simultaneous closes (Task 9 "simultaneous closes", Task 11 "settles once when two admins…"), the 100x cap (Task 2 "caps a loss…", Task 9 "the stake cap"), the TP/SL tie, touch-before-expiry and pre-open touch (Task 3, Task 9), the REAL-account result (Task 11 and the e2e in Task 18), stale or missing fill prices (Tasks 7, 8, 10), malformed feed data (Task 4), expiry while the feed is down (Task 9), convert dust and minimum (Tasks 2, 10), form tampering (Task 8, Task 13 actions test), insufficient funds and the cap of 20 with a race (Task 8), the cron secret (Task 13), and the activity panel's legs (Task 12).
