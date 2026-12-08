// Browser-safe: the keys of the local artwork (drawn in src/components/earn/art.tsx). No remote images, nothing is uploaded.

/** Illustrated portraits an expert can use. */
export const EXPERT_ART = ["amber", "indigo", "olive", "coral", "slate", "teal", "violet", "sand", "crimson", "mint"] as const;
/** Cover illustrations a real-estate project can use. */
export const PROJECT_ART = ["harbor-dawn", "skyline-night", "apartments-day", "villa-dusk", "offices-day", "warehouse-day", "waterfront-sunset", "towers-night"] as const;

export type ExpertArtKey = (typeof EXPERT_ART)[number];
export type ProjectArtKey = (typeof PROJECT_ART)[number];

/** A short readable name of each artwork, for the admin picker and the alt text. */
export const ART_LABEL: Record<ExpertArtKey | ProjectArtKey, string> = {
  amber: "Amber", indigo: "Indigo", olive: "Olive", coral: "Coral", slate: "Slate", teal: "Teal", violet: "Violet", sand: "Sand", crimson: "Crimson", mint: "Mint",
  "harbor-dawn": "Harbor at dawn", "skyline-night": "Skyline at night", "apartments-day": "Apartment blocks", "villa-dusk": "Villa at dusk",
  "offices-day": "Office towers", "warehouse-day": "Warehouse", "waterfront-sunset": "Waterfront at sunset", "towers-night": "Towers at night",
};

const KEYS = { COPY: EXPERT_ART, REAL_ESTATE: PROJECT_ART } as const;

/** The artwork keys a kind can use (none for stake and mining). */
export const artKeysFor = (kind: string): readonly string[] => (kind === "COPY" ? KEYS.COPY : kind === "REAL_ESTATE" ? KEYS.REAL_ESTATE : []);

/** Whether `key` is an artwork of the kind. */
export const isArtKey = (kind: string, key: unknown): key is string => typeof key === "string" && artKeysFor(kind).includes(key);

/** A small stable number from a string (31-based hash), so the same id always gets the same picture. */
const hashOf = (value: string): number => {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
};

/**
 * The artwork to show: the one the administrator chose, otherwise one picked from the product id (the same id always gets the same
 * picture, so rows made before the picker existed still have art).
 */
export function pickArt(kind: "COPY", id: string, chosen?: string | null): ExpertArtKey;
export function pickArt(kind: "REAL_ESTATE", id: string, chosen?: string | null): ProjectArtKey;
export function pickArt(kind: "COPY" | "REAL_ESTATE", id: string, chosen?: string | null): string {
  const keys = artKeysFor(kind);
  if (isArtKey(kind, chosen)) return chosen;
  return keys[hashOf(id) % keys.length];
}

/** The chosen key stored in a product's profile JSON, or null. */
export function artKeyOf(profile: unknown): string | null {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const key = (profile as Record<string, unknown>).imageKey;
  return typeof key === "string" && key ? key : null;
}

// --- Uploaded pictures -----------------------------------------------------------------------------------------------------------
// An administrator may upload one picture per expert (square portrait) or project (16:9 cover). It wins over the built-in artwork.

/** The largest uploaded picture the server accepts (the browser shrinks it first, so this is rarely reached). */
export const EARN_IMAGE_MAX_BYTES = 1_572_864;
/** The long edge, in pixels, the browser shrinks an upload to. */
export const EARN_IMAGE_MAX_EDGE = { COPY: 600, REAL_ESTATE: 1200 } as const;
/** The intrinsic size hints of a picture (width, height), so the page does not shift while it loads. */
export const EARN_IMAGE_SIZE = { COPY: { width: 600, height: 600 }, REAL_ESTATE: { width: 1200, height: 675 } } as const;
export const EARN_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** The public address of an uploaded picture. An id never changes content: a new upload is a new id. */
export const earnImageUrl = (id: string): string => `/api/earn/image/${encodeURIComponent(id)}`;

/** The uploaded picture id stored in a product's profile JSON, or null. */
export function imageIdOf(profile: unknown): string | null {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const id = (profile as Record<string, unknown>).imageId;
  return typeof id === "string" && id ? id : null;
}
