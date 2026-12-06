"use client";

import { ChevronLeft } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";

export function DialogTop({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Back" className="-ml-1 rounded-md p-1 text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-5" />
        </button>
      )}
      <DialogTitle>{title}</DialogTitle>
    </div>
  );
}
