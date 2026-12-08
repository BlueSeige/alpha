import { describe, expect, it } from "vitest";
import { fitWithin, isDownscalable, MAX_EDGE, JPEG_QUALITY, downscaledName } from "@/lib/kyc/resize";

describe("fitWithin", () => {
  it("scales a landscape phone photo so the long side is 1600", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200, scaled: true });
  });
  it("scales a portrait photo on its height", () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600, scaled: true });
  });
  it("never enlarges a small image", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600, scaled: false });
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600, scaled: false });
  });
  it("keeps a very thin image at least one pixel on the short side", () => {
    expect(fitWithin(10000, 1)).toEqual({ width: 1600, height: 1, scaled: true });
  });
  it("honours a custom limit", () => {
    expect(fitWithin(2000, 1000, 1000)).toEqual({ width: 1000, height: 500, scaled: true });
  });
  it("exposes the agreed constants", () => {
    expect(MAX_EDGE).toBe(1600);
    expect(JPEG_QUALITY).toBeCloseTo(0.82);
  });
});

describe("isDownscalable", () => {
  it("accepts images and refuses PDFs and unknown types", () => {
    expect(isDownscalable("image/jpeg")).toBe(true);
    expect(isDownscalable("image/png")).toBe(true);
    expect(isDownscalable("image/webp")).toBe(true);
    expect(isDownscalable("application/pdf")).toBe(false);
    expect(isDownscalable("")).toBe(false);
  });
});

describe("downscaledName", () => {
  it("swaps the extension for .jpg", () => {
    expect(downscaledName("IMG_0001.HEIC.png")).toBe("IMG_0001.HEIC.jpg");
    expect(downscaledName("passport")).toBe("passport.jpg");
  });
});
