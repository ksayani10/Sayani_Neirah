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
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use - the API is probably already running in another terminal. Stop it (Ctrl+C) or set PORT.`);
    process.exit(1);
  }
  throw err;
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
