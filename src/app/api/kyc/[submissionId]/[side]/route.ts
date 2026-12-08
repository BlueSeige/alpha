import { prisma } from "@/lib/db";
import { readKycDocument } from "@/lib/kyc/review";
import { NotFoundError } from "@/lib/ledger/errors";
import { isAdmin } from "@/lib/roles";
import { adminTwoFactorRequired, getSessionUser } from "@/lib/session";

/** An identity document, for its owner or an admin. The type was verified from the file's bytes when it was uploaded. */
export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string; side: string }> }) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return new Response("Sign in required", { status: 401 });
  // The same gate as requireAdmin: with ADMIN_REQUIRE_2FA on, an admin without two-factor has no admin access (a 403 here, not a redirect).
  if (isAdmin(user.role) && adminTwoFactorRequired() && !user.twoFactorEnabled) return new Response("Two-factor authentication required", { status: 403 });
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
