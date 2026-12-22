"use client";
/* eslint-disable @next/next/no-before-interactive-script-outside-document */

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import Script from "next/script";

type Provider = "crisp" | "tawk" | "smartsupp";

/** The provider and the site id come from the deploy's public env. Anything else (or a malformed id) means no chat. */
export function chatConfig(provider: string | undefined, id: string | undefined): { provider: Provider; id: string } | null {
  const trimmed = id?.trim() ?? "";
  if (provider === "crisp" && /^[0-9a-f-]{36}$/i.test(trimmed)) return { provider, id: trimmed };
  // Tawk.to ids look like "<property id>/<widget id>".
  if (provider === "tawk" && /^[0-9a-z]+\/[0-9a-z]+$/i.test(trimmed)) return { provider, id: trimmed };
  // A Smartsupp chat code is a plain alphanumeric key from the Smartsupp dashboard.
  if (provider === "smartsupp" && /^[0-9a-z]{16,64}$/i.test(trimmed)) return { provider, id: trimmed };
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
 * The floating chat button is the provider's own widget, mounted from the root layout so it covers every page (landing, auth
 * and app), loaded only when NEXT_PUBLIC_CHAT_PROVIDER ("crisp", "tawk" or "smartsupp") and NEXT_PUBLIC_CHAT_ID are set.
 * With nothing configured it renders nothing: there is no placeholder button.
 * The scripts use beforeInteractive so the snippet is part of the server-rendered HTML: chat providers detect the install by
 * crawling the page's HTML, and lazyOnload injects the script only after load, where their crawler never sees it.
 */
export function ChatSlot() {
  const pathname = usePathname();
  const config = chatConfig(process.env.NEXT_PUBLIC_CHAT_PROVIDER, process.env.NEXT_PUBLIC_CHAT_ID);
  const allowed = chatAllowed(pathname);
  // The layout stays mounted when an admin moves into /manage, so a widget that already loaded is hidden there rather than unloaded.
  useEffect(() => {
    const w = window as unknown as {
      $crisp?: unknown[];
      Tawk_API?: { hideWidget?: () => void; showWidget?: () => void };
      smartsupp?: (command: string) => void;
    };
    w.$crisp?.push(["do", allowed ? "chat:show" : "chat:hide"]);
    if (allowed) w.Tawk_API?.showWidget?.();
    else w.Tawk_API?.hideWidget?.();
    w.smartsupp?.(allowed ? "chat:show" : "chat:hide");
  }, [allowed]);
  if (!config || !allowed) return null;
  if (config.provider === "crisp") {
    return (
      <Script id="chat-crisp" strategy="beforeInteractive">
        {`window.$crisp=[];window.CRISP_WEBSITE_ID=${JSON.stringify(config.id)};(function(){var d=document;var s=d.createElement("script");s.src="https://client.crisp.chat/l.js";s.async=1;d.getElementsByTagName("head")[0].appendChild(s);})();`}
      </Script>
    );
  }
  if (config.provider === "smartsupp") {
    return (
      <Script id="chat-smartsupp" strategy="beforeInteractive">
        {`window._smartsupp=window._smartsupp||{};window._smartsupp.key=${JSON.stringify(config.id)};window.smartsupp||(function(d){var s,c,o=smartsupp=function(){o._.push(arguments)};o._=[];s=d.getElementsByTagName("script")[0];c=d.createElement("script");c.type="text/javascript";c.charset="utf-8";c.async=1;c.src="https://www.smartsuppchat.com/loader.js?";s.parentNode.insertBefore(c,s);})(document);`}
      </Script>
    );
  }
  return <Script id="chat-tawk" src={`https://embed.tawk.to/${config.id}`} strategy="beforeInteractive" crossOrigin="anonymous" />;
}
