# Simulation mode: plan addendum (lean)

> Executes with superpowers:subagent-driven-development, like the main plan. Steps are TDD (failing test, code, passing test, commit) per task.

**Goal:** An app-wide, deploy-time `SIMULATION_MODE` in which the admin sets instrument prices and closes trades at entered prices or results on any account, with no network calls, honest labelling, and behaviour with the switch off exactly as built.

**Architecture:** One helper `isSimulation()` (`src/lib/simulation.ts`). The price service short-circuits in simulation (`refreshQuotes` no-op, `isUsable` instead of the 15-second rule, `getFeed()` returns a feed that refuses every call); settlement branches inside `resolveSystemClose` to a pure `resolveSimulatedClose`; admin price writes go through one transactional `applyPrice` that settles expired trades at the old price, writes price + linked asset + `InstrumentPriceChange`, then closes crossed TP/SL. Everything still closes through `closeInTx`.

**Tech Stack:** as the main plan (Next.js 16, Prisma 7, Postgres, Vitest, Playwright). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-07-simulation-mode-design.md` (addendum to `2026-12-07-markets-trade-design.md`).

## Global constraints (in addition to the main plan's)

- Only `src/lib/simulation.ts` reads `process.env.SIMULATION_MODE`; read on every call (tests use `vi.stubEnv` + `afterEach(vi.unstubAllEnvs)`).
- Both vitest configs pin `SIMULATION_MODE: "false"` in `test.env`, so a developer `.env` cannot flip the off-mode suites. The main Playwright config pins it to `"false"` in `webServer.env`.
- Hand-written migrations only, applied with `pnpm db:deploy` then `pnpm db:generate`; never `prisma migrate dev`. Drift check: `pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` must show only the two trigram `DROP INDEX` lines.
- Exact strings live in `src/lib/simulation-labels.ts` (browser-safe) and are imported, never retyped.
- Existing tests must pass untouched (they run with the switch off).
- Commit trailer as the main plan.

## Execution order

**S1 → S2 → S3 → S4 → main Task 12 → 13 → 14 → 15 → 16 → 17 → 18 → 19.** S1 to S3 are backend and must land before Task 12 so Tasks 12-19 are built once against simulation-aware code. S4 (admin Prices page) is independent of 12-19 and runs before Task 12 too.

---

### Task S1: The switch, the labels and the notices

**Files**
- Create: `src/lib/simulation.ts`, `src/lib/simulation-labels.ts`, `src/components/shell/simulation-notice.tsx`, `src/lib/simulation.test.ts`
- Modify: `src/components/shell/app-shell.tsx` (render `<SimulationNotice />` after `<main>` in the right column), `src/components/shell/view-shell.tsx` (same), `src/app/(auth)/layout.tsx` (wrap in `div.flex.min-h-screen.flex-col`; `main` becomes `flex-1`; footer with the notice), `src/app/suspended/page.tsx`, `src/app/forbidden.tsx` (notice under the content)
- Modify (example-details notice, prop `simulation: boolean`, required so typecheck finds every render site): `src/components/transfers/deposit-dialog.tsx` (below the bank `CopyRow`s ~l.233 and below both crypto `CopyField`s ~l.267/287), `src/components/transfers/withdraw-dialog.tsx` (below the Bank details textarea ~l.153 and the Address field ~l.137), `deposit-launcher.tsx`, `withdraw-launcher.tsx`, `src/components/pages/deposit-view.tsx`, `src/components/pages/withdraw-view.tsx` (pass `simulation={isSimulation()}`), `src/components/assets/assets-table.tsx` (l.87-88) and the server component that renders `AssetsTable` (pass the prop)
- Modify: `vitest.config.ts`, `vitest.db.config.mts` (`env: { SIMULATION_MODE: "false" }`), `playwright.config.ts` (`webServer.env.SIMULATION_MODE = "false"`), `.env.example` (`# SIMULATION_MODE: "true" turns on Simulation mode (admin-set prices, labelled). Anything else is off.`)

