import { describe, expect, it } from "vitest";
import { artKeyOf, artKeysFor, earnImageUrl, imageIdOf, EXPERT_ART, isArtKey, PROJECT_ART, pickArt } from "@/lib/earn/art";

describe("earn artwork", () => {
  it("has enough distinct pictures", () => {
    expect(new Set(EXPERT_ART).size).toBeGreaterThanOrEqual(8);
    expect(new Set(PROJECT_ART).size).toBeGreaterThanOrEqual(6);
    expect(artKeysFor("STAKE")).toEqual([]);
  });

  it("uses the chosen key, otherwise a stable pick from the id", () => {
    expect(pickArt("COPY", "any", "teal")).toBe("teal");
    expect(pickArt("REAL_ESTATE", "any", "villa-dusk")).toBe("villa-dusk");
    expect(pickArt("COPY", "cm123", "villa-dusk")).toBe(pickArt("COPY", "cm123"));
    expect(pickArt("COPY", "cm123", null)).toBe(pickArt("COPY", "cm123"));
    expect(EXPERT_ART).toContain(pickArt("COPY", "cm123"));
    expect(PROJECT_ART).toContain(pickArt("REAL_ESTATE", "cm123"));
  });

  it("spreads different ids over several pictures", () => {
    const picks = new Set(Array.from({ length: 40 }, (_, i) => pickArt("REAL_ESTATE", `product-${i}`)));
    expect(picks.size).toBeGreaterThan(3);
  });

  it("reads and checks keys", () => {
    expect(artKeyOf({ imageKey: "amber", handle: "@a" })).toBe("amber");
    expect(artKeyOf({ handle: "@a" })).toBeNull();
    expect(artKeyOf(null)).toBeNull();
    expect(artKeyOf([])).toBeNull();
    expect(isArtKey("COPY", "amber")).toBe(true);
    expect(isArtKey("COPY", "villa-dusk")).toBe(false);
    expect(isArtKey("STAKE", "amber")).toBe(false);
  });

  it("reads the uploaded picture id and builds its public address", () => {
    expect(imageIdOf({ imageId: "cm1", imageKey: "amber" })).toBe("cm1");
    expect(imageIdOf({ imageId: "" })).toBeNull();
    expect(imageIdOf({ imageId: 5 })).toBeNull();
    expect(imageIdOf(null)).toBeNull();
    expect(imageIdOf([])).toBeNull();
    expect(earnImageUrl("cm1")).toBe("/api/earn/image/cm1");
    expect(earnImageUrl("a/b")).toBe("/api/earn/image/a%2Fb");
  });
});
