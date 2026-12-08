"use client";

import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";

export function TransferFilters({ q, status, placeholder }: { q: string; status: string; placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();

  function apply(form: HTMLFormElement) {
    const data = new FormData(form);
    const params = new URLSearchParams();
    const query = String(data.get("q") ?? "").trim();
    const chosen = String(data.get("status") ?? "");
    if (query) params.set("q", query);
    if (chosen) params.set("status", chosen);
    router.replace(params.size > 0 ? `${pathname}?${params}` : pathname);
  }

  return (
    <form role="search" onSubmit={(event) => { event.preventDefault(); apply(event.currentTarget); }} className="flex w-full gap-2 sm:w-auto">
      <div className="relative min-w-0 flex-1 sm:flex-none">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className="h-11 w-full bg-background pl-9 sm:w-56" />
      </div>
      <select
        name="status"
        aria-label="Status"
        defaultValue={status}
        onChange={(event) => apply(event.currentTarget.form as HTMLFormElement)}
        className="h-11 shrink-0 rounded-lg border border-input bg-background px-3 text-sm outline-none"
      >
        <option value="">All</option>
        <option value="PENDING">Pending</option>
        <option value="COMPLETED">Completed</option>
        <option value="DECLINED">Declined</option>
      </select>
    </form>
  );
}
