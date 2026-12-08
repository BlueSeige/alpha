import { describe, expect, it } from "vitest";
import { buildNav, findNavLink, flattenNav, isActivePath, titleForPath } from "@/config/nav";

const labels = (entries: ReturnType<typeof buildNav>) => entries.map((e) => e.label);

describe("buildNav", () => {
  it("lists the reference sidebar in order for a normal user, without Manage", () => {
    const nav = buildNav("USER");
    expect(labels(nav)).toEqual(["Dashboard", "Deposit", "Withdraw", "Assets", "Settings", "Services", "Earn", "Trade"]);
    expect(flattenNav(nav).some((l) => l.label === "Manage")).toBe(false);
  });

  it("puts Manage last, as a plain link, for admins only", () => {
    const nav = buildNav("ADMIN");
    const last = nav[nav.length - 1];
    expect(last).toMatchObject({ kind: "link", label: "Manage", href: "/manage" });
    expect(labels(nav).slice(0, -1)).toEqual(labels(buildNav("USER")));
  });

  it("groups Services, Earn and Trade exactly as in the reference", () => {
    const groups = buildNav("USER").filter((e) => e.kind === "group");
    expect(groups.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ["Services", ["Cold Storage", "Cards", "Subscribe", "Signals", "Connect wallet"]],
      ["Earn", ["Investing", "Copy trading", "Mining", "Real Estate", "Stake", "Referrals"]],
      ["Trade", ["Markets", "Trade"]],
    ]);
  });

  it("uses unique absolute hrefs", () => {
    const hrefs = flattenNav(buildNav("ADMIN")).map((l) => l.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) {
      expect(href.startsWith("/")).toBe(true);
      expect(href.endsWith("/")).toBe(false);
    }
    expect(hrefs).toHaveLength(19);
  });
});

describe("isActivePath", () => {
  it("matches the exact path and nested paths, but not lookalikes", () => {
    expect(isActivePath("/earn/stake", "/earn/stake")).toBe(true);
    expect(isActivePath("/earn/stake/history", "/earn/stake")).toBe(true);
    expect(isActivePath("/earn/staking", "/earn/stake")).toBe(false);
    expect(isActivePath("/trade-history", "/trade")).toBe(false);
  });
});

describe("findNavLink and titleForPath", () => {
  it("finds the most specific link", () => {
    expect(findNavLink("/services/cards")?.label).toBe("Cards");
    expect(findNavLink("/nothing")).toBeUndefined();
  });

  it("titles pages from the nav, for any role", () => {
    expect(titleForPath("/services/cards")).toBe("Cards");
    expect(titleForPath("/earn/stake/history")).toBe("Stake");
    expect(titleForPath("/manage/users")).toBe("Manage");
    expect(titleForPath("/notifications")).toBe("Notifications");
  });

  it("titles an unknown path as the 404 and the root as the dashboard", () => {
    expect(titleForPath("/some-new-page")).toBe("Page not found");
    expect(titleForPath("/foo/here")).toBe("Page not found");
    expect(titleForPath("/")).toBe("Dashboard");
  });
});
