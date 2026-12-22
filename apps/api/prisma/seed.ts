import { PrismaClient } from '@prisma/client';
import { seedDemo } from '../src/seed/seed';

const prisma = new PrismaClient();

seedDemo(prisma)
  .then((r) => console.log('Seeded demo data:', r))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
