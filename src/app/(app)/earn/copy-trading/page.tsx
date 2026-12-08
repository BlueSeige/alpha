import type { Metadata } from "next";
import { CopyTradingView } from "@/components/pages/copy-trading-view";
import { getAccountMode } from "@/lib/mode-server";
import { isAdmin } from "@/lib/roles";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Copy trading" };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const params = await searchParams;
  return (
    <div className="mx-auto max-w-5xl">
      <CopyTradingView
        userId={user.id}
        mode={await getAccountMode()}
        isAdmin={isAdmin(user.role)}
        isPrime={user.plan === "PRIME"}
        tab={first(params.tab)}
        query={first(params.q)}
      />
    </div>
  );
}