**Interfaces**
- `isSimulation(env?: Record<string, string | undefined>): boolean` — `(env.SIMULATION_MODE ?? "").trim().toLowerCase() === "true"`
- `assertSimulation(): void` — throws `ValidationError(SIMULATION_ONLY)` when off
- `simulationNotice(env?): string | null`
- `SimulationNotice({ className? })` server component: `<p role="note" data-testid="simulation-notice" className="text-xs text-muted-foreground …">`, null when off
- Labels: `SIMULATION_NOTICE` = "Student project: all prices, balances and results are simulated. No real money."; `EXAMPLE_DETAILS_NOTICE` = "Example details only. No real money moves."; `SIMULATION_ONLY` = "This is only available in simulation mode"; `SIMULATED_PRICE_CAPTION` = "Simulated price set by the administrator"; `PRICES_OFF_NOTE` = "Simulation mode is off. Prices come from the live market feed."
- Example-details line: `<p data-testid="example-details-notice" className="text-xs text-muted-foreground">`

**Acceptance**
- Truth table: on for `true`, `TRUE`, ` true `, `true\n`; off for unset, `""`, `1`, `yes`, `on`, `false`, `tru`, `true1`, `"true"` (quoted).
- With the switch off nothing new renders anywhere (no DOM change).
- No toggle exists: nothing outside `simulation.ts` reads the variable (`grep -rn SIMULATION_MODE src` shows only `simulation.ts` and tests).

**Tests (names)**: `simulation.test.ts`: "is on for <value>" (each), "is off for <value>" (each), "reads the process environment on every call", "refuses when off and says so", "passes and shows the exact notice when on". Run `pnpm test`, `pnpm typecheck`, `pnpm lint`.

---

### Task S2: Schema, simulation-aware prices and settlement

**Files**
- Create: `prisma/migrations/20261207140000_trade_close_admin_price/migration.sql` (only `ALTER TYPE "TradeCloseReason" ADD VALUE 'ADMIN_PRICE';` — own migration, the value cannot be used in the transaction that adds it)
- Create: `prisma/migrations/20261207140100_simulation_mode/migration.sql`: `CREATE TYPE "PriceChangeSource" AS ENUM ('ADMIN','LOAD')`; table `InstrumentPriceChange` (`id TEXT PK`, `instrumentId TEXT NOT NULL`, `oldPrice DECIMAL(38,18)`, `newPrice DECIMAL(38,18) NOT NULL`, `source "PriceChangeSource" NOT NULL`, `actorId TEXT NOT NULL`, `reason TEXT NOT NULL`, `createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`); index `InstrumentPriceChange_instrumentId_createdAt_idx` on `("instrumentId","createdAt" DESC)`; FK `InstrumentPriceChange_instrumentId_fkey` ON DELETE RESTRICT ON UPDATE CASCADE; CHECKs `InstrumentPriceChange_new_positive` (`newPrice > 0`), `InstrumentPriceChange_old_positive` (`oldPrice IS NULL OR oldPrice > 0`), `InstrumentPriceChange_changed` (`oldPrice IS DISTINCT FROM newPrice`), `InstrumentPriceChange_reason_present` (`length(btrim(reason)) > 0`); trigger `InstrumentPriceChange_append_only BEFORE UPDATE OR DELETE … EXECUTE FUNCTION forbid_mutation()`; drop and re-add **with the same names** `Trade_simulated_only_admin_result` as `CHECK ("simulated" = COALESCE("closeReason" IN ('ADMIN_RESULT','ADMIN_PRICE'), false))` and `Trade_admin_close_has_actor` with `('ADMIN_LIVE','ADMIN_RESULT','ADMIN_PRICE')`.
- Modify: `prisma/schema.prisma` (`ADMIN_PRICE` in `TradeCloseReason`; enum `PriceChangeSource`; model `InstrumentPriceChange` with `@@index([instrumentId, createdAt(sort: Desc)])` and relation `onDelete: Restrict`; `Instrument.priceChanges InstrumentPriceChange[]`)
- Modify: `src/lib/trades/labels.ts` (`CLOSE_REASON_LABEL.ADMIN_PRICE = "Closed by admin at a set price"`)
- Modify: `src/lib/markets/types.ts` (`PriceFeed.name`: add `"simulation"`)
- Create: `src/lib/markets/simulation-feed.ts`; Modify: `src/lib/markets/feed.ts`, `src/lib/markets/prices.ts`, `src/lib/trades/admin.ts` (`toRow`: `isFresh` → `isUsable`)
- Create: `src/lib/trades/simulation.ts`; Modify: `src/lib/trades/settle.ts`
- Tests: modify `src/lib/trades/schema.db.test.ts`, `src/lib/markets/feed.test.ts`; create `src/lib/markets/simulation.db.test.ts`, `src/lib/trades/simulation.test.ts`, `src/lib/trades/settle-simulation.db.test.ts`

