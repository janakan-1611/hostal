import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { initSocket } from './lib/realtime';
import { logger } from './lib/errors';
import { prisma } from './lib/prisma';

const app = createApp();
const server = http.createServer(app);
initSocket(server);

server.listen(env.PORT, '0.0.0.0', () => {
  logger.info('server_started', {
    port: env.PORT,
    env: env.NODE_ENV,
    apiBase: `http://localhost:${env.PORT}/api/v1`,
  });
});

async function shutdown(signal: string) {
  logger.info('server_shutdown_requested', { signal });
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
