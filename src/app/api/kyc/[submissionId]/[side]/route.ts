import { prisma } from "@/lib/db";
import { readKycDocument } from "@/lib/kyc/review";
import { NotFoundError } from "@/lib/ledger/errors";
import { getSessionUser } from "@/lib/session";

/** An identity document, for its owner or an admin. The type was verified from the file's bytes when it was uploaded. */
export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string; side: string }> }) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return new Response("Sign in required", { status: 401 });
  const { submissionId, side } = await params;
  try {
    const doc = await readKycDocument(prisma, user.id, submissionId, side);
    return new Response(doc.data, {
      headers: {
        "Content-Type": doc.contentType,
        "Content-Length": String(doc.size),
        "Content-Disposition": `inline; filename="${doc.name}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
}
