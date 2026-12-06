import type { Prisma, PrismaClient } from "@/generated/prisma/client";

/** A client or an open transaction. Functions that start their own transaction take a PrismaClient instead. */
export type Db = PrismaClient | Prisma.TransactionClient;