**Interfaces**
- `createSimulationFeed(): PriceFeed` — `name: "simulation"`, `tickers`/`candles` reject `new FeedError("Simulation mode: the market feed is not used")`
- `getMarketFeed(): PriceFeed` — the old `getFeed` body (Binance, or stub per `feedMode`); `getFeed(): PriceFeed` — `isSimulation() ? simulationFeed : getMarketFeed()`
- `prices.ts`: `isUsable(at: Date | null, now: Date): boolean` (`isSimulation() ? at !== null : isFresh(at, now)`); `refreshQuotes` returns `true` first thing when `isSimulation()`; `freshInstrumentPrice` uses `isUsable`. `isFresh`, `quoteForFill`, `assetUsdPrice` signatures unchanged.
- `trades/simulation.ts`: `simulatedTouch(input: { direction: Direction; takeProfit: Prisma.Decimal | null; stopLoss: Prisma.Decimal | null; price: Prisma.Decimal }): { reason: "TAKE_PROFIT" | "STOP_LOSS"; level: Prisma.Decimal } | null` (SL checked first, touch at the level counts); `resolveSimulatedClose(trade: TradeWithInstrument, now: Date): SystemDecision` per the spec table (null price: `open`, or `unavailable` non-permanent if expired; touch at `min(now, expiresAt)`; expired: `EXPIRY` at the current price, `at = expiresAt`; no grace wait). Type-only imports from `settle.ts`.
- `settle.ts`: first line of `resolveSystemClose`: `if (isSimulation()) return resolveSimulatedClose(trade, now);`. Nothing else changes.

**Acceptance**
- Off: every existing test passes unchanged; a price older than 15 s is refused; the feed is read.
- On: no `tickers`/`candles` call on open, convert, settle, user close (`FakeFeed.tickerCalls` and `candleCalls` stay 0); fills use an admin price of any age; null price → "Price unavailable, try again in a moment" and nothing locked; stocks still "<SYMBOL> cannot be traded" / "Stocks cannot be converted"; USD/USDT = 1; expired trades settle at the current price through `settleDue` → `closeInTx`; null price keeps the trade OPEN.

**Tests (names)**
- `schema.db.test.ts` violations: "an admin price close that is not marked simulated", "an admin live close marked simulated", "an admin price close without an actor", "an admin price close without an exit price"; plus "accepts an admin price close" and an `InstrumentPriceChange` describe: "accepts a change", refuses zero new / negative old / unchanged / blank reason (by constraint name), "refuses UPDATE and DELETE" (`/is not allowed: the table is append-only/`).
- `feed.test.ts`: "in simulation getFeed refuses every call and getMarketFeed still follows PRICE_FEED".
- `markets/simulation.db.test.ts`: "off: still refuses a price older than 15 seconds and reads the feed", "on: never reads the feed", "opens a trade at the admin price however old it is, on demo and real", "refuses to open when the instrument has no price, and locks nothing", "still refuses a stock", "converts at the admin prices of both assets, USD at exactly 1", "refuses to convert into an asset whose instrument has no price".
- `trades/simulation.test.ts`: "Buy and Sell cross their stop-loss and take-profit, at the level inclusive", "stop-loss is checked first", "no targets never touch", "resolveSimulatedClose: <each table row>", "expiry has no grace wait".
- `settle-simulation.db.test.ts`: "settles an expired trade at the current admin price through the sweep, with no feed call", "closes at the stop-loss level when the current price is beyond it", "keeps a trade OPEN while its instrument has no price, and settles it later", "lets the owner close at the admin price", "settles once when the sweep and the owner close together", "with the switch off the same trade still waits for candles".

