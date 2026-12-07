# Simulation mode: design addendum

Addendum to `docs/superpowers/specs/2026-12-07-markets-trade-design.md` (sub-project 4, Markets and Trade). Where this file is silent, the main spec binds. Where they differ, this file wins **only while Simulation mode is on**; with the switch off the main spec applies unchanged.

## Why

Primestone Capitals is a school project that demonstrates a trading platform. The product owner wants the whole platform to run as a simulation in which the administrator controls prices and therefore profit and loss. The condition for building it: when the mode is on, every page says, quietly but always, that everything is simulated and no real money is involved.

## The switch

- One app-wide, deploy-time environment variable: `SIMULATION_MODE`.
- Read only through `isSimulation()` in `src/lib/simulation.ts`. No other module reads `process.env.SIMULATION_MODE`.
- On when the value, after trimming surrounding whitespace and lower-casing, is exactly `true`. Anything else (unset, empty, `1`, `yes`, `on`, `tru`, `"true "` with an inner character) is **off**.
  - Ruling: trim and case are tolerated because dashboard-entered values often carry a trailing newline or `True`; both still unambiguously mean true. Every other value fails toward OFF.
- Never set from client input, a cookie, a form, a query string or the database. There is no runtime toggle and no admin screen to change it. Changing it means redeploying (or restarting the dev server).
- The helper reads the environment on every call (no module-level cache), so tests can use `vi.stubEnv`.
- It works in production too (unlike `PRICE_FEED=stub`): a deployed school demo is the intended use.

## Behaviour with the switch OFF

Exactly as built (Tasks 1 to 11) and as the main spec says: live feed prices, the 15-second fill rule, candle-based settlement, `closeTradeWithResult` refused on REAL accounts with `Results can only be set on demo accounts`. All new admin price functions and the close-at-price function are refused in the domain code with `This is only available in simulation mode`. No notice is rendered. The TradingView chart is shown.

## Behaviour with the switch ON

### Prices

