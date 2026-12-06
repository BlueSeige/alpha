import { loadViewSubject } from "@/app/view/[userId]/load";
import { WithdrawView } from "@/components/pages/withdraw-view";

export default async function ViewWithdraw({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const { q, status } = await searchParams;
  return <WithdrawView subject={{ userId: subject.id }} mode="REAL" filters={{ q, status }} readOnly />;
}
