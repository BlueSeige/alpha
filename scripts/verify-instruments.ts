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
  const forexFeeds = new Set(INSTRUMENTS.filter((i) => i.category === "FOREX").map((i) => i.feedSymbol));
  for (const asset of CATALOG) {
    if (asset.kind !== "FIAT" || asset.symbol === "USD") continue;
    for (const pair of [`${asset.symbol}USDT`, `USDT${asset.symbol}`]) {
      const listed = trading.has(pair);
      const note = listed ? (forexFeeds.has(pair) ? "listed, in FOREX" : "listed, NOT in FOREX (add it)") : "not listed";
      console.log(`FOREX   ${pair.padEnd(8)} ${note}`);
    }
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
