"use client";

import { useEffect } from "react";
import { StatusScreen } from "@/components/shell/status-screen";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[app] page error", error);
  }, [error]);
  return <StatusScreen tone="error" title="Something went wrong" description="This page could not load. Your funds and data are safe. Try again, or go back to the dashboard." onRetry={reset} />;
}
