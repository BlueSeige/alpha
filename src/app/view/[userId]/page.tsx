import { redirect } from "next/navigation";
import { loadViewSubject } from "@/app/view/[userId]/load";

export default async function ViewIndex({ params }: { params: Promise<{ userId: string }> }) {
  const { subject } = await loadViewSubject((await params).userId);
  redirect(`/view/${subject.id}/dashboard`);
}
