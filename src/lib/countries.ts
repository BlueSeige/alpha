import { getCountries, getCountryCallingCode } from "libphonenumber-js";

export type Country = { code: string; name: string; dialCode: string };

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

export const COUNTRIES: Country[] = getCountries()
  .map((code) => ({
    code: code as string,
    name: regionNames.of(code) ?? code,
    dialCode: `+${getCountryCallingCode(code)}`,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

const byCode = new Map(COUNTRIES.map((country) => [country.code, country]));

export function isCountryCode(value: string): boolean {
  return byCode.has(value);
}

export function dialCodeFor(code: string): string | undefined {
  return byCode.get(code)?.dialCode;
}

export const DIAL_CODES: string[] = [...new Set(COUNTRIES.map((c) => c.dialCode))].sort(
  (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
);
