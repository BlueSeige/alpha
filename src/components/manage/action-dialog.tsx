"use client";

import { useState } from "react";
import { ActionForm, type ActionFormProps } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Props = ActionFormProps & {
  trigger: string;
  title: string;
  description?: string;
  triggerVariant?: "default" | "secondary" | "outline" | "destructive";
};

/** A dialog around an ActionForm. After a success it closes by itself: at once (the toast confirms), or after the animated tick when the form celebrates. */
export function ActionDialog({ trigger, title, description, triggerVariant = "secondary", onSuccess, ...form }: Props) {
  const [open, setOpen] = useState(false);
  const closeAfter = form.celebrate ? (form.celebrate.ms ?? 2200) - 200 : 0;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} className="h-10 w-full justify-between px-4">
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        <div className="mt-4">
          <ActionForm
            {...form}
            onSuccess={(message) => {
              onSuccess?.(message);
              setTimeout(() => setOpen(false), closeAfter);
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
