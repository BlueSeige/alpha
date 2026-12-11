import type { InstrumentCategory } from "../../src/generated/prisma/enums";
import { CATALOG } from "./assets";

export type InstrumentEntry = {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  /** The catalog asset this instrument prices (crypto, stocks, the base currency of a forex pair), or null. */
  assetSymbol: string | null;
  /** The Binance symbol, or null when there is no feed and the platform's own price generator quotes it. */
  feedSymbol: string | null;
  /** True when the feed quotes units of the asset per USD, so the price must be inverted. */
  invert: boolean;
  /** Anchor price for a feedless instrument with no catalog asset (commodities). The platform's price generator moves it around this. */
  basePrice?: string;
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
 * Forex pairs against the US dollar, priced in USD. The four with a Binance USDT pair take their price from the feed
 * (recorded from `pnpm markets:verify` on 2026-12-08: EURUSDT is quoted in USDT per euro; ZAR, TRY and BRL are only listed as
 * USDTZAR, USDTTRY and USDTBRL, units per USDT, so their prices are inverted). The rest have no Binance pair and are quoted by
 * the platform's own price generator, anchored on the catalog rate of the base currency.
 */
export const FOREX: InstrumentEntry[] = [
  { symbol: "EURUSD", name: "Euro / US Dollar", category: "FOREX", assetSymbol: "EUR", feedSymbol: "EURUSDT", invert: false },
  { symbol: "ZARUSD", name: "South African Rand / US Dollar", category: "FOREX", assetSymbol: "ZAR", feedSymbol: "USDTZAR", invert: true },
  { symbol: "TRYUSD", name: "Turkish Lira / US Dollar", category: "FOREX", assetSymbol: "TRY", feedSymbol: "USDTTRY", invert: true },
  { symbol: "BRLUSD", name: "Brazilian Real / US Dollar", category: "FOREX", assetSymbol: "BRL", feedSymbol: "USDTBRL", invert: true },
  { symbol: "GBPUSD", name: "British Pound / US Dollar", category: "FOREX", assetSymbol: "GBP", feedSymbol: null, invert: false },
  { symbol: "AUDUSD", name: "Australian Dollar / US Dollar", category: "FOREX", assetSymbol: "AUD", feedSymbol: null, invert: false },
  { symbol: "JPYUSD", name: "Japanese Yen / US Dollar", category: "FOREX", assetSymbol: "JPY", feedSymbol: null, invert: false },
  { symbol: "CHFUSD", name: "Swiss Franc / US Dollar", category: "FOREX", assetSymbol: "CHF", feedSymbol: null, invert: false },
  { symbol: "CADUSD", name: "Canadian Dollar / US Dollar", category: "FOREX", assetSymbol: "CAD", feedSymbol: null, invert: false },
  { symbol: "CNYUSD", name: "Chinese Yuan / US Dollar", category: "FOREX", assetSymbol: "CNY", feedSymbol: null, invert: false },
  { symbol: "INRUSD", name: "Indian Rupee / US Dollar", category: "FOREX", assetSymbol: "INR", feedSymbol: null, invert: false },
  { symbol: "RUBUSD", name: "Russian Ruble / US Dollar", category: "FOREX", assetSymbol: "RUB", feedSymbol: null, invert: false },
];

/**
 * Commodities. Gold is priced from PAX Gold on Binance (one token is one fine troy ounce); the rest are quoted by the
 * platform's own price generator around their anchor price. There are no commodity assets in the catalog.
 */
export const COMMODITIES: InstrumentEntry[] = [
  { symbol: "XAU", name: "Gold", category: "COMMODITY", assetSymbol: null, feedSymbol: "PAXGUSDT", invert: false },
  { symbol: "XAG", name: "Silver", category: "COMMODITY", assetSymbol: null, feedSymbol: null, invert: false, basePrice: "36.50" },
  { symbol: "XPT", name: "Platinum", category: "COMMODITY", assetSymbol: null, feedSymbol: null, invert: false, basePrice: "1040.00" },
  { symbol: "WTI", name: "Crude Oil", category: "COMMODITY", assetSymbol: null, feedSymbol: null, invert: false, basePrice: "78.50" },
  { symbol: "NG", name: "Natural Gas", category: "COMMODITY", assetSymbol: null, feedSymbol: null, invert: false, basePrice: "2.85" },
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
