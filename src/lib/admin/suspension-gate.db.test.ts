import { beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/lib/auth";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

const PASSWORD = "correct horse battery";

beforeEach(resetDb);

async function signUp(email: string) {
  return auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: "Ada Lovelace", firstName: "Ada", lastName: "Lovelace", country: "GB", phone: "+442071234567", accountCurrency: "USD" },
  });
}

describe("sign-in gate", () => {
  it("lets an active user sign in and refuses a suspended one with the reason", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    const created = await signUp("gate@example.com");
    const ok = await auth.api.signInEmail({ body: { email: "gate@example.com", password: PASSWORD } });
    expect(ok.user.id).toBe(created.user.id);

    await restrictUser(db, { actorId: admin, userId: created.user.id, kind: "SUSPENDED", reason: "chargeback" });
    await expect(auth.api.signInEmail({ body: { email: "gate@example.com", password: PASSWORD } })).rejects.toThrow(/suspended: chargeback/);
    expect(await db.session.count({ where: { userId: created.user.id } })).toBe(0);
  });
});

describe("lifting a suspension", () => {
  it("lets the user sign in again", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    const created = await signUp("lift@example.com");
    await restrictUser(db, { actorId: admin, userId: created.user.id, kind: "SUSPENDED", reason: "review" });
    await expect(auth.api.signInEmail({ body: { email: "lift@example.com", password: PASSWORD } })).rejects.toThrow(/suspended/);
    await liftRestriction(db, { actorId: admin, userId: created.user.id, kind: "SUSPENDED", reason: "resolved" });
    const again = await auth.api.signInEmail({ body: { email: "lift@example.com", password: PASSWORD } });
    expect(again.user.id).toBe(created.user.id);
  });
});
