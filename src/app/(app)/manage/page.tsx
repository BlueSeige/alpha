import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export default async function ManagePage() {
  await requireAdmin();
  redirect("/manage/users");
}
