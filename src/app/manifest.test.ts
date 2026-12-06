import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("web app manifest", () => {
  it("describes an installable app that starts at the dashboard", () => {
    const m = manifest();
    expect(m.name).toBe("Primestone Capitals");
    expect(m.short_name).toBe("Primestone");
    expect(m.start_url).toBe("/dashboard");
    expect(m.display).toBe("standalone");
    expect(m.theme_color).toBe("#070a0e");
    expect(m.background_color).toBe("#070a0e");
  });

  it("ships a 192, a 512 and a maskable 512 icon", () => {
    const icons = manifest().icons ?? [];
    const summary = icons.map((i) => `${i.sizes}:${i.purpose ?? "any"}`).sort();
    expect(summary).toEqual(["192x192:any", "512x512:any", "512x512:maskable"]);
  });
});
