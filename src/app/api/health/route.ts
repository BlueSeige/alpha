import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** For uptime checks. 200 when the app and its database answer, 503 when the database does not. Reveals nothing else. */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error("[health] database check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
