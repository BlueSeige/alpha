import {
  Building2,
  ChartPie,
  CircleMinus,
  CirclePlus,
  Coins,
  Copy,
  Cpu,
  CreditCard,
  House,
  Link2,
  Server,
  Settings,
  Snowflake,
  Sprout,
  TrendingUp,
  Users,
  Wallet,
  Wifi,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { isAdmin, type Role } from "@/lib/roles";

export type NavLink = { kind: "link"; label: string; href: string; icon: LucideIcon };
export type NavGroup = { kind: "group"; id: string; label: string; items: NavLink[] };
export type NavEntry = NavLink | NavGroup;

const link = (label: string, href: string, icon: LucideIcon): NavLink => ({
  kind: "link",
  label,
  href,
  icon,
});

export function buildNav(role: Role): NavEntry[] {
  const entries: NavEntry[] = [
    link("Dashboard", "/dashboard", House),
    link("Deposit", "/deposit", CirclePlus),
    link("Withdraw", "/withdraw", CircleMinus),
    link("Assets", "/assets", Wallet),
    link("Settings", "/settings", Settings),
    {
      kind: "group",
      id: "services",
      label: "Services",
      items: [
        link("Cold Storage", "/services/cold-storage", Snowflake),
        link("Cards", "/services/cards", CreditCard),
        link("Subscribe", "/services/subscribe", Server),
        link("Signals", "/services/signals", Wifi),
        link("Connect wallet", "/services/connect-wallet", Link2),
      ],
    },
    {
      kind: "group",
      id: "earn",
      label: "Earn",
      items: [
        link("Investing", "/earn/investing", Sprout),
        link("Copy trading", "/earn/copy-trading", Copy),
        link("Mining", "/earn/mining", Cpu),
        link("Real Estate", "/earn/real-estate", Building2),
        link("Stake", "/earn/stake", Coins),
        link("Referrals", "/earn/referrals", Users),
      ],
    },
    {
      kind: "group",
      id: "trade",
      label: "Trade",
      items: [link("Markets", "/markets", ChartPie), link("Trade", "/trade", TrendingUp)],
    },
  ];
  if (isAdmin(role)) entries.push(link("Manage", "/manage", Wrench));
  return entries;
}

export function flattenNav(entries: NavEntry[]): NavLink[] {
  return entries.flatMap((entry) => (entry.kind === "link" ? [entry] : entry.items));
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Most specific nav link for a path. Uses the admin nav so titles work for every role. */
export function findNavLink(pathname: string): NavLink | undefined {
  return flattenNav(buildNav("ADMIN"))
    .filter((l) => isActivePath(pathname, l.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export function titleForPath(pathname: string): string {
  const match = findNavLink(pathname);
  if (match) return match.label;
  if (isActivePath(pathname, "/notifications")) return "Notifications";
  // Every real page in the shell has a nav link (or is the notifications page), so anything else is the 404 inside the shell.
  return pathname === "/" ? "Dashboard" : "Page not found";
}
