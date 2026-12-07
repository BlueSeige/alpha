import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { getAccountMode } from "@/lib/mode-server";
import { getSessionUser } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";
import { pricePayload } from "@/lib/trades/queries";
import { settleUserLazily } from "@/lib/trades/settle";

/**
 * Polled by Markets and Trade every few seconds while visible. Also the moment a user's due trades are settled lazily. In
 * Simulation mode the feed is the simulation feed: refreshQuotes does nothing and nothing reaches the network.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return Response.json({ error: "Sign in required" }, { status: 401 });
  const feed = getFeed();
  await refreshQuotes(prisma, feed);
  await settleUserLazily(prisma, feed, user.id);
  const payload = await pricePayload(prisma, user.id, await getAccountMode());
  return Response.json({ feed: feed.name, simulation: isSimulation(), ...payload }, { headers: { "Cache-Control": "private, no-store" } });
}