---

### Task S3: Admin price setting and admin closes in simulation

**Files**
- Modify: `src/lib/trades/math.ts` (+ `math.test.ts`): `parsePrice`
- Create: `src/lib/markets/admin-prices.ts`, `src/lib/markets/admin-prices.db.test.ts`
- Modify: `src/lib/trades/admin.ts`; create `src/lib/trades/admin-simulation.db.test.ts`
- Modify: `src/lib/admin/authz.db.test.ts`

**Interfaces**
- `parsePrice(raw: string): Prisma.Decimal` — `/^\d+(\.\d+)?$/` and > 0 else "Enter a price greater than zero"; > 18 dp "The price has too many decimal places (maximum 18)"; ≥ 10^15 "The price is too large".
- `admin-prices.ts` (every export: `assertAdmin` → `assertSimulation` (writes only) → `requireReason` → `parsePrice`):
  - `type PriceWrite = { symbol: string; oldPrice: string | null; newPrice: string; closed: { reference: string; reason: TradeCloseReason }[] }`
  - `setInstrumentPrice(db: PrismaClient, input: { actorId: string; symbol: string; price: string; reason: string; now?: Date }): Promise<PriceWrite>`
  - `loadMarketPrices(db: PrismaClient, feed: PriceFeed, input: { actorId: string; reason: string; now?: Date }): Promise<{ updated: number; unchanged: number; missing: string[]; closedTrades: number }>` — `feed.tickers` once before the transaction; failure → `ValidationError(LOAD_FAILED)` = "Could not load market prices. Try again, or set prices by hand"; prices via `toInstrumentQuote`; unchanged ones skipped (not an error); transaction timeout 120 s.
  - `listInstrumentPrices(db, actorId): Promise<PriceRow[]>` (`symbol, name, category, price, change24h, priceUpdatedAt, openTrades`; feed-linked instruments only) and `listPriceChanges(db, actorId, { symbol?, take? = 50, max 200 }): Promise<PriceChangeRow[]>` (`id, symbol, oldPrice, newPrice, source, actorId, actorName, reason, createdAt`).
  - Internal `lockInstrument(tx, symbol)` (`SELECT … FOR UPDATE`; "Unknown instrument"; no `feedSymbol` → "<SYMBOL> has no market price and cannot be set here") and `applyPrice(tx, instrument, price, { actorId, reason, source, now })`: "The price is unchanged" → lock OPEN trades `ORDER BY "accountId","id" FOR UPDATE` → expired ones close `EXPIRY` at the old price (`at = expiresAt`) → update instrument (`price, priceUpdatedAt = now, change24h` per spec) and linked asset (`priceSource "SIMULATION"`) → append `InstrumentPriceChange` (`createdAt = now`) → close non-expired trades crossed per `simulatedTouch` at the level (`at = now`) → audit `instrument.price_set` meta `{ symbol, oldPrice, newPrice, reason, source, closedTrades }`. System closes: `closedBy/actorId null`, `simulated false`, no notification.
- `trades/admin.ts`:
  - `closeTradeAtPrice(db: PrismaClient, input: { actorId: string; tradeId: string; price: string; reason: string; now?: Date }): Promise<{ reference: string; pnl: string }>` — order `assertAdmin`, `assertSimulation`, `requireReason`, `parsePrice`; in one transaction: unknown → "Unknown trade", not OPEN → `ALREADY_CLOSED`, `computePnl` with the entered exit, pnl > stake × leverage → "A result cannot be more than the stake times the leverage (<N> USD)", `closeInTx` reason `ADMIN_PRICE`, `simulated: true`, `closedBy = actorId`; notification + audit `trade.close_price` exactly as the spec.
  - `closeTradeWithResult`: `if (trade.account.mode !== "DEMO" && !isSimulation()) throw new ValidationError(RESULT_DEMO_ONLY)`; body says "demo"/"real" account; audit meta `mode: trade.account.mode, simulation`.
  - `closeTradeAtLivePrice`: notification says "the current simulated price" instead of "the live price" when `isSimulation()`.
