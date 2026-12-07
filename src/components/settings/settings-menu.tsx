import {
  BadgeCheck,
  ChevronRight,
  CircleMinus,
  CirclePlus,
  Copy,
  Cpu,
  CreditCard,
  Crown,
  KeyRound,
  Settings,
  UserRound,
  UserRoundCheck,
  UserRoundCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { UserAvatar } from "@/components/shell/user-avatar";
import { ADMIN_SETTINGS_LINKS, SETTINGS_MENU, type SettingsItem } from "@/lib/settings/labels";
import { fullName, showVerifiedBadge } from "@/lib/user-display";
import type { SessionUser } from "@/lib/session";

const ICONS: Record<string, LucideIcon> = {
  payments: Wallet,
  verification: UserRoundCheck,
  personal: UserRound,
  security: KeyRound,
  account: UserRoundCog,
  general: Settings,
  deposit: CirclePlus,
  withdrawal: CircleMinus,
  "copy-experts": Copy,
  mining: Cpu,
  referrals: Users,
  cards: CreditCard,
  levels: Crown,
};

function Row({ item }: { item: SettingsItem }) {
  const Icon = ICONS[item.id] ?? Settings;
  return (
    <li>
      <Link
        href={item.href}
        data-testid={`settings-item-${item.id}`}
        className="group flex items-center gap-4 rounded-xl bg-card px-4 py-3 transition-colors hover:bg-secondary"
      >
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{item.label}</span>
          <span className="block truncate text-sm text-muted-foreground">{item.description}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </Link>
    </li>
  );
}

function Section({ title, items }: { title: string | null; items: SettingsItem[] }) {
  return (
    <section className="space-y-2">
      {title && <h2 className="px-1 pt-3 text-sm font-semibold">{title}</h2>}
      <ul className="space-y-2">
        {items.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

/** The Settings menu, laid out as the right-hand panel list of the reference but rendered as a normal route. */
export function SettingsMenu({ user, isAdmin }: { user: Pick<SessionUser, "firstName" | "lastName" | "email" | "verificationStatus">; isAdmin: boolean }) {
  const verified = showVerifiedBadge(user.verificationStatus);
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <div className="flex items-center gap-4 py-2">
        <UserAvatar firstName={user.firstName} lastName={user.lastName} verified={false} className="size-12" />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{fullName(user)}</span>
            {verified && <BadgeCheck data-testid="settings-verified" aria-label="Verified" className="size-4 shrink-0 text-primary" />}
          </p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>
      {SETTINGS_MENU.map((section) => (
        <Section key={section.title ?? "top"} title={section.title} items={section.items} />
      ))}
      {isAdmin && <Section title="Admin" items={ADMIN_SETTINGS_LINKS} />}
    </div>
  );
}
