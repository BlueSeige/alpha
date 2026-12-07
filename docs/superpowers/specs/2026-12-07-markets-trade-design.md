# Markets and Trade: design

Sub-project 4 of the Primestone Capitals build. It builds on the ledger (sub-project 1), the admin console (2) and deposits, withdrawals and assets (3).

## Goal

A user can browse live markets, watch instruments, open timed leveraged Buy or Sell trades and convert between assets at live prices, on either their demo or real account. An admin can see every trade, close it at the live price, and on demo accounts close it with a result they enter. Everything runs through the real ledger.

## Where this fits

- Uses: `post(tx, …)` and the ledger types (`src/lib/ledger/post.ts`), `assertCanTrade` and `RestrictionBanner` (`TRADING_LOCKED`), `runUserAction` and `runAdminAction`, `ActionForm`/`ActionDialog`, the audit log and notifications, the page-guard test, the subject-aware view convention, `Asset` prices and `priceSource` (reserved `FEED`), the Assets recent-activity panel.
- Replaces the ComingSoon placeholders at `/markets` and `/trade`.
- Adds a Trades queue to the admin console.

## Decisions (agreed with the user)

1. Live prices come from Binance public market data for crypto, forex majors and gold. No API key. Stocks are listed with indicative prices and cannot be traded (no free stock feed).
2. Charts are TradingView's embedded chart widget (drawing tools and indicator library included). Stock charts are not shown.
3. Trades are timed and leveraged: Buy or Sell, a USD stake, leverage 1x to 100x, an optional take-profit and stop-loss, a fixed duration. Durations: 2 minutes, 10 minutes, 30 minutes, 1 hour, 1 day.
4. Convert swaps between two enabled assets at live prices. Its history is the Swaps tab.
5. Trades are paid from the USD balance of the active account (demo or real, following the account switcher). No fees.
6. Markets has tabs Crypto, Stock, Forex, Commodities, search and a star watchlist.
7. Results are real price movement, always, except for the admin demo-result rule below.
8. Admin result rule. An admin may close an open trade at the live price, on any account. On DEMO accounts only, an admin may also close an open trade with a P&L amount they enter. The user sees it labelled "Simulated result set by admin", and demo accounts show "Demo account: results are simulated". Setting a result on a REAL account is refused in the domain code. This is the standing ruling against fabricated results on real accounts.
9. Deposit and Withdraw stay as built in sub-project 3. (The user also said they may become display-only; that is not part of this sub-project.)

## Out of scope

- Limit and stop orders, margin calls beyond the loss cap, shorting spot assets, fees or spread.
- "Set with AI" and the "Auto" tab (copy trading belongs to sub-project 8).
- Trading stocks, other commodities than gold, price alerts, WebSocket streaming.
- Saving drawings or indicator choices.
- The Dashboard cards (sub-project 5).

## Data

### `Instrument`

| Field | Notes |
|---|---|
| id | cuid |
| symbol | unique, as shown: `BTC`, `EURUSD`, `XAU`, `AAPL` |
| name | display name |
| category | `CRYPTO`, `STOCK`, `FOREX`, `COMMODITY` |
| assetId | nullable link to the `Asset` this instrument prices (crypto, stocks, and the base currency of a forex pair: EURUSD prices EUR) |
| feedSymbol | nullable Binance symbol, such as `BTCUSDT`, `EURUSDT`, `PAXGUSDT`. Null for stocks |
| invert | boolean, for a feed quoted the other way round (a pair quoted as units of the base per USD) |
| tradable | false for stocks and for any instrument the feed does not list |
| enabled | admin switch |
| price, priceUpdatedAt | last good price (`numeric(38,18)`) and when it was read |
| change24h | percent change over 24 hours, nullable |
| sortOrder | |

