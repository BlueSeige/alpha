const DEFAULT_PATH = "/dashboard";
const AUTH_PATHS = ["/login", "/register"];

/** Returns `next` only if it is a same-site absolute path; otherwise the dashboard. Prevents open redirects. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next) return DEFAULT_PATH;
  // Browsers strip tabs/newlines and treat "\" like "/", so "/\t/evil.com" and "/\evil.com" mean "//evil.com".
  if (/[\u0000-\u001f\u007f]/.test(next)) return DEFAULT_PATH;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return DEFAULT_PATH;
  const pathname = next.split(/[?#]/)[0];
  if (AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return DEFAULT_PATH;
  return next;
}
