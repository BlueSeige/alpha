"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import Script from "next/script";

type Provider = "crisp" | "tawk";

/** The provider and the site id come from the deploy's public env. Anything else (or a malformed id) means no chat. */
export function chatConfig(provider: string | undefined, id: string | undefined): { provider: Provider; id: string } | null {
  const trimmed = id?.trim() ?? "";
  if (provider === "crisp" && /^[0-9a-f-]{36}$/i.test(trimmed)) return { provider, id: trimmed };
  // Tawk.to ids look like "<property id>/<widget id>".
  if (provider === "tawk" && /^[0-9a-z]+\/[0-9a-z]+$/i.test(trimmed)) return { provider, id: trimmed };
  return null;
}

/** True when a third-party provider is configured, in which case the built-in support chat stands down. */
export function hasThirdPartyChat(): boolean {
  return chatConfig(process.env.NEXT_PUBLIC_CHAT_PROVIDER, process.env.NEXT_PUBLIC_CHAT_ID) !== null;
}

/** The console and the view-as pages never show the widget: an admin must not chat with themselves or load a third-party script there. */
export function chatAllowed(pathname: string): boolean {
  return !(pathname === "/manage" || pathname.startsWith("/manage/") || pathname === "/view" || pathname.startsWith("/view/"));
}

/**
 * The floating chat button is the provider's own widget, loaded only when NEXT_PUBLIC_CHAT_PROVIDER ("crisp" or "tawk") and
 * NEXT_PUBLIC_CHAT_ID are set. With nothing configured it renders nothing: there is no placeholder button.
 */
export function ChatSlot() {
  const pathname = usePathname();
  const config = chatConfig(process.env.NEXT_PUBLIC_CHAT_PROVIDER, process.env.NEXT_PUBLIC_CHAT_ID);
  const allowed = chatAllowed(pathname);
  // The layout stays mounted when an admin moves into /manage, so a widget that already loaded is hidden there rather than unloaded.
  useEffect(() => {
    const w = window as unknown as { $crisp?: unknown[]; Tawk_API?: { hideWidget?: () => void; showWidget?: () => void } };
    w.$crisp?.push(["do", allowed ? "chat:show" : "chat:hide"]);
    if (allowed) w.Tawk_API?.showWidget?.();
    else w.Tawk_API?.hideWidget?.();
  }, [allowed]);
  if (!config || !allowed) return null;
  if (config.provider === "crisp") {
    return (
      <Script id="chat-crisp" strategy="lazyOnload">
        {`window.$crisp=[];window.CRISP_WEBSITE_ID=${JSON.stringify(config.id)};(function(){var d=document;var s=d.createElement("script");s.src="https://client.crisp.chat/l.js";s.async=1;d.getElementsByTagName("head")[0].appendChild(s);})();`}
      </Script>
    );
  }
  return <Script id="chat-tawk" src={`https://embed.tawk.to/${config.id}`} strategy="lazyOnload" crossOrigin="anonymous" />;
}
