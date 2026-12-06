import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { requireUser, type SessionUser } from "@/lib/session";

/**
 * The user-side twin of runAdminAction. The user comes from the session, never from the form. Known errors become a message
 * for the form; anything else is logged and shown generically. The form keeps its idempotency key after a failure, so a retry is safe.
 */
export async function runUserAction(fn: (user: SessionUser) => Promise<string>): Promise<ActionResult> {
  const user = await requireUser();
  let message: string;
  try {
    message = await fn(user);
  } catch (error) {
    const friendly = toActionError(error);
    if (friendly) return { ok: false, error: friendly };
    console.error("[transfers] action failed", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  try {
    revalidatePath("/", "layout");
  } catch (error) {
    console.error("[transfers] could not refresh the cache", error);
  }
  return { ok: true, message };
}
