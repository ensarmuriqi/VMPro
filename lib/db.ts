import { PrismaClient } from "@prisma/client";

const globalDb = globalThis as typeof globalThis & { vmproDb?: PrismaClient };
export const db = globalDb.vmproDb ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalDb.vmproDb = db;
