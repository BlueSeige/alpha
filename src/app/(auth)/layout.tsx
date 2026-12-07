import { SimulationNotice } from "@/components/shell/simulation-notice";

// The notice depends on a deploy-time variable, so these pages are rendered per request.
export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">{children}</main>
      <footer className="px-4 pb-4 text-center">
        <SimulationNotice />
      </footer>
    </div>
  );
}
