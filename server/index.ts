import cron from 'node-cron';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { closePool } from './db/pool.js';
import { dispatchDueNotifications, ensureVapidConfigured } from './services/notificationService.js';

async function bootstrap() {
  await runMigrations();

  const vapidReady = ensureVapidConfigured();
  if (!vapidReady) {
    console.warn('[push] VAPID keys not configured; Web Push delivery is disabled until set.');
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[server] VitalTrack listening on port ${env.port} (${env.nodeEnv})`);
  });

  // In-process scheduler checks due reminders every minute while server is running
  const task = cron.schedule('* * * * *', async () => {
    try {
      await dispatchDueNotifications(2);
    } catch (err) {
      console.error('[cron] Notification tick failed:', err);
    }
  });

  const shutdown = async () => {
    console.log('[server] Shutting down gracefully...');
    task.stop();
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