Seeded from the catalog: every catalog crypto that Binance lists against USDT, all catalog stocks (not tradable), the forex majors Binance lists (at least EURUSD, GBPUSD and AUDUSD; the build verifies the list against Binance's exchange information and records the final list in the seed), and `XAU` (gold, priced from the gold-backed token PAXG). Quote currency USDT is treated as USD and labelled as such on the screen.

### `Watchlist`
`userId`, `instrumentId`, unique together.

### `Trade`

| Field | Notes |
|---|---|
| id, reference | cuid and a short human code (`TRD-` plus 8 characters, unique) |
| userId, accountId | owner and the account (demo or real) the trade is on; mode is the account's mode |
| instrumentId | |
| direction | `BUY` or `SELL` |
| stake | USD, `numeric(38,18)` |
| leverage | integer 1 to 100 |
| durationSeconds | one of the five allowed values |
| entryPrice, openedAt, expiresAt | entry price is the server's price at the moment of opening |
| takeProfit, stopLoss | nullable prices, validated against the direction and entry |
| status | `OPEN` or `CLOSED` |
| closeReason | `EXPIRY`, `TAKE_PROFIT`, `STOP_LOSS`, `USER`, `ADMIN_LIVE`, `ADMIN_RESULT` |
| exitPrice, pnl, closedAt, closedBy | filled on close. `closedBy` is set for admin closes |
| simulated | true only for `ADMIN_RESULT` (shown to the user as simulated) |
| idempotencyKey | unique, makes a double click harmless |

A trade only moves OPEN to CLOSED, once. Indexes: `(userId, status, openedAt)`, `(status, expiresAt)`.

### `Swap`
`id`, `userId`, `accountId`, `fromAssetId`, `toAssetId`, `fromAmount`, `toAmount`, `fromPriceUsd`, `toPriceUsd`, `createdAt`, `idempotencyKey` (unique).

### Ledger entry types
New `LedgerEntryType` values: `TRADE_OPEN` (stake moves AVAILABLE to LOCKED, internal, hidden from the activity panel), `TRADE_CLOSE` (the stake leaves LOCKED and stake plus P&L is credited to AVAILABLE, shown as "Trade closed"), `SWAP` (shown as "Swap"). The activity panel whitelist and labels are extended accordingly.

## Prices

- A server price service reads Binance public market data from `data-api.binance.vision` (the market-data host, which is not blocked for US-hosted serverless functions), falling back to `api.binance.com`. It keeps a short in-memory cache (a few seconds) and stores the last good price on `Instrument` (and on the linked `Asset` with `priceSource = "FEED"`), so balances, Assets and Convert agree with Markets.
- Clients poll `GET /api/prices` (session required) every few seconds while the tab is visible. No WebSockets.
- A fill (open or convert) always uses the server's own freshly read price, never a price sent by the browser. If the price is older than 15 seconds or unavailable, the action is refused with "Price unavailable, try again in a moment".
- If a feed read fails, the last good price is shown marked stale; the instrument cannot be traded until a fresh read succeeds.
- Tests and e2e run against a deterministic stub feed selected by an environment variable that is ignored when `NODE_ENV` is `production`. No test touches the network.

## Money rules

### Opening a trade
Checks in order: the account is allowed to trade (`assertCanTrade`, which also refuses suspended users), the instrument is enabled and tradable with a fresh price, direction, leverage 1 to 100, an allowed duration, the stake (minimum $1, parsed with `parseAmount` at USD scale, at most the available USD balance), take-profit and stop-loss on the correct side of the entry price, and at most 20 open trades per user. In one transaction: create the `Trade` and post `TRADE_OPEN` (AVAILABLE to LOCKED). Key `trade:<id>:open`.

### P&L
`pnl = stake × leverage × direction × (exit ÷ entry − 1)`, direction +1 for Buy, −1 for Sell, then clamped so that `pnl ≥ −stake`. Computed with the repo's decimal helpers, never JS floats.

### Closing a trade
A close claims the trade with `UPDATE … WHERE status = 'OPEN'` in the same transaction as the ledger posting (the same race-safe pattern as sub-project 3's decisions). The posting: LOCKED loses the stake; AVAILABLE gains `stake + pnl` (zero or more). Key `trade:<id>:close`.

| Reason | Exit price | Who |
|---|---|---|
| `EXPIRY` | the price at the expiry moment: the open of the 1-second candle that starts at `expiresAt`, from Binance's candle history | system |
| `TAKE_PROFIT` / `STOP_LOSS` | the take-profit or stop-loss level itself. Detected by scanning candles (one minute granularity) between opening and now for the first touch; if both fall in one candle, the stop-loss wins | system |
| `USER` | the current live price | the owner |
| `ADMIN_LIVE` | the current live price | an admin, any account |
| `ADMIN_RESULT` | none: the admin enters the P&L amount (negative for a loss, never below −stake), demo accounts only | an admin |

If the first touch of a take-profit or stop-loss is earlier than the expiry, that close wins over expiry. If the candle history for the needed moment cannot be read, the trade stays OPEN and is retried; it is never settled on a guessed price.

### When settlement runs
No background worker is assumed. Settlement runs (a) lazily whenever a user's trades are read or a price poll arrives for a user with open trades, and (b) from `GET /api/cron/settle-trades`, which a Vercel cron calls every minute (`vercel.json`) and which requires a secret header `CRON_SECRET`. Both call the same idempotent function.

### Convert
From and To are two different enabled FIAT or CRYPTO assets with a fresh price. `toAmount = fromAmount × fromPriceUsd ÷ toPriceUsd`, rounded down to the To asset's scale, minimum value $1. Two ledger legs (`SWAP`) and a `Swap` row in one transaction, from AVAILABLE only, key `swap:<key>`. Stocks cannot be converted. No fee.

### Admin results (demo only)
`closeTradeWithResult` refuses unless the trade's account mode is DEMO and states why ("Results can only be set on demo accounts"). It requires a reason, writes the audit log, notifies the user ("Your trade was closed with a simulated result") and marks the trade `simulated`. A user whose trade was closed this way sees the "Simulated" tag next to the profit.

## User screens

- **/markets:** tabs Crypto, Stock, Forex, Commodities; search; columns Name, Price, 24h change, star. Prices refresh by polling. Rows open `/trade?symbol=…`. Stocks show an "Indicative price, trading not available" note.
- **/trade:** `RestrictionBanner` for `TRADING_LOCKED`; a "Demo account: results are simulated" banner in demo mode. The TradingView chart (symbol from the instrument's feed symbol), and a ticket with tabs Buy, Sell, Convert:
  - Buy and Sell: trade type (Crypto, Forex, Commodities), instrument, USD amount with the current balance and price shown, a leverage slider (1x to 100x, default 5x), "Use TP/SL" with price inputs, a duration select, and the action button. The confirmation shows the expected units and the maximum loss (the stake).
  - Convert: From (amount and asset), a swap-direction button, To (asset and computed amount), and Convert.
  - Below: My trades with tabs All and Swaps. Open and Closed sections with Date, Trade (symbol, leverage, duration), Direction, Amount, Entry price, Profit and an Action column (Close now for open trades). Open trades show live P&L and a countdown.
- All user pages follow the subject-aware convention; for an admin viewing a user at `/view/[userId]`, trades and swaps are read-only.

## Admin screens

- **/manage/trades:** open trades first (user, instrument, direction, stake, leverage, entry, live P&L, time left), then recently closed. Actions: "Close at live price" on any trade; "Close with result" on demo trades only (amount, reason). The Manage navigation shows the open-trade count.
- Every action goes through `runAdminAction`, calls `assertAdmin`, writes the audit log and sends the notification in the same transaction as the change.

## Safety and errors

- The user and actor always come from the session; the mode comes from the active account, never the form.
- Typed errors surface as friendly messages: price unavailable, insufficient balance, below the minimum, trading locked, too many open trades, trade already closed, results only on demo accounts.
- Funds for a trade move only through the open, close and swap functions.
- Admin pages call their own admin check; the page-guard test covers the new pages and the authorization matrix covers the new admin functions.
- The cron endpoint fails closed: no or wrong secret returns 401 and does nothing.
- The chart widget is the only third-party script; it is loaded only on `/trade`.

## Testing

- **Unit:** P&L math (both directions, clamp at −stake, 100x, tiny prices), TP/SL first-touch scanning and the stop-loss-wins tie, expiry price selection from candles, validation of TP/SL sides, Convert rounding, the Binance response parsing with recorded fixtures (including a malformed and an empty response), stale-price rules.
- **DB:** opening a trade locks exactly the stake and refuses insufficient funds, trading locked and suspended users; close credits exactly stake plus P&L and never less than zero; a loss at 100x is capped at the stake; two simultaneous closes (system and admin, or two admins) settle once and the loser gets "already closed"; take-profit beats expiry when touched first; idempotent replay of an open; the admin result is refused on a REAL account and accepted on DEMO with audit, notification and the `simulated` flag; Convert posts both legs with the correct rounded amounts and refuses a stale price and a stock; the authorization matrix for every new admin function; the cron endpoint refuses a wrong secret.
- **e2e (stub feed):** Markets tabs, search and star; open a trade, see it in Open and the locked amount on Assets; close it now and see the profit or loss in the balance; an admin closes a demo trade with a result and the user sees it tagged "Simulated"; the admin cannot offer a result on a real-account trade; Convert between two assets and the Swaps tab; trading lock blocks the ticket; the demo banner.
- Existing gates stay green: typecheck, lint, unit, DB, build, e2e.

## Assumptions to confirm

- A leverage slider that starts at 0x in the reference starts at 1x here (0x has no meaning).
- Forex pairs are priced from Binance's USDT-quoted pairs, so they can differ slightly from interbank spot rates; the screen says so.
- Stocks show on Markets but are not tradable until a stock feed key is added later.
