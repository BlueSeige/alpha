import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { requireAdmin, type SessionUser } from "@/lib/session";

/**
 * Wraps a server action: the admin check happens first and outside the try, so its redirect or 403 propagates.
 * Known errors become a message for the form; anything else is logged and shown as a generic failure.
 */
export async function runAdminAction(fn: (admin: SessionUser) => Promise<string>): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const message = await fn(admin);
    revalidatePath("/manage", "layout");
    return { ok: true, message };
  } catch (error) {
    const friendly = toActionError(error);
    if (friendly) return { ok: false, error: friendly };
    console.error("[admin] action failed", error);
    return { ok: false, error: "Something went wrong. Nothing was changed." };
  }
}
