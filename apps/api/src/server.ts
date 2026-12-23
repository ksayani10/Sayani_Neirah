// Load apps/api/.env when present (Node 22 built-in); real environment variables take precedence.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file */
}

import { createApp } from './app';
import { createPrisma } from './db';
import { jwtSecret } from './middleware/auth';

jwtSecret(); // fail fast if JWT_SECRET is missing

const prisma = createPrisma();
const port = Number(process.env.PORT ?? 4000);
const server = createApp(prisma).listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
