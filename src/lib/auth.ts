import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { brand } from "@/config/brand";
import { provisionAccountsSafely } from "@/lib/accounts";
import { suspensionMessage } from "@/lib/admin/restrictions";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { attachReferrerSafely } from "@/lib/referrals";
import { serverFieldValidators as v } from "@/lib/validation/auth";

export const auth = betterAuth({
  appName: brand.name,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
    // A reset is what users do when they fear someone else has access: end every other session.
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      // Deliberately not awaited: awaiting would make response time reveal whether the email exists.
      // Sub-project 10 revisits this for serverless (use waitUntil so the send is not cut off).
      void sendMail({
        to: user.email,
        subject: `Reset your ${brand.name} password`,
        text:
          `Hi ${user.name},\n\nUse the link below to choose a new password. ` +
          `It expires in 1 hour. If you did not ask for this, ignore this email.\n\n${url}\n`,
      }).catch((error) => console.error("[mail] could not send reset email", error));
    },
  },
  // Production only (dev and tests sign in many times a minute). Counters live in the "rateLimit" table so they hold across serverless instances.
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 10, max: 3 },
      "/two-factor/*": { window: 10, max: 3 },
    },
  },
  user: {
    additionalFields: {
      firstName: { type: "string", required: true, validator: { input: v.firstName } },
      lastName: { type: "string", required: true, validator: { input: v.lastName } },
      country: { type: "string", required: true, validator: { input: v.country } },
      phone: { type: "string", required: true, validator: { input: v.phone } },
      accountCurrency: { type: "string", required: true, defaultValue: "USD", validator: { input: v.accountCurrency } },
      referredByCode: { type: "string", required: false, validator: { input: v.referredByCode } },
      // input: false means a sign-up request can never set these; they come from DB defaults / admins.
      role: { type: "string", required: false, defaultValue: "USER", input: false },
      verificationStatus: { type: "string", required: false, defaultValue: "UNVERIFIED", input: false },
      plan: { type: "string", required: false, defaultValue: "STARTER", input: false },
      suspendedAt: { type: "date", required: false, input: false },
      planExpiresAt: { type: "date", required: false, input: false },
      popupNotices: { type: "boolean", required: false, defaultValue: true, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Every user gets a DEMO and a REAL account. A failure is logged, not fatal: the shell creates missing accounts lazily.
        after: async (user) => {
          await provisionAccountsSafely(prisma, user.id);
          // Links the referrer when a code was entered. Never fatal: sign-up must succeed without it.
          await attachReferrerSafely(prisma, user.id);
        },
      },
      update: {
        // Currency and referral attribution are fixed at sign-up. Only the public update-user endpoint is
        // blocked, so an admin tool using the adapter directly can still correct them later.
        before: async (data, context) => {
          if (context?.path === "/update-user" && ("accountCurrency" in data || "referredByCode" in data)) {
            throw new APIError("BAD_REQUEST", { message: "This field cannot be changed" });
          }
        },
      },
    },
    session: {
      create: {
        // A suspended user cannot start a session. Suspending also deletes existing sessions.
        before: async (session) => {
          const message = await suspensionMessage(prisma, session.userId);
          if (message) throw new APIError("FORBIDDEN", { message });
        },
      },
    },
  },
  plugins: [twoFactor({ issuer: brand.name }), nextCookies()], // nextCookies must stay last
});
