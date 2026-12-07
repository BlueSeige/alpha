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
 * Recorded from `pnpm markets:verify` on 2026-12-07; re-run it before editing. RNDR trades on Binance as RENDER and MATIC as POL.
 * Catalog crypto not listed here (for example ANC, BORING, XMR, CRO, OKB, TON) are not on Binance against USDT and have no market.
 */
export const LISTED_CRYPTO: Record<string, string> = {
  BTC: "BTCUSDT", ETH: "ETHUSDT", SOL: "SOLUSDT", XRP: "XRPUSDT", DOGE: "DOGEUSDT", ADA: "ADAUSDT", TRX: "TRXUSDT",
  LINK: "LINKUSDT", AVAX: "AVAXUSDT", XLM: "XLMUSDT", DOT: "DOTUSDT", BCH: "BCHUSDT", LTC: "LTCUSDT",
  SHIB: "SHIBUSDT", PEPE: "PEPEUSDT", UNI: "UNIUSDT", AAVE: "AAVEUSDT", ICP: "ICPUSDT", ETC: "ETCUSDT", HBAR: "HBARUSDT",
  FET: "FETUSDT", RNDR: "RENDERUSDT", OP: "OPUSDT", VET: "VETUSDT", ALGO: "ALGOUSDT", APE: "APEUSDT", AXS: "AXSUSDT",
  MANA: "MANAUSDT", GRT: "GRTUSDT", SUSHI: "SUSHIUSDT", QNT: "QNTUSDT", XTZ: "XTZUSDT", ZEC: "ZECUSDT", DASH: "DASHUSDT",
  GMT: "GMTUSDT", MATIC: "POLUSDT", USDC: "USDCUSDT", NEXO: "NEXOUSDT", OGN: "OGNUSDT", SFP: "SFPUSDT",
};

/**
 * Forex pairs Binance lists against USDT whose fiat is in the catalog, priced in USD. Recorded from `pnpm markets:verify` on 2026-12-08.
 * EURUSDT is quoted in USDT per euro. ZAR, TRY and BRL are only listed as USDTZAR, USDTTRY and USDTBRL (units per USDT), so their prices are inverted.
 * GBP, AUD, JPY, CHF, CAD, CNY, INR and RUB have no USDT pair on Binance.
 */
export const FOREX: InstrumentEntry[] = [
  { symbol: "EURUSD", name: "Euro / US Dollar", category: "FOREX", assetSymbol: "EUR", feedSymbol: "EURUSDT", invert: false },
  { symbol: "ZARUSD", name: "South African Rand / US Dollar", category: "FOREX", assetSymbol: "ZAR", feedSymbol: "USDTZAR", invert: true },
  { symbol: "TRYUSD", name: "Turkish Lira / US Dollar", category: "FOREX", assetSymbol: "TRY", feedSymbol: "USDTTRY", invert: true },
  { symbol: "BRLUSD", name: "Brazilian Real / US Dollar", category: "FOREX", assetSymbol: "BRL", feedSymbol: "USDTBRL", invert: true },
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
