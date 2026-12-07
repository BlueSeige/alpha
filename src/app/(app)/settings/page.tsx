import type { Metadata } from "next";
import { SettingsMenu } from "@/components/settings/settings-menu";
import { isAdmin } from "@/lib/roles";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function Page() {
  const user = await requireUser();
  return <SettingsMenu user={user} isAdmin={isAdmin(user.role)} />;
}
