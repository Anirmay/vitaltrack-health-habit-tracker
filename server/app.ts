import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { authRouter } from './routes/auth.js';
import { cronRouter } from './routes/cron.js';
import { dashboardRouter } from './routes/dashboard.js';
import { downloadsRouter } from './routes/downloads.js';
import { healthRouter } from './routes/health.js';
import { notificationsRouter } from './routes/notifications.js';
import { settingsRouter } from './routes/settings.js';
import { trackingRouter } from './routes/tracking.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  const allowedOrigins = new Set([
    env.appUrl.replace(/\/$/, ''),
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!env.isProduction || !origin || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', apiRateLimiter);
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/tracking', trackingRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/cron', cronRouter);
  app.use('/api/downloads', downloadsRouter);

  // Serve built React frontend in production
  const distDir = path.resolve(__dirname, '../dist');
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  app.get(/^\/(?!api\/).*/, (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return next();
    }
    const indexPath = path.join(distDir, 'index.html');
    res.sendFile(indexPath, (err) => {
      if (err) {
        if (!env.isProduction) {
          res.status(404).json({ error: 'Frontend dev server runs on Vite (:5173).' });
        } else {
          next(err);
        }
      }
    });
  });

  app.use(errorHandler);
  return app;
}
