import { readNotificationAttachment } from "@/lib/admin/notify";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/ledger/errors";
import { adminTwoFactorRequired, getSessionUser } from "@/lib/session";
import { isAdmin } from "@/lib/roles";

/** A notification attachment, for its owner or an admin. Every attachment the console sends is a PDF. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return new Response("Sign in required", { status: 401 });
  // The same gate as requireAdmin: with ADMIN_REQUIRE_2FA on, an admin without two-factor has no admin access (a 403 here, not a redirect).
  if (isAdmin(user.role) && adminTwoFactorRequired() && !user.twoFactorEnabled) return new Response("Two-factor authentication required", { status: 403 });
  const { id } = await params;
  try {
    const attachment = await readNotificationAttachment(prisma, user.id, id);
    return new Response(Buffer.from(attachment.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(attachment.bytes.byteLength),
        "Content-Disposition": `attachment; filename="${attachment.name}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
}