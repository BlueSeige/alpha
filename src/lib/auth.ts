import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { brand } from "@/config/brand";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/email";

export const auth = betterAuth({
  appName: brand.name,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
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
  user: {
    additionalFields: {
      firstName: { type: "string", required: true },
      lastName: { type: "string", required: true },
      country: { type: "string", required: true },
      phone: { type: "string", required: true },
      accountCurrency: { type: "string", required: true, defaultValue: "USD" },
      referredByCode: { type: "string", required: false },
      // input: false means a sign-up request can never set these; they come from DB defaults / admins.
      role: { type: "string", required: false, defaultValue: "USER", input: false },
      verificationStatus: { type: "string", required: false, defaultValue: "UNVERIFIED", input: false },
      plan: { type: "string", required: false, defaultValue: "STARTER", input: false },
      suspendedAt: { type: "date", required: false, input: false },
    },
  },
  plugins: [nextCookies()], // must stay last
});
