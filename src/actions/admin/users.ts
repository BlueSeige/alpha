"use server";

import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { sendPasswordReset } from "@/lib/admin/notify";
import { runAdminAction } from "@/lib/admin/run-action";
import { changeEmail, updateProfile } from "@/lib/admin/users";

export async function updateProfileAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await updateProfile(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      firstName: text(fd, "firstName"),
      lastName: text(fd, "lastName"),
      country: text(fd, "country"),
      phone: text(fd, "phone"),
    });
    return "Profile saved";
  });
}

export async function changeEmailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await changeEmail(prisma, { actorId: admin.id, userId: text(fd, "userId"), email: text(fd, "email") });
    return "Email address changed. Both addresses were notified.";
  });
}

export async function sendPasswordResetAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await sendPasswordReset(prisma, { actorId: admin.id, userId: text(fd, "userId") });
    return "Password reset email sent";
  });
}