1. **Source.** An instrument's price is the value stored on `Instrument.price`. It changes only when an admin sets it (one instrument) or loads market prices (all instruments). It never moves on its own.
2. **No network.** `getFeed()` returns a simulation feed whose `tickers` and `candles` reject with `FeedError("Simulation mode: the market feed is not used")`, and `refreshQuotes` returns `true` immediately without touching the feed. No candle is read for settlement.
3. **The one exception: "Load current market prices".** An admin action on `/manage/prices` reads the market feed once (Binance, or the stub when `PRICE_FEED=stub` outside production) through `getMarketFeed()` and writes every returned price as an admin price change (source `LOAD`). It runs only when an admin presses the button, never on a page load, cron or poll. Ruling: the owner asked for prices that start at the market price, and this is the only way to get them; it is explicit, audited and optional.
4. **Starting point.** When the mode is switched on, whatever price each instrument last stored (its last feed price) is the starting admin price. An instrument whose `price` is null has no price until an admin sets or loads one.
5. **Freshness.** Admin prices do not tick, so the 15-second rule does not apply: a stored price is usable whenever it is not null. The helper `isUsable(at, now)` in `src/lib/markets/prices.ts` returns `at !== null` in simulation and `isFresh(at, now)` otherwise. Every place that today asks `isFresh` for display or fill purposes asks `isUsable` instead (prices.ts, admin queue, and Task 12's queries).
6. **Linked assets.** Setting an instrument price also sets `Asset.priceUsd` of its linked asset (instruments with a `feedSymbol` and an `assetId`), with `priceSource = "SIMULATION"` and `priceUpdatedAt = now`, so balances, Assets and Convert agree with Markets. USD and USDT stay exactly 1. Stocks keep their indicative asset price; stock instruments (no `feedSymbol`) cannot have an admin price set here (`<SYMBOL> has no market price and cannot be set here`).
7. **24h change.** Computed when a price is written: `(new ÷ base − 1) × 100` rounded to 8 decimals, where `base` is the `oldPrice` (or, if that is null, the `newPrice`) of the earliest price change in the last 24 hours, or the price being replaced if there was none; `0` when no base is known. Ruling: it is a derived figure from the admin's own history, refreshed whenever the admin changes the price; it is not recomputed on read.

### Fills

- Opening a trade uses the instrument's stored admin price, whatever its age, through the unchanged `quoteForFill` → `freshInstrumentPrice` path. No price (null) → `Price unavailable, try again in a moment`.
- Convert uses the stored admin prices of both assets through the unchanged `assetUsdPrice` (feed-linked instruments only). USD and USDT are 1. Stocks are refused as today (`Stocks cannot be converted`), and stock instruments stay non-tradable (`<SYMBOL> cannot be traded`).
- Everything else about opening and converting (checks, order, minimums, rounding, ledger postings, keys) is unchanged.

### Settlement (system closes)

The candle logic is replaced, in simulation only, by `resolveSimulatedClose(trade, now)`:

| Situation (current admin price `P`) | Decision |
|---|---|
| `P` is null, not expired | stays OPEN |
| `P` is null, expired | `unavailable` (not permanent): stays OPEN, retried |
| `P` crosses the stop-loss (Buy: `P ≤ SL`; Sell: `P ≥ SL`) | close `STOP_LOSS` at the SL level |
| else `P` crosses the take-profit (Buy: `P ≥ TP`; Sell: `P ≤ TP`) | close `TAKE_PROFIT` at the TP level |
| else expired | close `EXPIRY` at `P`, `closedAt = expiresAt` |
| else | stays OPEN |

- Touch closes are stamped `at = min(now, expiresAt)`. There is no 5-second grace wait in simulation (nothing has to be published).
- It still runs through `settleTrade` → `settleWith` → `closeInTx` (atomic `UPDATE … WHERE status = 'OPEN'`, same `TRADE_CLOSE` postings and keys), from the cron route and the lazy hooks, unchanged.
- **TP/SL rule (ruling).** Take-profit and stop-loss fire when an admin price write crosses them: inside the same transaction that writes the new price, every OPEN, not-yet-expired trade on that instrument whose level is crossed by the new price closes at its level (stop-loss checked first, so it wins a tie; with one price a Buy or Sell can cross only one of them, because SL < entry < TP). The sweep also checks the current price (the table above), which only matters for a trade opened in the moment of a price change.
- **Expiry rule (ruling).** A trade reaching its time closes at the current admin price. To make "current" equal to "the price in effect at expiry", the price-write transaction first settles every OPEN trade on that instrument that has already expired at the **old** price (reason `EXPIRY`, `closedAt = expiresAt`), then writes the new price. So a late cron can never settle an expired trade at a price set after its expiry.
- A price write locks the instrument row (`SELECT … FOR UPDATE`) and the instrument's OPEN trades (`SELECT … FOR UPDATE`, ordered by `accountId, id`) before deciding, so a concurrent cron or user close either finishes first (and the write skips that trade) or waits and then finds it closed ("already closed", handled as today).
- Closes triggered by a price write are system closes: `closedBy = null`, `actorId = null`, `simulated = false`, no notification (as with live-market TP/SL and expiry closes). The price-change audit entry lists how many trades it closed.

### User and admin closes

- **User "Close now"** and **admin "Close at live price"** (`closeAtLive`): first the simulated system check above (so a crossed TP/SL or an expiry wins), then the current admin price. No admin price → `Price unavailable, try again in a moment`. In simulation the admin notification says "at the current simulated price of X USD" instead of "at the live price of X USD". `ADMIN_LIVE` stays `simulated = false`.
- **New: admin "Close at price"** — `closeTradeAtPrice(db, { actorId, tradeId, price, reason, now? })`, close reason `ADMIN_PRICE`, simulation only, any account (DEMO or REAL), any OPEN trade including an expired one (ruling: it is the admin's tool for stuck trades too). `pnl = computePnl(...)` with the entered price as exit (clamped at −stake). The entered price is used as-is even if it lies beyond the trade's TP or SL (ruling: TP/SL react to instrument price moves, not to an explicit admin close). Typo guard: a P&L above `stake × leverage` is refused with `A result cannot be more than the stake times the leverage (<N> USD)`. The instrument price is not changed. `simulated = true`, `closedBy = actorId`. Notification title `Your trade was closed with a simulated result`, body `Trade <REF> on your <demo|real> account was closed by an administrator at a simulated price of <P> USD. Result: <±N> USD.` Audit action `trade.close_price`, meta `{ reference, exitPrice, pnl, reason, mode, simulation: true }`.
- **Admin "Close with result"** (`closeTradeWithResult`): in simulation allowed on DEMO **and REAL** accounts; off, REAL stays refused with `Results can only be set on demo accounts`. DEMO works in both modes exactly as today. Notification body says `on your demo account` or `on your real account`. Audit meta gains `mode: <DEMO|REAL>` (the real mode, not a constant) and `simulation: <boolean>`.

### Admin price setting

- `setInstrumentPrice(db, { actorId, symbol, price, reason, now? })`: `assertAdmin` first, then the simulation check, then `requireReason`, then `parsePrice`. Errors, exact strings:
  - off: `This is only available in simulation mode`
  - price: `Enter a price greater than zero` (empty, non-numeric, exponent, sign, zero), `The price has too many decimal places (maximum 18)`, `The price is too large` (≥ 10^15)
  - unknown symbol: `Unknown instrument`; stock or no feed symbol: `<SYMBOL> has no market price and cannot be set here`
  - same as current: `The price is unchanged`
  - reason: `A reason is required` / `The reason is too long (maximum 500 characters)` (existing `requireReason`)
- One transaction: lock, settle expired trades at the old price, write the price (instrument, linked asset), append an `InstrumentPriceChange` row, close crossed TP/SL trades, write the audit entry `instrument.price_set` with meta `{ symbol, oldPrice, newPrice, reason, source, closedTrades }`. No user notification (ruling: a price change is a market event, not an action on one user; trades it closes are system closes).
- `loadMarketPrices(db, feed, { actorId, reason, now? })`: same guards; reads `feed.tickers` once **before** the transaction; on failure `Could not load market prices. Try again, or set prices by hand` and nothing changes. Then one transaction applies each returned, positive, changed price with the same per-instrument logic (source `LOAD`, one `instrument.price_set` audit entry per changed instrument). Instruments the feed did not return, or whose price is unchanged, are skipped. Returns `{ updated, unchanged, missing: string[] }`.
- `listInstrumentPrices(db, actorId)` and `listPriceChanges(db, actorId, { symbol?, take? })` are admin reads (`assertAdmin` first).
- All four are added to the authorization matrix.

## Data model additions

- `TradeCloseReason` gains `ADMIN_PRICE` (label "Closed by admin at a set price"). Own migration (Postgres cannot use a new enum value in the transaction that adds it).
- `PriceChangeSource` enum: `ADMIN`, `LOAD`.
- `InstrumentPriceChange` (append-only): `id`, `instrumentId` (FK, restrict), `oldPrice` `numeric(38,18)` nullable, `newPrice` `numeric(38,18)`, `source`, `actorId`, `reason`, `createdAt`. Index `(instrumentId, createdAt DESC)`. CHECKs: `newPrice > 0`, `oldPrice IS NULL OR oldPrice > 0`, `oldPrice IS DISTINCT FROM newPrice`, reason not blank. UPDATE and DELETE refused by the existing `forbid_mutation()` trigger.
  - Ruling (table, not only the audit log): explaining a close needs typed, indexed price history by instrument and time (the 24h base, "what price was in effect"), which JSON audit meta cannot give cheaply or safely. The audit entry is still written for every change.
- Constraint changes (same names, so existing tests keep their meaning): `Trade_simulated_only_admin_result` becomes `simulated = COALESCE(closeReason IN ('ADMIN_RESULT','ADMIN_PRICE'), false)`; `Trade_admin_close_has_actor` also covers `ADMIN_PRICE`. `Trade_exit_price` is unchanged (ADMIN_PRICE has a positive exit price).
- `Asset.priceSource` gains the value `"SIMULATION"` (a string column; no migration).
- `PriceFeed.name` gains `"simulation"`.

## Honesty and labelling (only while the mode is on; no way to hide them)

- **Footer notice, every page** (user shell, admin console, view-as, login/register/reset, suspended): one muted line, `Student project: all prices, balances and results are simulated. No real money.` Rendered by `<SimulationNotice />` (`text-xs text-muted-foreground`, `role="note"`, `data-testid="simulation-notice"`), which renders nothing when the mode is off.
- **Deposit and Withdraw:** in the payment-details step of the deposit dialog (bank details and crypto address) and the payout-details step of the withdraw dialog (bank details textarea and crypto address), one muted line `Example details only. No real money moves.` (`data-testid="example-details-notice"`).
- **Trades:** a closed trade with `simulated = true` (`ADMIN_RESULT` or `ADMIN_PRICE`) shows "Simulated result set by admin" (existing `SIMULATED_LABEL` rendering). The Demo banner stays as today.
- **Trade page price:** see below; the price block carries the muted caption `Simulated price set by the administrator`.
- Subtle: muted text, no banners, no modals, no colours beyond the existing muted foreground.

## Screens

- **/markets:** unchanged layout. Prices are never marked stale in simulation (they are usable). The Binance forex note (`FOREX_NOTE`) is hidden in simulation (it would be untrue).
- **/trade:** in simulation the TradingView widget is not loaded at all (it would show real market data that contradicts the admin prices). In its place `SimulatedPrice` shows the instrument symbol and name, the current admin price (polled through `/api/prices` like the ticket), the stored 24h change (`0.00%` when null) and the caption above. Nothing else changes; the third-party script is therefore not loaded in simulation.
- **/manage/prices (new):** visible in the Manage tabs only in simulation (the page itself exists in both modes; off, it shows `Simulation mode is off. Prices come from the live market feed.` and no forms). Lists feed-linked instruments (symbol, name, category, price, last changed, open trades) with a per-row "Set price" dialog (price prefilled with the current price, reason) and a page-level "Load current market prices" dialog (reason). Below: the 50 latest price changes (time, symbol, old, new, source, admin, reason). `requireAdmin` page guard.
- **/manage/trades (main Task 17):** in simulation "Close at live price" is labelled "Close at current price"; "Close with result" is offered on every open trade (not only demo); a new "Close at price" dialog (price, reason) is offered on every open trade. Off: exactly as the main plan.
- **View-as:** unchanged (read-only; shows the notice through `ViewShell`).

## What stays unchanged in both modes

Ledger, postings, keys, the atomic claim, `computePnl` and its clamp, open/convert validation, the 20-trade cap, the $1 minimums, restrictions (`assertCanTrade`), the demo banner, `runAdminAction`/`runUserAction`, the cron secret, page guards, view-as. Off-mode behaviour is pinned by the existing tests, which must keep passing untouched (they run with `SIMULATION_MODE` unset).

## Testing (summary; each pinned in the plan)

- Unit: `isSimulation` truth table; `parsePrice`; `simulatedTouch`/`resolveSimulatedClose` table; the notice components render nothing when off.
- DB, mode OFF: setting a price, loading prices and closing at a price are refused with `This is only available in simulation mode` and write nothing; a REAL result is refused with `Results can only be set on demo accounts`; a DEMO result works.
- DB, mode ON: REAL and DEMO results work; fills use an hour-old admin price and refuse a null one; no feed call at all on open, convert, settle, close (`tickerCalls` and `candleCalls` stay 0); a price write closes crossed TP/SL at the level and settles expired trades at the old price first; history and audit rows; concurrent price write and cron settle move money once; a trade on an instrument without a price stays OPEN.
- e2e: the main suite with the switch off (stub feed, notice absent) and a separate simulation suite (`pnpm e2e:sim`).
