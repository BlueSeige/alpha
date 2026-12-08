/** "/" is the public homepage; everything else is matched by prefix. */
const PUBLIC_PREFIXES = ["/login", "/register", "/reset-password", "/api/cron", "/api/health", "/api/earn/image"];

export function isPublicPath(pathname: string): boolean {
  return pathname === "/" || PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
