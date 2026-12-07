import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Layouts are not re-rendered on client navigation, so every page must check the admin role itself. */
const GUARD = /requireAdmin|loadDetail|loadViewSubject/;

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return pages(full);
    return name === "page.tsx" ? [full] : [];
  });
}

describe("admin pages guard themselves", () => {
  const roots = [path.join("src", "app", "(app)", "manage"), path.join("src", "app", "view")];
  const files = roots.flatMap(pages);

  it("finds the pages to check", () => {
    expect(files.length).toBeGreaterThanOrEqual(21);
  });

  it.each(files)("%s checks the admin role", (file) => {
    expect(readFileSync(file, "utf8")).toMatch(GUARD);
  });
});
