"use client";

import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Toaster as Sonner } from "sonner";

const QUERY = "(max-width: 767px)";
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
const useIsMobile = () =>
  useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);

const base = "!rounded-xl !border !shadow-xl !shadow-black/40 !backdrop-blur !font-sans !text-sm";

/** The single toaster for the whole app, mounted once in the root layout. Top-centre on phones so it clears the bottom nav and chat button. */
export function Toaster() {
  const mobile = useIsMobile();
  return (
    <Sonner
      theme="dark"
      position={mobile ? "top-center" : "bottom-right"}
      closeButton
      visibleToasts={4}
      duration={5000}
      offset={24}
      mobileOffset={{ top: 12, left: 12, right: 12 }}
      containerAriaLabel="Notifications"
      icons={{
        success: <CheckCircle2 className="size-5 text-emerald-400" />,
        error: <XCircle className="size-5 text-red-400" />,
        warning: <AlertTriangle className="size-5 text-amber-400" />,
        info: <Info className="size-5 text-sky-400" />,
        loading: <Loader2 className="size-5 animate-spin text-primary" />,
        close: <X className="size-3.5" />,
      }}
      toastOptions={{
        classNames: {
          toast: `${base} !bg-card/95 !border-border !text-foreground`,
          title: "!font-semibold",
          description: "!text-muted-foreground",
          success: "!bg-emerald-950/90 !border-emerald-500/40",
          error: "!bg-red-950/90 !border-red-500/40",
          warning: "!bg-amber-950/90 !border-amber-500/40",
          info: "!bg-sky-950/90 !border-sky-500/40",
          closeButton: "!bg-card !border-border !text-muted-foreground hover:!text-foreground",
        },
      }}
    />
  );
}
