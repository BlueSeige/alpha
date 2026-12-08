import { StatusScreen } from "@/components/shell/status-screen";

export default function NotFound() {
  return <StatusScreen tone="notFound" title="We could not find that page" description="The address may be wrong, or the page may have moved. Head back to your dashboard to carry on." />;
}
