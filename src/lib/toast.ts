"use client";

import { toast } from "sonner";
import type { ActionResult } from "@/lib/admin/action";
import { splitMessage, type ToastText } from "@/lib/toast-message";

// Every confirmation and failure in the app goes through here, so they all look and behave the same.

export function notifySuccess(title: string, description?: string) {
  return toast.success(title, { description });
}

export function notifyError(title: string, description?: string) {
  return toast.error(title, { description, duration: 7000 });
}

export function notifyWarning(title: string, description?: string) {
  return toast.warning(title, { description });
}

export function notifyInfo(title: string, description?: string) {
  return toast.info(title, { description });
}

export type ResultToast = {
  /** Replaces the first sentence of the server message as the success title. */
  title?: string;
  /** Replaces the rest of the message as the success description. */
  description?: string;
  /** Title for a failure toast. The server's error text is the description. */
  errorTitle?: string;
};

/** Maps an action result to a toast and returns the text shown, so a caller can reuse it. */
export function toastResult(result: ActionResult, options: ResultToast = {}): ToastText {
  if (result.ok) {
    const split = splitMessage(result.message);
    const text = { title: options.title ?? split.title, description: options.description ?? (options.title ? result.message : split.description) };
    notifySuccess(text.title, text.description);
    return text;
  }
  const text = { title: options.errorTitle ?? "That did not go through", description: result.error };
  notifyError(text.title, text.description);
  return text;
}