- `authz.db.test.ts`: add `setInstrumentPrice`, `loadMarketPrices` (with `createFakeFeed()`), `listInstrumentPrices`, `listPriceChanges`, `closeTradeAtPrice` to `calls`; add `expect(await db.instrumentPriceChange.count()).toBe(0)`; add a second `it` that stubs `SIMULATION_MODE=true` and expects `NotAdminError` for the five new calls.

**Acceptance**
- Off: `setInstrumentPrice`, `loadMarketPrices`, `closeTradeAtPrice` throw "This is only available in simulation mode" and write nothing (no history, audit, notification, ledger; no feed call); `closeTradeWithResult` on REAL throws "Results can only be set on demo accounts"; on DEMO it works.
- On: REAL and DEMO results work; close-at-price posts exactly stake + pnl (no AVAILABLE leg on a total loss); price writes are atomic with history and audit.

**Tests (names)**
- `math.test.ts`: "parsePrice accepts plain positive decimals", "parsePrice refuses <each bad input>", "parsePrice refuses 19 decimals and 10^15".
- `admin-prices.db.test.ts`: "off: setting and loading prices are refused and write nothing", "sets a price with history, audit and the linked asset", "derives the 24h change from the admin history", "refuses an unchanged price, a stock, an unknown symbol, a bad price and a missing reason", "a new price closes crossed take-profit and stop-loss trades at their level and leaves the rest open", "settles expired trades at the old price before applying the new one", "a price write and the sweep settle an expired trade once", "loads market prices once, skipping missing and unchanged ones", "a failed load changes nothing".
- `admin-simulation.db.test.ts`: "off: close at price is refused and writes nothing", "off: a REAL result is refused, a DEMO result works", "on: a REAL result is accepted, labelled and audited", "on: a DEMO result works as before", "on: closes at an entered price with P&L, notification and audit", "a total loss at an entered price posts no payout", "refuses an entered price above the stake-times-leverage cap", "closes an expired trade at an entered price", "two admins closing at a price settle once", "on: close at live price uses the admin price and says so".
- `authz.db.test.ts`: existing matrix (extended), "refuses non-admins on the simulation functions with the switch on".

---

### Task S4: Admin Prices page

**Files**
- Create: `src/actions/admin/prices.ts`, `src/actions/admin/prices.test.ts`, `src/app/(app)/manage/prices/page.tsx`
- Modify: `src/components/manage/manage-tabs.tsx` (prop `simulation: boolean`; "Prices" tab `/manage/prices`, id `prices`, before Audit, only when `simulation`), `src/app/(app)/manage/layout.tsx` (`simulation={isSimulation()}`)

**Interfaces**
- `setInstrumentPriceAction(fd)` (fields `symbol`, `price`, `reason`) → `runAdminAction` → `setInstrumentPrice(prisma, …)`; message "`<SYMBOL>` set to `<P>` USD." plus " N trade(s) closed." when any.
- `loadMarketPricesAction(fd)` (field `reason`) → `loadMarketPrices(prisma, getMarketFeed(), …)`; message "Loaded N price(s), M unchanged." plus " No market price for A, B." when any.
- Page: `requireAdmin()` first (page-guards test). Off: heading + `PRICES_OFF_NOTE`, no forms. On: "Load current market prices" `ActionDialog` (reason `TextareaField`); table of `listInstrumentPrices` rows (`data-testid="price-row-<SYMBOL>"`: symbol, name, `CATEGORY_LABEL`, price, 24h change, last changed `formatDateTime`, open trades) each with a "Set price" `ActionDialog` (hidden `symbol`, `TextField` price prefilled with the current price, reason; `confirm: { message: "Open trades on this instrument whose take-profit or stop-loss this price crosses will close now." }`); below, the 50 latest `listPriceChanges` (time, symbol, old, new, source, admin, reason).

**Acceptance**: the tab shows only in simulation; the page works in both modes; `getMarketFeed` is used only by `loadMarketPricesAction`; view-as unaffected.

**Tests (names)**: `prices.test.ts` (mocks `runAdminAction`, `admin-prices`, `feed`): "passes the form fields and the session admin to setInstrumentPrice", "loads with the market feed, never getFeed"; `page-guards.test.ts` (existing, covers the new page); `pnpm typecheck`, `pnpm lint`.

