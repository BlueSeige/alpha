"use client";

import { useState, type ReactNode } from "react";
import { earnImageUrl } from "@/lib/earn/art";
import { cn } from "@/lib/utils";

/**
 * A picture an administrator uploaded, served from our own database. It sits in a box that already has its size (the caller sets
 * it, and the intrinsic width and height keep the ratio), fades in once it has loaded, and falls back to `fallback` (the built-in
 * artwork) if it cannot be loaded, so a visitor never sees a broken-image icon. Give it `key={id}` so a new picture starts afresh.
 */
export function UploadedImage({ id, alt, width, height, className, fallback }: { id: string; alt: string; width: number; height: number; className?: string; fallback?: ReactNode }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  if (state === "failed") return <>{fallback ?? null}</>;
  return (
    // A plain <img>: the bytes come from our own route and next/image would only add a second copy of them.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={(img) => {
        // The picture may have finished (or failed) before React attached its handlers, for example when it came from the cache.
        if (img?.complete && state === "loading") setState(img.naturalWidth > 0 ? "loaded" : "failed");
      }}
      src={earnImageUrl(id)}
      alt={alt}
      width={width}
      height={height}
      decoding="async"
      onLoad={() => setState("loaded")}
      onError={() => setState("failed")}
      className={cn("block size-full object-cover transition-opacity duration-300 motion-reduce:transition-none", state === "loaded" ? "opacity-100" : "opacity-0", className)}
    />
  );
}
