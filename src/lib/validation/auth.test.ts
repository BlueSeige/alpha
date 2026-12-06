import { describe, expect, it } from "vitest";
import {
  firstErrors,
  loginSchema,
  normalizePhone,
  registerSchema,
  resetConfirmSchema,
  toSignUpPayload,
} from "@/lib/validation/auth";

const valid = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  country: "GB",
  dialCode: "+44",
  phone: "2071234567",
  password: "correct horse",
  confirmPassword: "correct horse",
  accountCurrency: "USD",
  referralCode: "",
};

function errorsFor(overrides: Record<string, unknown>) {
  const result = registerSchema.safeParse({ ...valid, ...overrides });
  return result.success ? null : firstErrors(result.error);
}

describe("registerSchema", () => {
  it("accepts a valid registration", () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it("trims and lowercases the email", () => {
    const parsed = registerSchema.parse({ ...valid, email: "  ADA@Example.COM " });
    expect(parsed.email).toBe("ada@example.com");
  });

  it("rejects a malformed email", () => {
    expect(errorsFor({ email: "nope" })?.email).toBe("Enter a valid email address");
  });

  it("enforces the 8 character password minimum", () => {
    expect(errorsFor({ password: "1234567", confirmPassword: "1234567" })?.password).toMatch(/at least 8/);
    expect(errorsFor({ password: "12345678", confirmPassword: "12345678" })).toBeNull();
  });

  it("rejects absurdly long passwords", () => {
    const long = "a".repeat(129);
    expect(errorsFor({ password: long, confirmPassword: long })?.password).toBe("Password is too long");
  });

  it("requires the two passwords to match", () => {
    expect(errorsFor({ confirmPassword: "different" })?.confirmPassword).toBe("Passwords do not match");
  });

  it("rejects an unknown country", () => {
    expect(errorsFor({ country: "ZZ" })?.country).toBe("Select your country");
  });

  it("rejects an invalid phone number", () => {
    expect(errorsFor({ phone: "123" })?.phone).toBe("Enter a valid phone number");
  });

  it("rejects blank names after trimming", () => {
    expect(errorsFor({ firstName: "   " })?.firstName).toBe("First name is required");
    expect(errorsFor({ lastName: "" })?.lastName).toBe("Last name is required");
  });

  it("restricts referral codes to letters, numbers, dash and underscore", () => {
    expect(errorsFor({ referralCode: "bad code!" })?.referralCode).toMatch(/letters, numbers/);
    expect(errorsFor({ referralCode: "FRIEND-1_x" })).toBeNull();
    expect(errorsFor({ referralCode: undefined })).toBeNull();
  });

  it("only allows the offered account currencies", () => {
    expect(errorsFor({ accountCurrency: "JPY" })?.accountCurrency).toBeDefined();
    expect(errorsFor({ accountCurrency: "EUR" })).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("returns E.164 for valid numbers", () => {
    expect(normalizePhone("+44", "2071234567")).toBe("+442071234567");
    expect(normalizePhone("+1", "(650) 253-0000")).toBe("+16502530000");
  });

  it("returns null for invalid numbers", () => {
    expect(normalizePhone("+44", "12")).toBeNull();
    expect(normalizePhone("+44", "")).toBeNull();
  });
});

describe("toSignUpPayload", () => {
  it("builds the Better Auth sign-up body with an E.164 phone and a full name", () => {
    const payload = toSignUpPayload(registerSchema.parse(valid));
    expect(payload).toEqual({
      email: "ada@example.com",
      password: "correct horse",
      name: "Ada Lovelace",
      firstName: "Ada",
      lastName: "Lovelace",
      country: "GB",
      phone: "+442071234567",
      accountCurrency: "USD",
      referredByCode: undefined,
    });
  });

  it("passes a referral code through when present", () => {
    const payload = toSignUpPayload(registerSchema.parse({ ...valid, referralCode: "FRIEND-1" }));
    expect(payload.referredByCode).toBe("FRIEND-1");
  });

  it("never includes a role, so a client cannot ask for one", () => {
    const payload = toSignUpPayload(registerSchema.parse({ ...valid, role: "ADMIN" }));
    expect(payload).not.toHaveProperty("role");
  });
});

describe("loginSchema and resetConfirmSchema", () => {
  it("normalises the login email and requires a password", () => {
    expect(loginSchema.parse({ email: " A@B.com ", password: "x" }).email).toBe("a@b.com");
    const result = loginSchema.safeParse({ email: "a@b.com", password: "" });
    expect(result.success ? null : firstErrors(result.error).password).toBe("Enter your password");
  });

  it("requires matching new passwords of at least 8 characters", () => {
    const short = resetConfirmSchema.safeParse({ password: "short", confirmPassword: "short" });
    expect(short.success ? null : firstErrors(short.error).password).toMatch(/at least 8/);
    const mismatch = resetConfirmSchema.safeParse({ password: "longenough1", confirmPassword: "longenough2" });
    expect(mismatch.success ? null : firstErrors(mismatch.error).confirmPassword).toBe("Passwords do not match");
  });
});

describe("firstErrors", () => {
  it("keeps only the first message per field", () => {
    const result = registerSchema.safeParse({ ...valid, firstName: "", lastName: "" });
    const errors = result.success ? {} : firstErrors(result.error);
    expect(Object.keys(errors).sort()).toEqual(["firstName", "lastName"]);
  });
});
