import { loadViewSubject } from "@/app/view/[userId]/load";
import { DepositView } from "@/components/pages/deposit-view";

export default async function ViewDeposit({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const { q, status } = await searchParams;
  return <DepositView subject={{ userId: subject.id }} mode="REAL" filters={{ q, status }} readOnly />;
}
