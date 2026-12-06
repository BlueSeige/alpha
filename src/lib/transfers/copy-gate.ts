/**
 * The deposit dialog's Continue stays disabled until the user has copied where to send the money. This is a usability step,
 * not a security control: the server never relies on it. A gate remembers WHICH selection was copied, so changing the token,
 * network, country or provider locks it again without any reset code.
 */
export type CopyGate = { copiedFor: string | null };

export const LOCKED: CopyGate = { copiedFor: null };
export const markCopied = (key: string | null): CopyGate => ({ copiedFor: key });
export const isUnlocked = (gate: CopyGate, key: string | null): boolean => key !== null && gate.copiedFor === key;

/** The outcome of the last copy click, tied to the value it was for. */
export type CopyAttempt = { value: string; ok: boolean } | null;

/** "copied" or "failed" only while the value on screen is the one that was copied; any other value is "idle" again. */
export const copyStatus = (attempt: CopyAttempt, value: string): "idle" | "copied" | "failed" =>
  attempt === null || attempt.value !== value ? "idle" : attempt.ok ? "copied" : "failed";

/** Resolves false (never throws) when the browser has no clipboard access. The caller still counts the click and asks the user to copy by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
