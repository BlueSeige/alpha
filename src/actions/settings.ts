"use server";

import { text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { updateOwnProfile, updatePreferences } from "@/lib/settings/profile";
import { runUserAction } from "@/lib/user-action";

export async function updateProfileAction(fd: FormData) {
  return runUserAction(async (user) => {
    await updateOwnProfile(prisma, {
      userId: user.id,
      firstName: text(fd, "firstName"),
      lastName: text(fd, "lastName"),
      country: text(fd, "country"),
      phone: text(fd, "phone").trim(),
    });
    return "Your details were saved.";
  });
}

export async function updatePreferencesAction(fd: FormData) {
  return runUserAction(async (user) => {
    await updatePreferences(prisma, {
      userId: user.id,
      language: text(fd, "language"),
      popupNotices: text(fd, "popupNotices") === "on",
      marketingEmails: text(fd, "marketingEmails") === "on",
    });
    return "Your preferences were saved.";
  });
}
