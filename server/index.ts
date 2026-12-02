import { createApp } from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { closePool } from './db/pool.js';

async function bootstrap() {
  await runMigrations();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[server] VitalTrack API listening on port ${env.port} (${env.nodeEnv})`);
  });

  const shutdown = async () => {
    console.log('[server] Shutting down gracefully...');
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
