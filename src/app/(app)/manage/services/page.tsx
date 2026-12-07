import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export default async function ServicesPage() {
  await requireAdmin();
  redirect("/manage/services/plans");
}
