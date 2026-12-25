// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
  { code: "bg", label: "Български" },
  { code: "bn", label: "বাংলা" },
  { code: "ca", label: "Català" },
  { code: "cs", label: "Čeština" },
  { code: "da", label: "Dansk" },
  { code: "de", label: "Deutsch" },
  { code: "el", label: "Ελληνικά" },
  { code: "es", label: "Español" },
  { code: "et", label: "Eesti" },
  { code: "fa", label: "فارسی" },
  { code: "fi", label: "Suomi" },
  { code: "fil", label: "Filipino" },
  { code: "fr", label: "Français" },
  { code: "gl", label: "Galego" },
  { code: "he", label: "עברית" },
  { code: "hi", label: "हिन्दी" },
  { code: "hr", label: "Hrvatski" },
  { code: "hu", label: "Magyar" },
  { code: "hy", label: "Հայերեն" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" },
  { code: "ka", label: "ქართული" },
  { code: "ko", label: "한국어" },
  { code: "lt", label: "Lietuvių" },
  { code: "lv", label: "Latviešu" },
  { code: "ms", label: "Bahasa Melayu" },
  { code: "nl", label: "Nederlands" },
  { code: "no", label: "Norsk" },
  { code: "pl", label: "Polski" },
  { code: "pt", label: "Português" },
  { code: "ro", label: "Română" },
  { code: "ru", label: "Русский" },
  { code: "sk", label: "Slovenčina" },
  { code: "sl", label: "Slovenščina" },
  { code: "sq", label: "Shqip" },
  { code: "sr", label: "Српски" },
  { code: "sv", label: "Svenska" },
  { code: "sw", label: "Kiswahili" },
  { code: "ta", label: "தமிழ்" },
  { code: "te", label: "తెలుగు" },
  { code: "th", label: "ไทย" },
  { code: "tr", label: "Türkçe" },
  { code: "uk", label: "Українська" },
  { code: "ur", label: "اردو" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "zh", label: "中文（简体）" },
] as const;
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);

export type SettingsItem = { id: string; label: string; description: string; href: string };
export type SettingsSection = { title: string | null; items: SettingsItem[] };

/** The user-facing sections of /settings. "Payments" has no heading, as in the reference layout. */
export const SETTINGS_MENU: SettingsSection[] = [
  {
    title: null,
    items: [{ id: "payments", label: "Payments", description: "Deposit and Withdraw", href: "/deposit" }],
  },
  {
    title: "Profile",
    items: [
      { id: "verification", label: "Verification", description: "Verification and confirmation of identity", href: "/settings/verification" },
      { id: "personal", label: "Personal", description: "Your personal information", href: "/settings/personal" },
      { id: "security", label: "Security", description: "Email, password and 2FA", href: "/settings/security" },
    ],
  },
  {
    title: "Setup",
    items: [{ id: "account", label: "Account", description: "Language, currency and account", href: "/settings/account" }],
  },
];

/** The administrator shortcuts of /settings. "Add crypto", "Interface" and "Developer" are intentionally not built. */
export const ADMIN_SETTINGS_LINKS: SettingsItem[] = [
  { id: "general", label: "General", description: "Manage general admin settings", href: "/manage/users" },
  { id: "deposit", label: "Deposit", description: "Manage deposit settings", href: "/manage/wallets" },
  { id: "withdrawal", label: "Withdrawal", description: "Manage withdrawal settings", href: "/manage/withdrawals" },
  { id: "copy-experts", label: "Copy Experts", description: "Manage copy expert settings", href: "/manage/earn?kind=COPY" },
  { id: "mining", label: "Mining", description: "Manage mining settings", href: "/manage/earn?kind=MINING" },
  { id: "referrals", label: "Referrals", description: "Manage referral settings", href: "/manage/services/plans#referrals" },
  { id: "cards", label: "Cards", description: "Manage card settings", href: "/manage/services/cards" },
  { id: "levels", label: "Levels", description: "Manage levels", href: "/manage/services/plans" },
];
