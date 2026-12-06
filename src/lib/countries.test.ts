import { describe, expect, it } from "vitest";
import { COUNTRIES, DIAL_CODES, dialCodeFor, isCountryCode } from "@/lib/countries";

describe("countries", () => {
  it("lists countries with English names and dial codes", () => {
    const gb = COUNTRIES.find((c) => c.code === "GB");
    expect(gb).toEqual({ code: "GB", name: "United Kingdom", dialCode: "+44" });
    expect(dialCodeFor("US")).toBe("+1");
    expect(dialCodeFor("AD")).toBe("+376");
  });

  it("is sorted by name", () => {
    const names = COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("validates ISO codes strictly", () => {
    expect(isCountryCode("GB")).toBe(true);
    expect(isCountryCode("gb")).toBe(false);
    expect(isCountryCode("ZZ")).toBe(false);
    expect(isCountryCode("")).toBe(false);
    expect(dialCodeFor("ZZ")).toBeUndefined();
  });

  it("offers each dial code once, in numeric order", () => {
    expect(new Set(DIAL_CODES).size).toBe(DIAL_CODES.length);
    expect(DIAL_CODES).toContain("+44");
    expect(DIAL_CODES[0]).toBe("+1");
    const numbers = DIAL_CODES.map((d) => Number(d.slice(1)));
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  });
});
