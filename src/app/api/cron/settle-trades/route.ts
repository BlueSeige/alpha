import { prisma } from "@/lib/db";
import { settleMatured } from "@/lib/earn/settle";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { isCronAuthorized } from "@/lib/trades/cron-auth";
import { settleDue } from "@/lib/trades/settle";

/** Called by Vercel (vercel.json). Settles expired trades, touched take-profits and stop-losses, and matured earn positions. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const feed = getFeed();
  await refreshQuotes(prisma, feed);
  const result = await settleDue(prisma, feed, { limit: 100 });
  // Earn maturity pays from the same route (no second cron). A failure here must never hide the trade result.
  let earn: Awaited<ReturnType<typeof settleMatured>> | null = null;
  try {
    earn = await settleMatured(prisma, { limit: 100 });
  } catch (error) {
    console.error("[cron] earn settlement failed", error);
  }
  const body = earn && earn.checked > 0 ? { ...result, earn } : result;
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
