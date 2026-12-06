import { useId } from "react";
import { LOGO_BOWL_PATH, LOGO_STEM_PATH, LOGO_STOPS } from "@/config/logo";

type LogoMarkProps = { className?: string; title?: string };

export function LogoMark({ className, title = "Primestone Capitals" }: LogoMarkProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={title} className={className}>
      <defs>
        <linearGradient id={`${id}-dark`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={LOGO_STOPS.dark.from} />
          <stop offset="1" stopColor={LOGO_STOPS.dark.to} />
        </linearGradient>
        <linearGradient id={`${id}-light`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor={LOGO_STOPS.light.from} />
          <stop offset="1" stopColor={LOGO_STOPS.light.to} />
        </linearGradient>
      </defs>
      <path d={LOGO_STEM_PATH} fill={`url(#${id}-dark)`} />
      <path d={LOGO_BOWL_PATH} fill={`url(#${id}-light)`} fillRule="evenodd" />
    </svg>
  );
}
