import { describe, expect, it } from "vitest";
import { statusStyle } from "@/lib/status";

describe("statusStyle", () => {
  it("maps the lifecycle words to tones", () => {
    expect(statusStyle("PENDING").tone).toBe("warning");
    expect(statusStyle("APPROVED").tone).toBe("success");
    expect(statusStyle("COMPLETED").tone).toBe("success");
    expect(statusStyle("DECLINED").tone).toBe("danger");
    expect(statusStyle("REJECTED").tone).toBe("danger");
    expect(statusStyle("OPEN").tone).toBe("info");
    expect(statusStyle("FROZEN").tone).toBe("info");
    expect(statusStyle("CLOSED").tone).toBe("neutral");
  });

  it("is case-insensitive and gives unknown statuses a readable neutral pill", () => {
    expect(statusStyle("pending").label).toBe("Pending");
    expect(statusStyle("SOMETHING_NEW")).toMatchObject({ tone: "neutral", label: "Something new" });
  });
});
