import { loadViewSubject } from "@/app/view/[userId]/load";
import { AssetsView } from "@/components/pages/assets-view";

export default async function ViewAssets({ params }: { params: Promise<{ userId: string }> }) {
  const { subject } = await loadViewSubject((await params).userId);
  return <AssetsView subject={{ userId: subject.id }} mode="REAL" readOnly />;
}
