import { describe, expect, it } from "vitest";
import { chatAllowed, chatConfig } from "@/components/shell/chat-slot";

const CRISP_ID = "123e4567-e89b-12d3-a456-426614174000";
const SMARTSUPP_KEY = "0123456789abcdef0123456789abcdef";

describe("chatConfig", () => {
  it("accepts a Crisp website id, a Tawk property/widget id and a Smartsupp chat code", () => {
    expect(chatConfig("crisp", CRISP_ID)).toEqual({ provider: "crisp", id: CRISP_ID });
    expect(chatConfig("crisp", ` ${CRISP_ID} `)).toEqual({ provider: "crisp", id: CRISP_ID });
    expect(chatConfig("tawk", "5f3a1b2c4d5e/1abcdefg")).toEqual({ provider: "tawk", id: "5f3a1b2c4d5e/1abcdefg" });
    expect(chatConfig("smartsupp", SMARTSUPP_KEY)).toEqual({ provider: "smartsupp", id: SMARTSUPP_KEY });
    expect(chatConfig("smartsupp", ` ${SMARTSUPP_KEY} `)).toEqual({ provider: "smartsupp", id: SMARTSUPP_KEY });
  });

  it("returns null for a missing provider or id and for malformed ids", () => {
    expect(chatConfig(undefined, CRISP_ID)).toBeNull();
    expect(chatConfig("crisp", undefined)).toBeNull();
    expect(chatConfig("crisp", "")).toBeNull();
    expect(chatConfig("intercom", CRISP_ID)).toBeNull();
    expect(chatConfig("crisp", "not-a-uuid")).toBeNull();
    expect(chatConfig("crisp", `${CRISP_ID}"; alert(1);//`)).toBeNull();
    expect(chatConfig("tawk", "a/b/c")).toBeNull();
    expect(chatConfig("tawk", "x\"</script>/y")).toBeNull();
    expect(chatConfig("tawk", CRISP_ID)).toBeNull();
    expect(chatConfig("smartsupp", "short")).toBeNull();
    expect(chatConfig("smartsupp", `key"</script>`)).toBeNull();
    expect(chatConfig("smartsupp", CRISP_ID)).toBeNull();
  });
});

describe("chatAllowed", () => {
  it("hides the widget on the console and the view-as pages", () => {
    for (const path of ["/manage", "/manage/users", "/view", "/view/u1/dashboard"]) expect(chatAllowed(path)).toBe(false);
  });

  it("shows it elsewhere, including lookalike paths", () => {
    for (const path of ["/", "/dashboard", "/earn/stake", "/manager", "/viewer", "/managers/x"]) expect(chatAllowed(path)).toBe(true);
  });
});
