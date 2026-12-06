import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/ledger/errors";
import { getSessionUser } from "@/lib/session";
import { readProof } from "@/lib/transfers/queue";

/** A payment proof, for its owner or an admin. The type was verified from the file's bytes when it was uploaded. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  try {
    const proof = await readProof(prisma, user.id, id);
    return new Response(proof.data, {
      headers: {
        "Content-Type": proof.contentType,
        "Content-Length": String(proof.size),
        "Content-Disposition": `inline; filename="${proof.name}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
}
