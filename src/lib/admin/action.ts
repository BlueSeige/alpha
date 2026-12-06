import { ZodError } from "zod";
import { LedgerError } from "@/lib/ledger/errors";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

/** A message that is safe to show an admin, or null for an unexpected error (which must be logged, never shown). */
export function toActionError(error: unknown): string | null {
  if (error instanceof LedgerError) return error.message;
  if (error instanceof ZodError) return error.issues[0]?.message ?? "Invalid input";
  return null;
}
