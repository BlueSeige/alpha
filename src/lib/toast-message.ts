// Browser-safe and free of any UI import, so it is unit-testable. Turns one server message into a toast title plus an optional description.

export type ToastText = { title: string; description?: string };

const stripDot = (text: string) => text.replace(/\.+$/, "").trim();

/**
 * "Trade T-1 opened. 5 trades closed." becomes title "Trade T-1 opened" and description "5 trades closed.".
 * A single sentence is the title on its own. Long first sentences stay whole (a title is allowed to be a short sentence).
 */
export function splitMessage(message: string): ToastText {
  const text = message.trim();
  const cut = text.search(/[.!?]\s+\S/);
  if (cut === -1) return { title: stripDot(text) };
  return { title: stripDot(text.slice(0, cut + 1)), description: text.slice(cut + 1).trim() };
}

type TwoFactorFailure = { status?: number; /** The same code was already sent (and refused) during this sign-in. */ repeated?: boolean };

/** Wrong, reused or rate-limited sign-in codes get a plain, specific message instead of whatever (or nothing) the auth server sent. */
export function twoFactorErrorText(raw: string | undefined | null, backup: boolean, failure: TwoFactorFailure = {}): string {
  const text = (raw ?? "").toLowerCase();
  if (failure.status === 429 || /too many|rate limit/.test(text)) return "Too many attempts. Wait a few seconds, then try again with the newest code.";
  if (backup) return "That backup code is not valid or was already used. Try another one.";
  if (failure.repeated || /used|replay|already/.test(text)) return "That code was already used. Wait for the next one.";
  if (/expired|session|cookie/.test(text)) return "Your sign-in session expired. Go back to log in and start again.";
  return "That code is not correct. Check your authenticator app and try again.";
}
