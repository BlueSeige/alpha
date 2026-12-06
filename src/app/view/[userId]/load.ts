import { cache } from "react";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

/**
 * One admin check and one lookup per request. Layouts are not re-rendered on client navigation,
 * so the layout AND every page under /view must call this themselves.
 */
export const loadViewSubject = cache(async (userId: string) => {
  const admin = await requireAdmin();
  const subject = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!subject) notFound();
  return { admin, subject };
});
