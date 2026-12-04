import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createPrismaClient } from './db/prisma.js';
import { createPrismaReadiness } from './db/readiness.js';
import { logger } from './logger.js';
import { createPrismaRepository } from './repositories/prisma.js';

const config = loadConfig(process.env);
const prisma = createPrismaClient(config.DATABASE_URL);
const app = createApp({
  repository: createPrismaRepository(prisma),
  readiness: createPrismaReadiness(prisma),
});

const server = app.listen(config.PORT, config.HOST, () => {
  logger.info({ host: config.HOST, port: config.PORT }, 'listening');
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
