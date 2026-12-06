import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devOutboxPath, sendMail } from "@/lib/email";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

const mail = { to: "Ada@Example.com", subject: "Reset", text: "Click https://app.test/reset?token=abc" };

describe("sendMail", () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "ps-mail-"));
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    send.mockReset();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(tmp, { recursive: true, force: true });
  });

  it("writes to a dev outbox file and logs when no Resend key is set", async () => {
    await sendMail(mail, { outboxRoot: tmp });

    const body = await readFile(devOutboxPath(mail.to, tmp), "utf8");
    expect(body).toContain("To: Ada@Example.com");
    expect(body).toContain("Subject: Reset");
    expect(body).toContain("https://app.test/reset?token=abc");
    expect(console.log).toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the outbox path inside .dev-mail even for hostile addresses", () => {
    const file = devOutboxPath("../../etc/passwd@x.com", tmp);
    expect(path.dirname(file)).toBe(path.join(tmp, ".dev-mail"));
  });

  it("refuses to fall back to the dev outbox in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(sendMail(mail, { outboxRoot: tmp })).rejects.toThrow(/RESEND_API_KEY/);
  });

  it("requires EMAIL_FROM when a Resend key is set", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await expect(sendMail(mail, { outboxRoot: tmp })).rejects.toThrow(/EMAIL_FROM/);
  });

  it("sends through Resend when configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "Primestone <no-reply@primestonecapitals.com>");
    send.mockResolvedValue({ error: null });

    await sendMail(mail, { outboxRoot: tmp });

    expect(send).toHaveBeenCalledWith({
      from: "Primestone <no-reply@primestonecapitals.com>",
      to: "Ada@Example.com",
      subject: "Reset",
      text: mail.text,
    });
  });

  it("surfaces Resend errors", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "x@y.test");
    send.mockResolvedValue({ error: { message: "boom" } });

    await expect(sendMail(mail, { outboxRoot: tmp })).rejects.toThrow("Resend failed: boom");
  });
});
