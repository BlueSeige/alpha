import Link from "next/link";
import { SimulationNotice } from "@/components/shell/simulation-notice";

export default function Forbidden() {
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <p className="text-sm font-semibold tracking-[0.3em] text-primary">403</p>
        <h1 className="mt-2 text-2xl font-semibold">You don&apos;t have access to this page</h1>
        <p className="mt-2 text-muted-foreground">This area is for administrators only.</p>
        <Link href="/dashboard" className="mt-6 inline-block text-primary underline underline-offset-4">
          Back to dashboard
        </Link>
        <SimulationNotice className="mt-8" />
      </div>
    </main>
  );
}
