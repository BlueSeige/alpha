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
