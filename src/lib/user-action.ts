import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { assertRateLimit } from "@/lib/rate-limit";
import { requireUser, type SessionUser } from "@/lib/session";

const ACTIONS_PER_MINUTE = 60;

/** 60 actions a minute per user. The limiter loads the database lazily and fails open: a limiter problem never blocks an action. */
async function limitActions(userId: string): Promise<void> {
  let db;
  try {
    db = (await import("@/lib/db")).prisma;
  } catch (error) {
    console.error("[rate-limit] database unavailable, allowing the action", error);
    return;
  }
  await assertRateLimit(db, `action:${userId}`, ACTIONS_PER_MINUTE, 60);
}

/**
 * The user-side twin of runAdminAction. The user comes from the session, never from the form. Known errors become a message
 * for the form; anything else is logged and shown generically. The form keeps its idempotency key after a failure, so a retry is safe.
 */
export async function runUserAction(fn: (user: SessionUser) => Promise<string>): Promise<ActionResult> {
  const user = await requireUser();
  let message: string;
  try {
    await limitActions(user.id);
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
