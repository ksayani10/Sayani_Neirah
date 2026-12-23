import { Prisma, PrismaClient } from '@prisma/client';

/** Transaction client passed into service methods that run inside prisma.$transaction. */
export type Tx = Prisma.TransactionClient;

export function createPrisma() {
  return new PrismaClient();
}
