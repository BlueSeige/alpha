import { cache } from "react";
import { notFound } from "next/navigation";
import { getUserDetail } from "@/lib/admin/users";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/ledger/errors";
import { requireAdmin } from "@/lib/session";

/** One admin check and one lookup per request, shared by the layout and the page. */
export const loadDetail = cache(async (id: string) => {
  const admin = await requireAdmin();
  try {
    return { admin, detail: await getUserDetail(prisma, admin.id, id) };
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
});
