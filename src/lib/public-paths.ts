const PUBLIC_PREFIXES = ["/login", "/register", "/reset-password", "/api/cron", "/api/health"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
