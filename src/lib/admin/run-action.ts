import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { requireAdmin, type SessionUser } from "@/lib/session";

/**
 * Wraps a server action: the admin check happens first and outside the try, so its redirect or 403 propagates.
 * Known errors become a message for the form; anything else is logged and shown as a generic failure.
 */
export async function runAdminAction(fn: (admin: SessionUser) => Promise<string>): Promise<ActionResult> {
  const admin = await requireAdmin();
  let message: string;
  try {
    message = await fn(admin);
  } catch (error) {
    const friendly = toActionError(error);
    if (friendly) return { ok: false, error: friendly };
    console.error("[admin] action failed", error);
    // The failure may have happened after part of the work was done (for example after an email was sent), so do not promise otherwise.
    return { ok: false, error: "Something went wrong. Check the audit log before trying again." };
  }
  // The change has committed. A failed cache refresh must not turn that into a reported failure.
  try {
    revalidatePath("/manage", "layout");
  } catch (error) {
    console.error("[admin] could not refresh the cache", error);
  }
  return { ok: true, message };
}