---

## Changes to main-plan Tasks 12-19

- **Task 12 (queries):** import `isUsable` instead of `isFresh` in `queries.ts` (`listMarkets` stale, `livePnl`, `getTicketData` both places, `pricePayload`). Add test "in simulation an admin price never goes stale and live P&L uses it" (`vi.stubEnv`).
- **Task 13 (actions, routes):** add `closeTradeAtPriceAction(fd)` (fields `tradeId`, `price`, `reason`; message "Trade `<REF>` closed at `<P>` USD") to `src/actions/admin/trades.ts`; `/api/prices` type becomes `{ feed: "binance" | "stub" | "test" | "simulation" } & PricePayload` and adds `simulation: boolean`; cron route code unchanged (sim handled below it) — add route test "in simulation the sweep runs with the simulation feed". `.env.example` already has `SIMULATION_MODE` (S1).
- **Task 14 (client pieces):** add `src/components/trade/simulated-price.tsx` `SimulatedPrice({ symbol, name, price, change24h })` (price, `formatPercent(change24h ?? "0")`, muted `SIMULATED_PRICE_CAPTION`, `data-testid="simulated-price"`). TradingView component unchanged.
- **Task 15 (Markets):** page passes `simulation={isSimulation()}`; hide `FOREX_NOTE` when on.
- **Task 16 (Trade):** page and `/view/[userId]/trades` pass `simulation`; `TradeView` renders `SimulatedPrice` (live price from `usePrices`) instead of `TradingViewChart` when on, so the script is never loaded; closed rows already show `SIMULATED_LABEL` for `simulated` (covers `ADMIN_PRICE`).
- **Task 17 (admin trades):** page passes `simulation`; when on: "Close at live price" → "Close at current price", "Close with result" on every open trade (not only DEMO), new "Close at price" `ActionDialog` (price, reason) → `closeTradeAtPriceAction`. Keep S4's `simulation` prop and Prices tab when adding the Trades tab and count.
- **Task 18 (e2e, docs):** `trade.spec.ts` unchanged plus "the simulation notice is absent with the switch off". Add `playwright.sim.config.ts` (spreads the main config; `testMatch: /simulation\.spec\.ts$/`; `webServer` on port 3000 with `reuseExistingServer: false` and `env: { PRICE_FEED: "stub", SIMULATION_MODE: "true" }`), main config `testIgnore: /simulation\.spec\.ts$/`, script `"e2e:sim": "playwright test --config playwright.sim.config.ts"` (stop `pnpm dev` first), and `e2e/simulation.spec.ts`: "the notice shows on login, user, admin and view-as pages", "deposit and withdraw show example details only", "admin loads market prices and sets BTC; the Trade page shows the simulated price and no chart", "a price change closes a crossed take-profit", "admin closes a REAL trade at an entered price and the user sees Simulated result set by admin", "admin sets a result on a REAL trade". README: a "Simulation mode" section (what it does, the env var, the one network call, labels cannot be hidden).
- **Task 19 (verification):** run `pnpm e2e` and `pnpm e2e:sim`; `pnpm test:db` includes the new suites; check `grep -rn "SIMULATION_MODE" src` (only `simulation.ts` and tests) and `grep -rn "getMarketFeed" src` (only `feed.ts`, its test, `actions/admin/prices.ts`); fresh-database migrate includes the two new migrations; build lists `/manage/prices`.

## Risks (each pinned by a named test above)

1. Switch read anywhere but the helper, or a `.env` flipping the off suites — S1 truth table, vitest `env` pin, Task 19 grep.
2. Off-mode drift (REAL result or price set accepted with the switch off) — S3 "off: …" tests and the unchanged Task 11 tests.
3. A hidden network call in simulation (refresh, candles, chart) — S2 zero-call assertions, Task 16 no chart, `getMarketFeed` grep.
4. Double settlement when a price write races the sweep or a user close — S2 "settles once…", S3 "a price write and the sweep settle an expired trade once", "two admins closing at a price settle once".
5. Expired trades settled at a price set after expiry, or TP/SL firing on an expired trade — S3 "settles expired trades at the old price before applying the new one".
