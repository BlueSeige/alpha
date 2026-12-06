"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { MODE_COOKIE, parseMode } from "@/lib/mode";
import { requireUser } from "@/lib/session";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export async function setAccountMode(mode: string): Promise<void> {
  await requireUser();
  const next = parseMode(mode);
  (await cookies()).set(MODE_COOKIE, next, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
  revalidatePath("/", "layout");
}
