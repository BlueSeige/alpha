"use client";

import { useState } from "react";
import { dismissPopupAction } from "@/actions/notifications";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type Popup = { id: string; title: string; body: string };

export function PopupHost({ popup }: { popup: Popup | null }) {
  const [closed, setClosed] = useState<string | null>(null);
  if (!popup) return null;
  const open = closed !== popup.id;
  function close() {
    setClosed(popup!.id);
    void dismissPopupAction(popup!.id);
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent data-testid="popup">
        <DialogTitle>{popup.title}</DialogTitle>
        <DialogDescription className="mt-3 whitespace-pre-wrap text-foreground/80">{popup.body}</DialogDescription>
        <Button className="mt-6 h-11 w-full" onClick={close}>OK</Button>
      </DialogContent>
    </Dialog>
  );
}
