export const LOGO_STEM_PATH = "M12 58V6H28V58Z";
export const LOGO_BOWL_PATH = "M27.6 6H38L56 22V28L42 42H27.6ZM27.6 18H36L42 24L36 30H27.6Z";

export const LOGO_STOPS = {
  dark: { from: "#0f45a8", to: "#1f74f0" },
  light: { from: "#2a86f5", to: "#7cc6ff" },
} as const;

export type LogoSvgOptions = {
  size?: number;
  tile?: "none" | "rounded" | "full";
  markScale?: number;
  tileColor?: string;
};

/** Standalone SVG of the B2 mark (used for icon.svg and the PNG icon generator). */
export function logoSvg({
  size = 64,
  tile = "none",
  markScale = 1,
  tileColor = "#0b1118",
}: LogoSvgOptions = {}): string {
  const scale = tile === "none" ? 1 : markScale;
  const offset = (64 - 64 * scale) / 2;
  const background =
    tile === "none"
      ? ""
      : `<rect width="64" height="64" rx="${tile === "rounded" ? 14 : 0}" fill="${tileColor}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">` +
    `<defs>` +
    `<linearGradient id="ps-dark" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${LOGO_STOPS.dark.from}"/><stop offset="1" stop-color="${LOGO_STOPS.dark.to}"/></linearGradient>` +
    `<linearGradient id="ps-light" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${LOGO_STOPS.light.from}"/><stop offset="1" stop-color="${LOGO_STOPS.light.to}"/></linearGradient>` +
    `</defs>` +
    background +
    `<g transform="translate(${offset} ${offset}) scale(${scale})">` +
    `<path d="${LOGO_STEM_PATH}" fill="url(#ps-dark)"/>` +
    `<path d="${LOGO_BOWL_PATH}" fill="url(#ps-light)" fill-rule="evenodd"/>` +
    `</g></svg>`
  );
}
