"use client";

import { ActionForm, type ActionFormProps } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Props = ActionFormProps & {
  trigger: string;
  title: string;
  description?: string;
  triggerVariant?: "default" | "secondary" | "outline" | "destructive";
};

export function ActionDialog({ trigger, title, description, triggerVariant = "secondary", ...form }: Props) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} className="h-10 w-full justify-between px-4">
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        <div className="mt-4">
          <ActionForm {...form} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
