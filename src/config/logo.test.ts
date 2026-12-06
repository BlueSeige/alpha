import { describe, expect, it } from "vitest";
import { LOGO_BOWL_PATH, LOGO_STEM_PATH, logoSvg } from "@/config/logo";

describe("logoSvg", () => {
  it("draws both facets with their gradients", () => {
    const svg = logoSvg();
    expect(svg).toContain(`d="${LOGO_STEM_PATH}"`);
    expect(svg).toContain(`d="${LOGO_BOWL_PATH}"`);
    expect(svg).toContain('id="ps-dark"');
    expect(svg).toContain('id="ps-light"');
    expect(svg).toContain('fill-rule="evenodd"');
  });

  it("adds a rounded tile behind the mark when asked", () => {
    const svg = logoSvg({ tile: "rounded" });
    expect(svg).toContain('rx="14"');
    expect(svg).toContain('fill="#0b1118"');
  });

  it("uses a square tile for full-bleed (maskable) icons", () => {
    expect(logoSvg({ tile: "full" })).toContain('rx="0"');
  });

  it("scales and centres the mark inside a tile", () => {
    expect(logoSvg({ tile: "full", markScale: 0.5 })).toContain('translate(16 16) scale(0.5)');
  });

  it("ignores markScale when there is no tile", () => {
    expect(logoSvg({ markScale: 0.5 })).toContain("translate(0 0) scale(1)");
  });
});
