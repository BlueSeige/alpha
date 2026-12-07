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
    const tickers = await feed.tickers(["BTCUSDT", "ETHUSDT", "BADUSDT", "NOPCTUSDT"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].startsWith(`${BINANCE_HOSTS[0]}/api/v3/ticker/24hr?symbols=`)).toBe(true);
    expect(decodeURIComponent(calls[0])).toContain('["BTCUSDT","ETHUSDT","BADUSDT","NOPCTUSDT"]');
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
    expect(calls).toHaveLength(1);
  });

  it("falls back to the second host on a network error, a timeout, 451 or a 5xx", async () => {
    for (const first of [
      new TypeError("fetch failed"),
      json({}, 451),
      json({}, 503),
      json({}, 429),
      json({}, 403),
      json({}, 401),
      json({}, 404),
      new Response("<html>maintenance</html>", { status: 200 }),
    ]) {
      const { fn, calls } = fakeFetch((url) => (url.startsWith(BINANCE_HOSTS[0]) ? first : json(ticker24hr)));
      const tickers = await createBinanceFeed(fn).tickers(["BTCUSDT"]);
      expect(tickers.get("BTCUSDT")?.price.toFixed()).toBe("50000.01");
      expect(calls[1].startsWith(BINANCE_HOSTS[1])).toBe(true);
    }
  });

  it("tries the second host when the first answers 200 with a page that is not JSON", async () => {
    const { fn, calls } = fakeFetch((url) => (url.startsWith(BINANCE_HOSTS[0]) ? new Response("<html>cdn</html>", { status: 200 }) : json(ticker24hr)));
    const tickers = await createBinanceFeed(fn).tickers(["BTCUSDT"]);
    expect(tickers.get("BTCUSDT")?.price.toFixed()).toBe("50000.01");
    expect(calls).toHaveLength(2);
    expect(calls[0].startsWith(BINANCE_HOSTS[0])).toBe(true);
    expect(calls[1].startsWith(BINANCE_HOSTS[1])).toBe(true);
  });

  it("gives up on a host that never answers, tries the next one, and throws FeedError when both hang", async () => {
    const calls: string[] = [];
    const hangs = (answerFor: (url: string) => Response | null) =>
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(url);
        const answer = answerFor(url);
        if (answer) return answer;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")));
        });
      }) as typeof fetch;
    const viaSecond = await createBinanceFeed(hangs((url) => (url.startsWith(BINANCE_HOSTS[0]) ? null : json(ticker24hr))), 20).tickers(["BTCUSDT"]);
    expect(viaSecond.get("BTCUSDT")?.price.toFixed()).toBe("50000.01");
    expect(calls.map((url) => url.startsWith(BINANCE_HOSTS[0]))).toEqual([true, false]);
    await expect(createBinanceFeed(hangs(() => null), 20).tickers(["BTCUSDT"])).rejects.toThrow(FeedError);
  });

  it("splits a long list into batches of at most 100 symbols", async () => {
    const symbols = Array.from({ length: 250 }, (_, i) => `A${String(i).padStart(3, "0")}USDT`);
    const { fn, calls } = fakeFetch(() => json([]));
    await createBinanceFeed(fn).tickers(symbols);
    const sizes = calls.map((url) => (JSON.parse(new URL(url).searchParams.get("symbols") ?? "[]") as string[]).length);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it("keeps the symbols that answered when another one fails on both hosts, and treats an unknown one as absent", async () => {
    const { fn } = fakeFetch((url) => {
      if (url.includes("symbols=")) return json(invalidSymbol, 400);
      if (url.includes("symbol=EURUSDT")) return json(tickerEur);
      if (url.includes("symbol=FLAKYUSDT")) return json({}, 429);
      return json(invalidSymbol, 400);
    });
    const tickers = await createBinanceFeed(fn).tickers(["EURUSDT", "FLAKYUSDT", "GBPUSDT"]);
    expect([...tickers.keys()]).toEqual(["EURUSDT"]);
  });

  it("throws FeedError when the per-symbol retry gets nothing and at least one symbol failed", async () => {
    const { fn } = fakeFetch((url) => (url.includes("symbols=") ? json(invalidSymbol, 400) : json({}, 429)));
    await expect(createBinanceFeed(fn).tickers(["EURUSDT", "GBPUSDT"])).rejects.toThrow(FeedError);
    const mixed = fakeFetch((url) => (url.includes("symbols=") ? json(invalidSymbol, 400) : url.includes("symbol=FLAKYUSDT") ? json({}, 429) : json(invalidSymbol, 400)));
    await expect(createBinanceFeed(mixed.fn).tickers(["FLAKYUSDT", "GBPUSDT"])).rejects.toThrow(FeedError);
  });

  it("returns an empty map when every symbol is simply unknown", async () => {
    const { fn } = fakeFetch(() => json(invalidSymbol, 400));
    expect((await createBinanceFeed(fn).tickers(["GBPUSDT", "XYZUSDT"])).size).toBe(0);
  });

  it("asks at most 5 symbols at a time in the per-symbol retry", async () => {
    let inFlight = 0;
    let peak = 0;
    const fn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("symbols=")) return json(invalidSymbol, 400);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      return json(invalidSymbol, 400);
    }) as typeof fetch;
    const symbols = Array.from({ length: 12 }, (_, i) => `B${String(i).padStart(2, "0")}USDT`);
    await createBinanceFeed(fn).tickers(symbols);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(5);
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
    expect(candles[0].open.toFixed()).toBe("50000");
    expect(candles[0].close.toFixed()).toBe("50100");
    expect(candles[1].open.toFixed()).toBe("50100");
    expect(candles[1].close.toFixed()).toBe("50550");
    expect(candles[1].high.toFixed()).toBe("50600");
    expect(candles[1].low.toFixed()).toBe("50050");
  });

  it("asks for 1s candles with the 1s interval, an inclusive end one millisecond before the window end and the page limit", async () => {
    const { fn, calls } = fakeFetch(() => json([[T0, "1", "2", "0.5", "1.5", "0", T0 + 999, "0", 0, "0", "0", "0"]]));
    const candles = await createBinanceFeed(fn).candles("BTCUSDT", "1s", T0, T0 + 1_000);
    expect(calls[0]).toContain(`/api/v3/klines?symbol=BTCUSDT&interval=1s&startTime=${T0}&endTime=${T0 + 999}&limit=1000`);
    expect(candles).toHaveLength(1);
  });

  it("falls back to the second host for candles", async () => {
    for (const first of [new TypeError("fetch failed"), json({}, 503), json({}, 403), new Response("<html>cdn</html>", { status: 200 })]) {
      const { fn, calls } = fakeFetch((url) => (url.startsWith(BINANCE_HOSTS[0]) ? first : json(klines1m)));
      const candles = await createBinanceFeed(fn).candles("BTCUSDT", "1m", T0, T0 + 120_000);
      expect(candles).toHaveLength(2);
      expect(calls[1].startsWith(BINANCE_HOSTS[1])).toBe(true);
    }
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

  it("refuses an empty, reversed or non-finite window instead of answering with an empty list", async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    const feed = createBinanceFeed(fn);
    for (const [start, end] of [[T0, T0], [T0 + 1_000, T0], [Number.NaN, T0], [T0, Number.NaN], [T0, Number.POSITIVE_INFINITY]]) {
      await expect(feed.candles("BTCUSDT", "1s", start, end), `${start}..${end}`).rejects.toThrow(FeedError);
    }
    expect(calls).toHaveLength(0);
  });

  it("returns an empty list when the feed has no candles in a valid window, after asking one host", async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    expect(await createBinanceFeed(fn).candles("BTCUSDT", "1m", T0, T0 + 60_000)).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
