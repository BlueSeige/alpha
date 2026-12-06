import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export default async function ViewIndex({ params }: { params: Promise<{ userId: string }> }) {
  await requireAdmin();
  redirect(`/view/${(await params).userId}/dashboard`);
}
