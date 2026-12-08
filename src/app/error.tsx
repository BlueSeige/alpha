"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[app] page error", error);
  }, [error]);
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-3">
        <span className="flex size-14 items-center justify-center rounded-full bg-red-500/10 text-red-400">
          <TriangleAlert aria-hidden className="size-6" />
        </span>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">The page could not load. Try again, or go back to the start.</p>
        <div className="mt-2 flex gap-2">
          <Button onClick={reset}>Try again</Button>
          <Button asChild variant="secondary"><Link href="/">Go home</Link></Button>
        </div>
      </div>
    </main>
  );
}
