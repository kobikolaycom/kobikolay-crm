import { PrismaClient } from "@prisma/client";

/**
 * Prisma Client Singleton Pattern
 * This prevents creating multiple instances of Prisma Client in development
 * during Next.js Hot Module Replacement (HMR).
 * In production, it ensures only one instance is used throughout the application.
 */

const prismaClientSingleton = () => {
  return new PrismaClient({
    datasourceUrl: process.env.CRM_YENI_DATABASE_URL || process.env.DATABASE_URL,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
};

declare global {
  var prismaGlobal: undefined | ReturnType<typeof prismaClientSingleton>;
}

const prisma = globalThis.prismaGlobal ?? prismaClientSingleton();

export default prisma;

if (process.env.NODE_ENV !== "production") globalThis.prismaGlobal = prisma;
