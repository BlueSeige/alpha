// Browser-safe: client components import this file.
export const PLATFORM_PRODUCT_DEMO_ONLY = "This product is only available on demo accounts";

/** Muted captions that always sit next to platform-set numbers. */
export const CAPTIONS = {
  rates: "Fixed return set by the platform. Simulated: no real investment backs it.",
  statistics: "Statistics entered by the platform for demonstration. Simulated.",
  cards: "Display only. This card cannot make payments.",
  stocks: "Indicative price. Simulated holding: no real shares are bought.",
} as const;
