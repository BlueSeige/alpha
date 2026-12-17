import { ValidationError } from "@/lib/ledger/errors";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { myThreads, sendUserMessage } from "@/lib/support";

/** Polled by the chat widget while it is open; POST carries a new user message. */
export async function GET() {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return Response.json({ error: "Sign in required" }, { status: 401 });
  return Response.json({ threads: await myThreads(prisma, user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return Response.json({ error: "Sign in required" }, { status: 401 });
  let payload: { body?: unknown };
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "The request must be JSON" }, { status: 400 });
  }
  try {
    const result = await sendUserMessage(prisma, { userId: user.id, body: String(payload.body ?? "") });
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ValidationError) return Response.json({ error: error.message }, { status: 422 });
    throw error;
  }
}